// Friday's RECORD BOOK — durable follow-ups from meetings and mails, in BOTH
// directions:
//   direction "mine"        you owe it            (you own the task)
//   direction "theirs"      owed to you           (someone else owns it, for you)
//   direction "others"      between other people  (FYI only)
//   direction "unassigned"  nobody was named      (decide who owns it)
// `who` is always the OTHER party: who you owe, or who owes you.
//
// One JSON file holds `records` (each meeting or mail) and `followUps`. It lives
// in Friday's data folder (src/friday/paths), not wherever Friday was started,
// and every write takes a lock so two Friday windows can't overwrite each other.
// Override the path with FRIDAY_RECORDS_FILE (tests do).

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { dataPath, readJson, writeJson, withLock } = require("../friday/paths");
const { parseDue } = require("./dates");

const DIRECTIONS = ["mine", "theirs", "others", "unassigned"];

// An item names its own workspace by keyword ("...for Acme Program"); else it
// belongs where its meeting is. Mixed meetings stay correctly split.
function itemWs(text, fallbackWs) {
  const ws = require("../friday/workspaces");
  const hit = ws.list().find((w) => w.keywords.length && w.keywords.some((k) => String(text || "").toLowerCase().includes(k)));
  return hit ? hit.id : fallbackWs;
}

function filePath() {
  return process.env.FRIDAY_RECORDS_FILE || dataPath("records", "followups.json");
}

// A store that won't parse is COPIED aside (followups.corrupt-<time>.json) before
// anything else is written — otherwise the next save would silently wipe every record.
function load() {
  const f = filePath();
  let j = {};
  if (fs.existsSync(f)) {
    const raw = fs.readFileSync(f, "utf8");
    try { j = raw.trim() ? JSON.parse(raw) : {}; }
    catch { const bak = f.replace(/\.json$/i, "") + `.corrupt-${new Date().toISOString().replace(/[:.]/g, "-")}.json`; try { fs.copyFileSync(f, bak); } catch {} _corruptNotice = { at: new Date().toISOString(), backup: bak }; j = {}; }
  }
  const followUps = (Array.isArray(j.followUps) ? j.followUps : []).map((f) => ({ direction: "mine", ...f })); // old items: yours
  return { records: Array.isArray(j.records) ? j.records : [], followUps, trash: Array.isArray(j.trash) ? j.trash : [] };
}
// Set when load() finds the store unreadable (and saved a copy aside). The UI
// shows a banner so a corrupt ledger never silently reads as "nothing owed".
let _corruptNotice = null;
function corruptionNotice() { return _corruptNotice; }
function clearCorruptionNotice() { _corruptNotice = null; }

function save(state) { writeJson(filePath(), state); }
function mutate(fn) { return withLock(filePath(), () => { const st = load(); const out = fn(st); save(st); return out; }); }

let _seq = 0;
function id(prefix) {
  _seq = (_seq + 1) % 1e6;
  return `${prefix}_${Date.now().toString(36)}${_seq.toString(36)}${crypto.randomBytes(2).toString("hex")}`;
}

// LOCAL calendar date (YYYY-MM-DD), never UTC.
const localDate = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const todayIso = () => localDate();

// A typed deadline ("Friday", "kal", "12 Dec") becomes a real date; the words
// are kept as dueText so nothing is lost if they can't be parsed.
function normalizeDue(due, today = todayIso()) {
  if (due == null || String(due).trim() === "") return { due: null, dueText: null, timeline: null, timelineKind: null };
  const s = String(due).trim();
  const t = require("./dates").parseTimeline(s, { today });
  return { due: t.due, dueEnd: t.end || null, dueText: t.due && /^\d{4}-\d{2}-\d{2}/.test(s) ? null : s, timeline: /^\d{4}-\d{2}-\d{2}$/.test(s) ? null : t.label, timelineKind: t.kind };
}

function fingerprint(analysis, date) {
  const items = [...(analysis.actionItems || []), ...(analysis.notifications || []), ...(analysis.followUps || [])]
    .map((x) => String(x.what || "").toLowerCase().trim()).sort().join("|");
  return crypto.createHash("sha1").update(`${String(analysis.title || "").toLowerCase()}#${date}#${String(analysis.summary || "").slice(0, 200)}#${items}`).digest("hex").slice(0, 16);
}

