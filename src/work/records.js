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

const crypto = require("crypto");
const { dataPath, readJson, writeJson, withLock } = require("../friday/paths");
const { parseDue } = require("./dates");

const DIRECTIONS = ["mine", "theirs", "others", "unassigned"];

function filePath() {
  return process.env.FRIDAY_RECORDS_FILE || dataPath("records", "followups.json");
}

function load() {
  const j = readJson(filePath(), {});
  const followUps = (Array.isArray(j.followUps) ? j.followUps : []).map((f) => ({ direction: "mine", ...f })); // old items: yours
  return { records: Array.isArray(j.records) ? j.records : [], followUps };
}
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
  if (due == null || String(due).trim() === "") return { due: null, dueText: null };
  const s = String(due).trim();
  const d = parseDue(s, { today });
  return { due: d, dueText: d && /^\d{4}-\d{2}-\d{2}/.test(s) ? null : s };
}

function fingerprint(analysis, date) {
  const items = [...(analysis.actionItems || []), ...(analysis.notifications || []), ...(analysis.followUps || [])]
    .map((x) => String(x.what || "").toLowerCase().trim()).sort().join("|");
  return crypto.createHash("sha1").update(`${String(analysis.title || "").toLowerCase()}#${date}#${String(analysis.summary || "").slice(0, 200)}#${items}`).digest("hex").slice(0, 16);
}

// Save a meeting (from meetingCompanion.analyze) and open a follow-up per item.
// Saving the SAME analysis twice is a no-op that returns the first save.
function saveMeeting(analysis, { source = "", date = todayIso(), transcriptPath = null } = {}) {
  const { toFollowUps } = require("./meetingCompanion");
  const fp = fingerprint(analysis, date);
  return mutate((state) => {
    const dup = state.records.find((r) => r.kind === "meeting" && r.fingerprint === fp);
    if (dup) return { record: dup, opened: [], duplicate: true };
    const rec = {
      id: id("mtg"), kind: "meeting", title: analysis.title || "Meeting", date, summary: analysis.summary || "",
      attendees: analysis.attendees || [], language: analysis.language || null, source, transcriptPath, fingerprint: fp,
      analysis, createdAt: new Date().toISOString(),
    };
    state.records.push(rec);
    const opened = [];
    for (const it of toFollowUps(analysis)) {
      const fu = {
        id: id("fu"), source: "meeting", sourceId: rec.id, sourceTitle: rec.title, kind: it.kind,
        direction: DIRECTIONS.includes(it.direction) ? it.direction : "mine",
        what: it.what, owner: it.owner || null, counterpart: it.counterpart || null, who: it.who || null,
        due: it.due || null, dueText: null, channel: it.channel || null, status: "open",
        createdAt: new Date().toISOString(), doneAt: null,
      };
      state.followUps.push(fu);
      opened.push(fu);
    }
    return { record: rec, opened };
  });
}

// Add one follow-up by hand or from a mail, in either direction:
//   addFollowUp({ direction:"mine",   who:"Priya", what:"send the deck", due:"Friday" })   you owe Priya
//   addFollowUp({ direction:"theirs", who:"Rahul", what:"the invoice",   due:"12 Dec" })   Rahul owes you
function addFollowUp({ direction = "mine", subject = "", who = null, what, due = null, channel = null, from = null, source = "manual", ref = null } = {}) {
  if (!what || !String(what).trim()) return { error: "a 'what' (the thing to follow up on) is required" };
  if (!DIRECTIONS.includes(direction)) direction = "mine";
  const { due: d, dueText } = normalizeDue(due);
  return mutate((state) => {
    // the same open item for the same person isn't added twice
    const same = state.followUps.find((f) => f.status === "open" && f.direction === direction && String(f.what).toLowerCase() === String(what).toLowerCase() && String(f.who || "").toLowerCase() === String(who || "").toLowerCase());
    if (same) return { record: state.records.find((r) => r.id === same.sourceId) || null, followUp: same, duplicate: true };
    const rec = { id: id(source === "mail" ? "mail" : "note"), kind: source === "mail" ? "mail" : "note", title: subject || (what.length > 48 ? what.slice(0, 48) + "…" : what), date: todayIso(), from, ref, createdAt: new Date().toISOString() };
    state.records.push(rec);
    const fu = {
      id: id("fu"), source, sourceId: rec.id, sourceTitle: rec.title, kind: source === "mail" ? "mail" : direction === "theirs" ? "waiting" : "task",
      direction, what, owner: direction === "theirs" ? who : "me", counterpart: direction === "theirs" ? "me" : who, who,
      due: d, dueText, channel, ref, status: "open", createdAt: new Date().toISOString(), doneAt: null,
    };
    state.followUps.push(fu);
    return { record: rec, followUp: fu };
  });
}

// Back-compat: a mail follow-up is something you owe (a reply/action).
function addMailFollowUp({ subject = "", who = null, what, due = null, channel = "email", from = null, direction = "mine", ref = null } = {}) {
  return addFollowUp({ direction, subject, who, what, due, channel, from, source: "mail", ref });
}

// List follow-ups. Default: open ones, soonest due first, undated last. Each is
// tagged overdue/today/soon/later/undated. Filter by `direction` ("mine" etc.).
function listFollowUps({ status = "open", source = null, direction = null, now = () => new Date() } = {}) {
  const today = localDate(now());
  const dirs = direction == null ? null : [].concat(direction);
  const items = load().followUps.filter((f) => (status === "all" ? true : f.status === status) && (source ? f.source === source : true) && (dirs ? dirs.includes(f.direction) : true));
  const bucket = (due) => {
    if (!due) return "undated";
    const d = String(due).slice(0, 10);
    if (d < today) return "overdue";
    if (d === today) return "today";
    const days = (new Date(d) - new Date(today)) / 86400000;
    return days <= 7 ? "soon" : "later";
  };
  return items
    .map((f) => ({ ...f, when: bucket(f.due), daysOpen: Math.floor((now() - new Date(f.createdAt)) / 86400000) }))
    .sort((a, b) => {
      if (!a.due && b.due) return 1;
      if (a.due && !b.due) return -1;
      if (!a.due && !b.due) return a.createdAt < b.createdAt ? -1 : 1;
      return String(a.due).localeCompare(String(b.due));
    });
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
const reopen = (idPart) => setStatus(idPart, "open");

function getFollowUp(idPart) {
  const r = find(load(), idPart);
  return r.error ? r : { followUp: r.fu };
}

function listRecords() {
  return load().records.slice().sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
}
function getRecord(recId) { return load().records.find((r) => r.id === recId) || null; }
function lastMeeting() { return listRecords().find((r) => r.kind === "meeting") || null; }

function stats({ now = () => new Date() } = {}) {
  const st = load();
  const open = listFollowUps({ status: "open", now });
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

module.exports = { saveMeeting, addFollowUp, addMailFollowUp, listFollowUps, markDone, reopen, getFollowUp, listRecords, getRecord, lastMeeting, stats, filePath, normalizeDue, DIRECTIONS };
