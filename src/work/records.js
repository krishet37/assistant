// Friday's RECORD BOOK — durable follow-ups from meetings and mails. A plain
// local log of what you still owe people, so nothing falls through the cracks.
//
// One JSON file holds two lists: `records` (each meeting or mail) and `followUps`
// (the open/closed items pulled from them). Everything is local; override the
// path with FRIDAY_RECORDS_FILE (tests do this so they never touch real data).

const fs = require("fs");
const path = require("path");

function filePath() {
  return process.env.FRIDAY_RECORDS_FILE || path.join(process.cwd(), "data", "records", "followups.json");
}

function load() {
  try {
    const raw = fs.readFileSync(filePath(), "utf8");
    const j = JSON.parse(raw);
    return { records: Array.isArray(j.records) ? j.records : [], followUps: Array.isArray(j.followUps) ? j.followUps : [] };
  } catch {
    return { records: [], followUps: [] };
  }
}

function save(state) {
  const f = filePath();
  fs.mkdirSync(path.dirname(f), { recursive: true });
  const tmp = f + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(state, null, 2));
  fs.renameSync(tmp, f); // atomic-ish replace
}

let _seq = 0;
function id(prefix) {
  _seq = (_seq + 1) % 1e6;
  return `${prefix}_${Date.now().toString(36)}${_seq.toString(36)}`;
}

// LOCAL calendar date (YYYY-MM-DD), never UTC — follow-up due dates are the
// user's local dates, so bucketing against a UTC "today" is off by a day for
// part of each day outside UTC.
const localDate = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const todayIso = () => localDate();

// Save a meeting (from meetingCompanion.analyze) and open a follow-up for each of
// its action items, notifications and follow-ups. Returns { record, opened }.
function saveMeeting(analysis, { source = "", date = todayIso() } = {}) {
  const { toFollowUps } = require("./meetingCompanion");
  const state = load();
  const rec = { id: id("mtg"), kind: "meeting", title: analysis.title || "Meeting", date, summary: analysis.summary || "", source, createdAt: new Date().toISOString() };
  state.records.push(rec);
  const opened = [];
  for (const it of toFollowUps(analysis)) {
    const fu = { id: id("fu"), source: "meeting", sourceId: rec.id, sourceTitle: rec.title, kind: it.kind, what: it.what, who: it.who || null, due: it.due || null, channel: it.channel || null, status: "open", createdAt: new Date().toISOString(), doneAt: null };
    state.followUps.push(fu);
    opened.push(fu);
  }
  save(state);
  return { record: rec, opened };
}

// Record a mail follow-up: "chase <who> about <what> by <due>". Also used when a
// pasted email implies a reply/action is owed.
function addMailFollowUp({ subject = "", who = null, what, due = null, channel = "email", from = null } = {}) {
  if (!what || !String(what).trim()) return { error: "a 'what' (the thing to follow up on) is required" };
  const state = load();
  const rec = { id: id("mail"), kind: "mail", title: subject || (what.length > 48 ? what.slice(0, 48) + "…" : what), date: todayIso(), from, createdAt: new Date().toISOString() };
  state.records.push(rec);
  const fu = { id: id("fu"), source: "mail", sourceId: rec.id, sourceTitle: rec.title, kind: "mail", what, who, due, channel, status: "open", createdAt: new Date().toISOString(), doneAt: null };
  state.followUps.push(fu);
  save(state);
  return { record: rec, followUp: fu };
}

// List follow-ups. Default: only open ones, soonest due first, undated last.
// Each item is tagged overdue/today/soon/later/undated for easy display.
function listFollowUps({ status = "open", source = null, now = () => new Date() } = {}) {
  const today = localDate(now());
  const items = load().followUps.filter((f) => (status === "all" ? true : f.status === status) && (source ? f.source === source : true));
  const bucket = (due) => {
    if (!due) return "undated";
    const d = String(due).slice(0, 10);
    if (d < today) return "overdue";
    if (d === today) return "today";
    const days = (new Date(d) - new Date(today)) / 86400000;
    return days <= 7 ? "soon" : "later";
  };
  return items
    .map((f) => ({ ...f, when: bucket(f.due) }))
    .sort((a, b) => {
      if (!a.due && b.due) return 1;
      if (a.due && !b.due) return -1;
      if (!a.due && !b.due) return a.createdAt < b.createdAt ? -1 : 1;
      return String(a.due).localeCompare(String(b.due));
    });
}

function markDone(followUpId) {
  const state = load();
  const fu = state.followUps.find((f) => f.id === followUpId || f.id.endsWith(followUpId));
  if (!fu) return { error: `no follow-up matching '${followUpId}'` };
  fu.status = "done";
  fu.doneAt = new Date().toISOString();
  save(state);
  return { ok: true, followUp: fu };
}

function reopen(followUpId) {
  const state = load();
  const fu = state.followUps.find((f) => f.id === followUpId || f.id.endsWith(followUpId));
  if (!fu) return { error: `no follow-up matching '${followUpId}'` };
  fu.status = "open";
  fu.doneAt = null;
  save(state);
  return { ok: true, followUp: fu };
}

function listRecords() {
  return load().records.slice().sort((a, b) => (a.date < b.date ? 1 : -1));
}

function stats({ now = () => new Date() } = {}) {
  const st = load();
  const open = listFollowUps({ status: "open", now });
  return {
    meetings: st.records.filter((r) => r.kind === "meeting").length,
    mails: st.records.filter((r) => r.kind === "mail").length,
    open: open.length,
    overdue: open.filter((f) => f.when === "overdue").length,
    today: open.filter((f) => f.when === "today").length,
  };
}

module.exports = { saveMeeting, addMailFollowUp, listFollowUps, markDone, reopen, listRecords, stats, filePath };