// Save a meeting (from meetingCompanion.analyze) and open a follow-up per item.
// Saving the SAME analysis twice is a no-op that returns the first save.
function saveMeeting(analysis, { source = "", date = todayIso(), transcriptPath = null, workspace = null, title = null, lockWorkspace = false } = {}) {
  const { toFollowUps } = require("./meetingCompanion");
  const ws = require("../friday/workspaces");
  const wsId = workspace || ws.classify(`${analysis.title || ""} ${analysis.summary || ""}`);
  const fp = fingerprint({ ...analysis, title: title || analysis.title }, date);
  return mutate((state) => {
    const dup = state.records.find((r) => r.kind === "meeting" && r.fingerprint === fp);
    if (dup) return { record: dup, opened: [], duplicate: true };
    const rec = {
      id: id("mtg"), kind: "meeting", title: title || analysis.title || "Meeting", date, summary: analysis.summary || "",
      attendees: analysis.attendees || [], language: analysis.language || null, source, transcriptPath, fingerprint: fp, workspace: wsId,
      analysis, createdAt: new Date().toISOString(),
    };
    state.records.push(rec);
    const opened = [];
    // the same meeting saved again after an edit (same title + date): items you
    // already closed stay closed — they are not reopened as new ones
    const sameMeeting = new Set(state.records.filter((r) => r.kind === "meeting" && r.id !== rec.id && r.date === date && String(r.title).toLowerCase() === String(rec.title).toLowerCase()).map((r) => r.id));
    for (const it of toFollowUps(analysis)) {
      const itWs = lockWorkspace ? wsId : itemWs(it.what, wsId);
      const closed = sameMeeting.size && state.followUps.find((f) => sameMeeting.has(f.sourceId) && f.status === "done" && f.direction === (it.direction || "mine") && similar(f.what, it.what) >= 0.75);
      if (closed) continue;
      const same = it.done ? null : findSame(state, it, itWs, rec.id);
      if (same) { if (!same.due && it.due) { same.due = it.due; same.timeline = it.timeline; same.timelineKind = it.timelineKind; } same.alsoIn = [...new Set([...(same.alsoIn || []), rec.title])]; continue; }
      const fu = {
        id: id("fu"), source: "meeting", sourceId: rec.id, sourceTitle: rec.title, kind: it.kind, workspace: itWs,
        direction: DIRECTIONS.includes(it.direction) ? it.direction : "mine",
        what: it.what, owner: it.owner || null, counterpart: it.counterpart || null, who: it.who || null, with: it.with || null,
        due: it.due || null, dueEnd: it.dueEnd || null, dueText: null, timeline: it.timeline || null, timelineKind: it.timelineKind || (it.due ? "date" : null), note: it.status || null,
        channel: it.channel || null, status: it.done ? "done" : "open", grounded: it.grounded !== false,
        createdAt: new Date().toISOString(), doneAt: it.done ? new Date().toISOString() : null,
      };
      state.followUps.push(fu);
      opened.push(fu);
    }
    return { record: rec, opened };
  });
}

// Add one follow-up by hand or from a mail, in either direction:
//   addFollowUp({ direction:"mine",   who:"Dana", what:"send the deck", due:"Friday" })   you owe Dana
//   addFollowUp({ direction:"theirs", who:"Morgan", what:"the invoice",   due:"12 Dec" })   Morgan owes you
function addFollowUp({ direction = "mine", subject = "", who = null, what, due = null, channel = null, from = null, source = "manual", ref = null, workspace = null } = {}) {
  if (!what || !String(what).trim()) return { error: "a 'what' (the thing to follow up on) is required" };
  if (!DIRECTIONS.includes(direction)) direction = "mine";
  const { due: d, dueEnd, dueText, timeline, timelineKind } = normalizeDue(due);
  const wsId = workspace || require("../friday/workspaces").classify(`${subject} ${what} ${who || ""}`);
  return mutate((state) => {
    // the same open item for the same person isn't added twice
    const same = state.followUps.find((f) => f.status === "open" && f.direction === direction && String(f.what).toLowerCase() === String(what).toLowerCase() && String(f.who || "").toLowerCase() === String(who || "").toLowerCase());
    if (same) return { record: state.records.find((r) => r.id === same.sourceId) || null, followUp: same, duplicate: true };
    const rec = { id: id(source === "mail" ? "mail" : "note"), kind: source === "mail" ? "mail" : "note", title: subject || (what.length > 48 ? what.slice(0, 48) + "…" : what), date: todayIso(), from, ref, workspace: wsId, createdAt: new Date().toISOString() };
    state.records.push(rec);
    const fu = {
      id: id("fu"), source, sourceId: rec.id, sourceTitle: rec.title, kind: source === "mail" ? "mail" : direction === "theirs" ? "waiting" : "task",
      direction, what, owner: direction === "theirs" ? who : "me", counterpart: direction === "theirs" ? "me" : who, who,
      due: d, dueEnd, dueText, timeline, timelineKind, channel, ref, workspace: wsId, status: timelineKind === "done" ? "done" : "open", createdAt: new Date().toISOString(), doneAt: null,
    };
    state.followUps.push(fu);
    return { record: rec, followUp: fu };
  });
}

// Back-compat: a mail follow-up is something you owe (a reply/action).
function addMailFollowUp({ subject = "", who = null, what, due = null, channel = "email", from = null, direction = "mine", ref = null, workspace = null } = {}) {
  return addFollowUp({ direction, subject, who, what, due, channel, from, source: "mail", ref, workspace });
}

// List follow-ups. Default: open ones, soonest due first, undated last. Each is
// tagged overdue/today/soon/later/undated. Filter by `direction` ("mine" etc.).
// `workspace` limits it to one dashboard (items without a tag are sorted by keyword).
function listFollowUps({ status = "open", source = null, direction = null, workspace = null, now = () => new Date(), includeSnoozed = false } = {}) {
  const today = localDate(now());
  const dirs = direction == null ? null : [].concat(direction);
  const items = load().followUps.filter((f) => (includeSnoozed || !f.snoozedUntil || String(f.snoozedUntil).slice(0, 10) <= today) && (status === "all" ? true : f.status === status) && (source ? f.source === source : true) && (dirs ? dirs.includes(f.direction) : true) && (workspace ? wsOf(f) === workspace : true));
  const bucket = (due, end) => {
    if (!due) return "undated";
    const d = String(due).slice(0, 10);
    if (String(end || d).slice(0, 10) < today) return "overdue";
    if (d < today) return "today"; // inside a range that's still running
    if (d === today) return "today";
    const days = (new Date(d) - new Date(today)) / 86400000;
    return days <= 7 ? "soon" : "later";
  };
  return items
    .map((f) => ({ ...f, when: f.timelineKind === "ongoing" ? "undated" : bucket(f.due, f.dueEnd), daysOpen: Math.floor((now() - new Date(f.createdAt)) / 86400000) }))
    .sort((a, b) => {
      if (!a.due && b.due) return 1;
      if (a.due && !b.due) return -1;
      if (!a.due && !b.due) return a.createdAt < b.createdAt ? -1 : 1;
      return String(a.due).localeCompare(String(b.due));
    });
}

// The same task written two ways ("ALEAP MOU signing in Hyderabad on 7th Dec" in
// the MoM, "ALEAP MOU signing in Hyderabad" in the tracker) is one item.
const STOPW = new Set("the a an and or of to for with in on at by is be will from this that all share".split(" "));
// light stemming so "complete/completion", "MOU/MOUs", "stall/stalls" match
const stem = (w) => { let x = w.length > 3 ? w.replace(/s$/, "") : w; if (x.length > 4) x = x.replace(/(ation|ion|ing|ed|es|e)$/, ""); return x; };
const tokens = (s) => new Set((String(s || "").toLowerCase().replace(/\d+(st|nd|rd|th)?/g, " ").match(/[\p{L}]{3,}/gu) || []).filter((w) => !STOPW.has(w)).map(stem));
const numbers = (s) => new Set(String(s || "").match(/\d+/g) || []);
function similar(a, b) {
  // Numbers must agree when both sides have them: "invoice 4471" ≠ "invoice 4472",
  // "venue for 7 Dec" ≠ "venue for 14 Dec". (One side without numbers is fine:
  // "ALEAP MOU signing on 7th Dec" = "ALEAP MOU signing".)
  const NA = numbers(a), NB = numbers(b);
  if (NA.size && NB.size && ([...NA].some((n) => !NB.has(n)) || [...NB].some((n) => !NA.has(n)))) return 0;
  const A = tokens(a), B = tokens(b);
  if (!A.size || !B.size) return 0;
  if (Math.min(A.size, B.size) < 2) return [...A].join() === [...B].join() ? 1 : 0; // one-word items only match exactly
  let n = 0; for (const w of A) if (B.has(w)) n++;
  return n / Math.min(A.size, B.size);
}
// Only across sources (a meeting vs the tracker, two different meetings) and
// only for the same person: items inside one meeting or one import are
// never merged with each other.
function findSame(state, it, wsId, notFrom) {
  const person = (x) => String(x || "").toLowerCase().split(/\s*(?:&|,|\band\b)\s*/)[0].trim().split(" ")[0];
  return state.followUps.find((f) => f.status === "open" && f.direction === it.direction && (f.workspace || wsId) === wsId && f.sourceId !== notFrom
    && (!f.who || !it.who || person(f.who) === person(it.who)) && similar(f.what, it.what) >= 0.75);
}

// Import / re-import tracker rows: new rows are added, known rows (same team +
// theme + description) get their timeline, status and notes updated.
function upsertTracker(items, { source = "tracker", workspace = null } = {}) {
  const ws = require("../friday/workspaces");
  return mutate((state) => {
    let rec = state.records.find((r) => r.kind === "tracker" && r.title === source);
    if (!rec) { rec = { id: id("trk"), kind: "tracker", title: source, date: todayIso(), workspace: workspace || null, createdAt: new Date().toISOString() }; state.records.push(rec); }
    rec.updatedAt = new Date().toISOString();
    let added = 0, updated = 0, unchanged = 0;
    for (const it of items) {
      const wsId = itemWs(`${it.team} ${it.theme} ${it.what}`, workspace || ws.classify(`${it.team} ${it.theme} ${it.what}`));
      let ex = state.followUps.find((f) => f.trackerKey === it.key);
      if (!ex) { const same = findSame(state, it, wsId, rec.id); if (same && !same.trackerKey) { same.trackerKey = it.key; same.alsoIn = [...new Set([...(same.alsoIn || []), it.team])]; ex = same; } }
      const fields = { what: it.what, direction: it.direction, owner: it.owner, who: it.who, with: it.with, counterpart: it.counterpart, due: it.due || null, dueEnd: it.dueEnd || null, timeline: it.timeline || null, timelineKind: it.timelineKind || null, note: it.note, team: it.team, assigned: it.assigned || null };
      if (ex) {
        const before = JSON.stringify([ex.due, ex.timeline, ex.note, ex.status, ex.owner, ex.who]);
        Object.assign(ex, fields);
        if (it.done && ex.status !== "done") { ex.status = "done"; ex.doneAt = new Date().toISOString(); }
        else if (!it.done && ex.status === "done" && ex.closedBy === "tracker") { ex.status = "open"; ex.doneAt = null; }
        if (it.done) ex.closedBy = "tracker";
        if (JSON.stringify([ex.due, ex.timeline, ex.note, ex.status, ex.owner, ex.who]) !== before) updated++; else unchanged++;
        continue;
      }
      state.followUps.push({ id: id("fu"), source: "tracker", sourceId: rec.id, sourceTitle: it.team, kind: "action", workspace: wsId, trackerKey: it.key, ...fields,
        status: it.done ? "done" : "open", closedBy: it.done ? "tracker" : null, createdAt: new Date().toISOString(), doneAt: it.done ? new Date().toISOString() : null });
      added++;
    }
    return { added, updated, unchanged, record: rec };
  });
}

// Keep the ledger in step with the synced inbox (mailCompanion.triageInbox):
//   owed    -> "mine"   (a reply you owe), waiting -> "theirs" (a reply you're waiting on)
// keyed by thread, so re-syncing updates instead of duplicating. A synced item
// whose thread is still in this sync window but no longer needs anyone is closed
// (you replied in Outlook); a thread outside the window is left alone — not seeing
// it is not proof you replied. An item closed by sync reopens if it's owed again.
function syncMail({ owed = [], waiting = [], seen = [] } = {}) {
  return mutate((state) => {
    const seenSet = new Set(seen), live = new Set();
    let added = 0, updated = 0, closed = 0, reopened = 0;
    const upsert = (it, direction) => {
      live.add(it.key);
      const d = normalizeDue(it.due);
      const fields = { what: it.what, who: it.who || null, owner: direction === "mine" ? "me" : it.who || null, counterpart: direction === "mine" ? it.who || null : "me", direction, due: d.due, dueEnd: d.dueEnd || null, dueText: d.dueText, timeline: d.timeline, timelineKind: d.timelineKind, sourceTitle: it.subject || it.what };
      const f = state.followUps.find((x) => x.key === it.key);
      if (f) {
        Object.assign(f, fields, { updatedAt: new Date().toISOString() });
        if (f.status === "done" && f.closedBy === "sync") { f.status = "open"; f.doneAt = null; f.closedBy = null; reopened++; } else updated++;
        return;
      }
      const wsId = require("../friday/workspaces").classify(`${it.subject || ""} ${it.what} ${it.who || ""}`);
      state.followUps.push({ id: id("fu"), source: "mail", sourceId: null, kind: "mail", key: it.key, synced: true, channel: "email", workspace: wsId, ...fields, status: "open", createdAt: new Date().toISOString(), doneAt: null });
      added++;
    };
    for (const it of owed) if (it && it.key) upsert(it, "mine");
    for (const it of waiting) if (it && it.key) upsert(it, "theirs");
    for (const f of state.followUps) {
      if (!f.synced || f.status !== "open" || live.has(f.key) || !seenSet.has(f.key)) continue;
      f.status = "done"; f.doneAt = new Date().toISOString(); f.closedBy = "sync"; closed++;
    }
    return { added, updated, closed, reopened };
  });
}

// ── "confirm this" — low-confidence items the extractor wasn't sure about ──
// A ledger you can trust needs the uncertain items flagged, not silently
// committed wrong. These heuristics are deterministic (no model needed): an
// item earns a flag when the owner, the person, the date or a speaker name is
// missing or unresolved. Reviewing or editing an item marks it confirmed.
const UNNAMED_RE = /^(speaker|caller)\s+[a-z]{1,2}$/i;
function confirmReasons(f) {
  const r = [];
  const dir = f.direction || "mine";
  const vagueKind = !["ongoing", "immediate", "done"].includes(f.timelineKind);
  if (dir === "unassigned") r.push("no owner — who's doing this?");
  if (dir === "theirs" && !f.who && !f.owner) r.push("who owes this?");
  if (f.grounded === false) r.push("not clearly in the transcript — check it");
  if (!f.due && vagueKind && (f.timeline || f.dueText)) r.push(`unclear date (“${f.timeline || f.dueText}”)`);
  if ([f.owner, f.counterpart, f.who].some((x) => String(x || "").split(/\s*(?:&|,)\s*/).some((p) => UNNAMED_RE.test(p.trim())))) r.push("unnamed speaker — who is it?");
  return r;
}
// Open, meeting/tracker-sourced items that still need a human nod. Each carries
// `confirm`: the list of reasons. Manual and synced-mail items are never nagged.
function listUnconfirmed({ workspace = null, now = () => new Date() } = {}) {
  return listFollowUps({ status: "open", workspace, now })
    .filter((f) => !f.confirmed && (f.source === "meeting" || f.source === "tracker"))
    .map((f) => ({ ...f, confirm: confirmReasons(f) }))
    .filter((f) => f.confirm.length);
}
// Keep the live store small and fast: move items closed long ago to a cold
// archive file next to it. Archived items leave listFollowUps (they're done and
// old); the archive is there if ever needed. Runs quietly at startup.
function archiveFilePath() { return filePath().replace(/\.json$/i, "") + ".archive.json"; }
function archiveClosed({ days = 90, now = new Date() } = {}) {
  const cutoff = now.getTime() - days * 86400000;
  return mutate((state) => {
    const keep = [], cold = [];
    for (const f of state.followUps) {
      const old = f.status === "done" && f.doneAt && Date.parse(f.doneAt) < cutoff;
      (old ? cold : keep).push(f);
    }
    if (!cold.length) return { archived: 0 };
    state.followUps = keep;
    const af = archiveFilePath();
    let arch = [];
    try { const j = JSON.parse(fs.readFileSync(af, "utf8")); if (Array.isArray(j)) arch = j; } catch {}
    arch.push(...cold);
    writeJson(af, arch);
    return { archived: cold.length };
  });
}

function confirmFollowUp(idPart) {
  return mutate((state) => {
    const r = find(state, idPart);
    if (r.error) return { error: r.error };
    r.fu.confirmed = true;
    r.fu.confirmedAt = new Date().toISOString();
    return { ok: true, followUp: r.fu };
  });
}

// Merge two follow-ups that are really the same thing: keep one, fold the other
// into it (fill any blank fields, combine where-it-appeared), and drop it.
function mergeFollowUps(keepPart, dropPart) {
  return mutate((state) => {
    const a = find(state, keepPart); if (a.error) return { error: a.error };
    const b = find(state, dropPart); if (b.error) return { error: b.error };
    if (a.fu.id === b.fu.id) return { error: "those are the same item" };
    const keep = a.fu, drop = b.fu;
    for (const k of ["due", "dueEnd", "timeline", "timelineKind", "who", "owner", "counterpart", "with", "note"]) if (!keep[k] && drop[k]) keep[k] = drop[k];
    keep.alsoIn = [...new Set([...(keep.alsoIn || []), ...(drop.alsoIn || []), drop.sourceTitle].filter(Boolean))];
    keep.confirmed = true;
    keep.updatedAt = new Date().toISOString();
    // A mistyped id shouldn't throw work away: the dropped item goes to the trash
    // (restorable for 7 days), not deleted outright.
    const when = new Date();
    state.trash.push({ record: { id: id("mrg"), kind: "merge", title: `merged into "${keep.what}"`, date: todayIso() }, followUps: [drop], trashedAt: when.toISOString(), until: new Date(when.getTime() + TRASH_DAYS() * 86400000).toISOString() });
    state.followUps = state.followUps.filter((f) => f.id !== drop.id);
    return { ok: true, keptId: keep.id, dropped: drop.id, what: keep.what };
  });
}

// Who owes what to whom, per person, both ways (for the dashboard).
//   people: [{ name, iOwe:[items], theyOwe:[items] }]  — you ↔ each person
//   between: [{ from, to, what, due }]                — between other people
function whoOwesWhom({ workspace = null, now = () => new Date() } = {}) {
  const open = listFollowUps({ status: "open", workspace, now });
  const map = new Map();
  const get = (name) => { const k = String(name || "").trim().toLowerCase() || "(no name)"; if (!map.has(k)) map.set(k, { name: String(name || "").trim() || "Someone", iOwe: [], theyOwe: [] }); return map.get(k); };
  const between = [];
  for (const f of open) {
    if (f.direction === "mine") get(f.who || f.counterpart || "No one named").iOwe.push(f);
    else if (f.direction === "theirs") get(f.who || f.owner).theyOwe.push(f);
    else if (f.direction === "others") between.push({ id: f.id, from: f.owner || f.who || "?", to: f.counterpart || "?", what: f.what, due: f.due, when: f.when });
  }
  const people = [...map.values()].sort((a, b) => (b.iOwe.length + b.theyOwe.length) - (a.iOwe.length + a.theyOwe.length) || a.name.localeCompare(b.name));
  return { people, between };
}

// Match by full id or by the short id shown on screen; refuse if ambiguous.
function find(state, idPart) {
  const p = String(idPart || "").trim();
  if (!p) return { error: "which one? give the id shown next to it" };
  const exact = state.followUps.find((f) => f.id === p);
  if (exact) return { fu: exact };
  const hits = state.followUps.filter((f) => f.id.endsWith(p));
  if (hits.length > 1) return { error: `'${p}' matches ${hits.length} items — type more of the id` };
  if (!hits.length) return { error: `no follow-up matching '${p}'` };
  return { fu: hits[0] };
}

function setStatus(idPart, status) {
  return mutate((state) => {
    const r = find(state, idPart);
    if (r.error) return { error: r.error };
    r.fu.status = status;
    r.fu.doneAt = status === "done" ? new Date().toISOString() : null;
    return { ok: true, followUp: r.fu };
  });
}
const markDone = (idPart) => setStatus(idPart, "done");
// Hide an open item until a date ("Monday", "next week", "2026-12-20"); it comes back by itself.
function snooze(idPart, until, { today = todayIso() } = {}) {
  const d = require("./dates").parseTimeline(String(until || ""), { today }).due;
  if (!d || d <= today) return { error: `snooze until when? ("${until}" isn't a future date)` };
  return mutate((state) => {
    const r = find(state, idPart);
    if (r.error) return { error: r.error };
    if (r.fu.status !== "open") return { error: "only open items can be snoozed" };
    r.fu.snoozedUntil = d;
    return { ok: true, followUp: r.fu, until: d };
  });
}
const unsnooze = (idPart) => mutate((state) => { const r = find(state, idPart); if (r.error) return { error: r.error }; delete r.fu.snoozedUntil; return { ok: true, followUp: r.fu }; });
const reopen = (idPart) => setStatus(idPart, "open");

function getFollowUp(idPart) {
  const r = find(load(), idPart);
  return r.error ? r : { followUp: r.fu };
}

const wsOf = (x) => require("../friday/workspaces").of(x);
function listRecords({ workspace = null } = {}) {
  return load().records.filter((r) => (workspace ? wsOf(r) === workspace : true)).sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
}
function getRecord(recId) { return load().records.find((r) => r.id === recId) || null; }
function lastMeeting(opts) { return listRecords(opts).find((r) => r.kind === "meeting") || null; }

function stats({ now = () => new Date(), workspace = null } = {}) {
  const st = { records: listRecords({ workspace }) };
  const open = listFollowUps({ status: "open", now, workspace });
  const of = (d) => open.filter((f) => f.direction === d);
  return {
    meetings: st.records.filter((r) => r.kind === "meeting").length,
    mails: st.records.filter((r) => r.kind === "mail").length,
    open: open.length,
    overdue: open.filter((f) => f.when === "overdue").length,
    today: open.filter((f) => f.when === "today").length,
    iOwe: of("mine").length, iOweOverdue: of("mine").filter((f) => f.when === "overdue").length,
    owedToMe: of("theirs").length, owedToMeOverdue: of("theirs").filter((f) => f.when === "overdue").length,
    unassigned: of("unassigned").length,
  };
}

// Fix one item by hand: who owes it (direction), the other person, the task, the date.
function editFollowUp(idPart, { direction, who, what, due } = {}) {
  return mutate((state) => {
    const r = find(state, idPart);
    if (r.error) return { error: r.error };
    const f = r.fu;
    if (direction != null) {
      if (!DIRECTIONS.includes(direction)) return { error: `direction must be one of ${DIRECTIONS.join(", ")}` };
      f.direction = direction;
    }
    if (who != null) {
      const oldWho = f.who;
      f.who = String(who).trim() || null;
      if (f.direction === "theirs") f.owner = f.who; else if (f.direction === "mine") f.counterpart = f.who;
      // learn a shorthand from the correction ("AT" -> "Avery Taylor"), conservatively
      if (oldWho && f.who && oldWho !== f.who) { try { require("./aliases").learn(oldWho, f.who, { auto: true }); } catch {} }
    }
    if (what != null && String(what).trim()) f.what = String(what).trim();
    if (due !== undefined) Object.assign(f, (({ due: d, dueEnd, dueText, timeline, timelineKind }) => ({ due: d, dueEnd, dueText, timeline, timelineKind }))(normalizeDue(due)));
    f.confirmed = true; // a hand edit is a review — stop flagging it
    f.editedAt = new Date().toISOString();
    return { ok: true, followUp: f };
  });
}

function renameRecord(recId, title) {
  return mutate((state) => {
    const r = state.records.find((x) => x.id === recId);
    if (!r) return { error: "no such meeting" };
    r.title = title;
    for (const f of state.followUps) if (f.sourceId === recId) f.sourceTitle = title;
    return { ok: true };
  });
}

// "Speaker B is Dana": rename a person in the follow-ups of one meeting (or all).
// Whole-name matches only ("Speaker B" never touches "Speaker BB"); renaming to YOU
// turns their items into yours and items owed to them into ones owed to you.
const UNNAMED = /^(speaker|caller)\s+[a-z]{1,2}$/i;
function renamePerson(from, to, { recordId = null, isMe = (x) => require("../friday/profile").isMe(x) } = {}) {
  const f0 = String(from || "").trim(), t0 = String(to || "").trim();
  if (!f0 || !t0) return { error: "say who to rename and to what" };
  const same = (x) => x != null && String(x).trim().toLowerCase() === f0.toLowerCase();
  const toMe = /^(me|myself|i)$/i.test(t0) || isMe(t0);
  const swap = (x) => (x == null ? x : String(x).split(/\s*(?:&|,)\s*/).map((p) => (same(p) ? (toMe ? "me" : t0) : p)).join(" & "));
  return mutate((state) => {
    let n = 0;
    for (const f of state.followUps) {
      if (recordId && f.sourceId !== recordId) continue;
      const before = JSON.stringify([f.owner, f.counterpart, f.who, f.with]);
      const ownerWasThem = f.owner && String(f.owner).split(/\s*(?:&|,)\s*/).some(same);
      const forThem = same(f.counterpart) || (f.direction === "others" && same(f.who) && !ownerWasThem);
      f.owner = swap(f.owner); f.counterpart = swap(f.counterpart); f.who = swap(f.who); f.with = swap(f.with);
      if (toMe && ownerWasThem && f.direction !== "mine") { f.direction = "mine"; f.owner = "me"; f.who = f.counterpart && f.counterpart !== "me" ? f.counterpart : null; }
      else if (toMe && forThem && f.direction === "others") { f.direction = "theirs"; f.counterpart = "me"; f.who = f.owner; }
      if (JSON.stringify([f.owner, f.counterpart, f.who, f.with]) !== before) { f.updatedAt = new Date().toISOString(); n++; }
    }
    if (recordId) {
      const r = state.records.find((x) => x.id === recordId);
      if (r) {
        // the stored analysis too — notes and recap mails are rendered from it
        const meName = toMe ? (require("../friday/profile").me().name || "me") : t0;
        const esc = f0.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        const word = new RegExp(`(^|[^\\p{L}\\p{N}])${esc}(?![\\p{L}\\p{N}])`, "giu");
        const fix = (x) => (typeof x === "string" ? x.replace(word, (_, pre) => pre + meName) : Array.isArray(x) ? x.map(fix) : x && typeof x === "object" ? Object.fromEntries(Object.entries(x).map(([k, v]) => [k, fix(v)])) : x);
        if (r.analysis) r.analysis = fix(r.analysis);
        r.summary = fix(r.summary); r.attendees = fix(r.attendees);
      }
    }
    return { ok: true, changed: n, from: f0, to: toMe ? "me" : t0 };
  });
}
// open items still waiting on someone with no name ("Speaker B") — after a room meeting
function unnamedPeople({ recordId = null } = {}) {
  const state = load(); const by = {};
  for (const f of state.followUps) {
    if (f.status !== "open" || (recordId && f.sourceId !== recordId)) continue;
    for (const p of [f.owner, f.counterpart, f.who, f.with].flatMap((x) => (x ? String(x).split(/\s*(?:&|,)\s*/) : []))) if (UNNAMED.test(p.trim())) { const k = p.trim().replace(/\s+/g, " "); (by[k] = by[k] || new Set()).add(f.id); }
  }
  return Object.entries(by).map(([label, s]) => ({ label, items: s.size })).sort((a, b) => b.items - a.items || a.label.localeCompare(b.label));
}

// ── trash: a deleted meeting (and its items) can be restored for 7 days ──
const TRASH_DAYS = () => Number(process.env.FRIDAY_TRASH_DAYS) || 7;
function purgeOld(state, now = new Date()) {
  const keep = [], gone = [];
  for (const t of state.trash) (now - new Date(t.trashedAt) > TRASH_DAYS() * 86400000 ? gone : keep).push(t);
  state.trash = keep;
  for (const t of gone) removeTranscript(t.record);
  return gone.length;
}
function removeTranscript(rec) {
  // only ever inside Friday's own meetings folder
  try {
    const root = path.resolve(require("./transcripts").root());
    const dir = rec && rec.transcriptPath ? path.dirname(path.resolve(rec.transcriptPath)) : null;
    if (dir && dir.startsWith(root + path.sep)) fs.rmSync(dir, { recursive: true, force: true });
  } catch {}
}
function trashRecord(recId, { now = new Date() } = {}) {
  return mutate((state) => {
    purgeOld(state, now);
    const i = state.records.findIndex((r) => r.id === recId);
    if (i < 0) return { error: "no such meeting" };
    const [record] = state.records.splice(i, 1);
    const items = state.followUps.filter((f) => f.sourceId === recId);
    state.followUps = state.followUps.filter((f) => f.sourceId !== recId);
    const until = new Date(now.getTime() + TRASH_DAYS() * 86400000).toISOString();
    state.trash.push({ record, followUps: items, trashedAt: now.toISOString(), until });
    return { ok: true, title: record.title, items: items.length, until };
  });
}
function restoreRecord(recId) {
  return mutate((state) => {
    const i = state.trash.findIndex((t) => t.record.id === recId);
    if (i < 0) return { error: "not in the trash (it may be more than 7 days old)" };
    const [t] = state.trash.splice(i, 1);
    state.records.push(t.record);
    state.followUps.push(...t.followUps);
    return { ok: true, title: t.record.title, items: t.followUps.length };
  });
}
function deleteForever(recId) {
  return mutate((state) => {
    const i = state.trash.findIndex((t) => t.record.id === recId);
    if (i < 0) return { error: "not in the trash" };
    const [t] = state.trash.splice(i, 1);
    removeTranscript(t.record);
    return { ok: true };
  });
}
function listTrash({ now = new Date() } = {}) {
  const st = load();
  if (st.trash.some((t) => now - new Date(t.trashedAt) > TRASH_DAYS() * 86400000)) mutate((s2) => purgeOld(s2, now));
  return load().trash.map((t) => ({ id: t.record.id, title: t.record.title, date: t.record.date, kind: t.record.kind, items: t.followUps.length, trashedAt: t.trashedAt, until: t.until || new Date(new Date(t.trashedAt).getTime() + TRASH_DAYS() * 86400000).toISOString() }))
    .sort((a, b) => (a.trashedAt < b.trashedAt ? 1 : -1));
}

module.exports = { renamePerson, unnamedPeople, syncMail, snooze, unsnooze, editFollowUp, renameRecord, trashRecord, restoreRecord, deleteForever, listTrash, similar, upsertTracker, whoOwesWhom, saveMeeting, addFollowUp, addMailFollowUp, listFollowUps, listUnconfirmed, confirmFollowUp, confirmReasons, mergeFollowUps, archiveClosed, corruptionNotice, clearCorruptionNotice, markDone, reopen, getFollowUp, listRecords, getRecord, lastMeeting, stats, filePath, normalizeDue, DIRECTIONS };
