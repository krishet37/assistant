// Habits — Friday notices what you do AFTER meetings and offers to do it for you.
//
// What it watches (all stored locally in <data>/habits/):
//   • meetings you save (the trigger)
//   • Friday commands you run afterwards ("draft notifications", "dashboard", ...)
//   • mail you SEND from Outlook afterwards (recipients + subject only, from the
//     mail sync — never the body)
//   • files you edit through Friday afterwards
//
// A habit is an action that followed at least FRIDAY_HABIT_MIN (default 3) of
// your recent meetings, and at least 60% of them, within FRIDAY_HABIT_HOURS
// (default 3) hours. It can be general ("after meetings you email the recap to
// the attendees") or tied to a word in the meeting title ("after *Walmart*
// meetings you update tracker.xlsx").
//
// Permission, twice:
//   1. a newly noticed habit is only a SUGGESTION — Friday asks whether to start
//      offering it. "no" means it's never offered again.
//   2. an approved habit is OFFERED after each matching meeting, and only runs
//      on a "yes" that time. Sending mail is never automatic: Friday only saves
//      a draft in Outlook.

const fs = require("fs");
const path = require("path");
const { dataPath, readJson, writeJson, withLock } = require("../friday/paths");

const eventsFile = () => process.env.FRIDAY_HABIT_EVENTS || dataPath("habits", "events.jsonl");
const habitsFile = () => process.env.FRIDAY_HABITS_FILE || dataPath("habits", "habits.json");
const seenMailFile = () => dataPath("habits", "seen-mail.json");

// Commands worth learning. Free-text chat is never logged.
const LEARNABLE = new Set(["draft notifications", "dashboard", "mail sync", "mail needs reply", "followups", "i owe", "owed to me", "my day", "contacts", "per person", "calendar"]);

function record(evt) {
  const e = { at: new Date().toISOString(), ...evt };
  try { fs.appendFileSync(eventsFile(), JSON.stringify(e) + "\n"); } catch {}
  return e;
}
const recordMeeting = ({ id, title, attendees = [], at } = {}) =>
  record({ type: "meeting", id, title: title || "Meeting", attendees: attendees.map((a) => ({ name: a.name || "", email: String(a.email || "").toLowerCase() })), ...(at ? { at } : {}) });
const recordCommand = (cmd) => (LEARNABLE.has(cmd) ? record({ type: "cmd", cmd }) : null);
const recordFileEdit = (file) => record({ type: "file_edit", file: path.resolve(file) });

// From the Outlook sync: one event per sent mail (deduped by id), timed at the real send time.
function recordSentMail(sent = []) {
  const seen = new Set(readJson(seenMailFile(), []));
  let added = 0;
  for (const m of sent) {
    if (!m.id || seen.has(m.id)) continue;
    seen.add(m.id);
    record({ type: "mail_sent", at: m.at, subject: m.subject || "", to: (m.to || []).filter((r) => r.type === 1).map((r) => ({ name: r.name || "", email: String(r.email || "").toLowerCase() })) });
    added++;
  }
  writeJson(seenMailFile(), [...seen].slice(-3000));
  return added;
}

function loadEvents() {
  try {
    return fs.readFileSync(eventsFile(), "utf8").split("\n").filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean)
      .sort((a, b) => new Date(a.at) - new Date(b.at));
  } catch { return []; }
}

const STOP = new Set(["meeting", "call", "sync", "weekly", "daily", "review", "update", "with", "team", "discussion", "catch", "about", "from", "the", "and", "for"]);
const titleWords = (t) => [...new Set(String(t || "").toLowerCase().match(/[\p{L}\p{N}]{4,}/gu) || [])].filter((w) => !STOP.has(w));
const RECAP = /\b(minutes|mom|notes|recap|summary|action items?|follow[- ]?up|next steps)\b/i;

// The action signatures one event stands for, given the meeting it followed.
function signatures(e, meeting) {
  if (e.type === "cmd") return [`cmd:${e.cmd}`];
  if (e.type === "file_edit") return [`file:${e.file}`];
  if (e.type === "mail_sent") {
    const sigs = [];
    const att = new Set((meeting.attendees || []).flatMap((a) => [a.email, String(a.name || "").toLowerCase()]).filter(Boolean));
    const overlap = (e.to || []).some((r) => att.has(r.email) || att.has(String(r.name || "").toLowerCase()));
    const aboutIt = RECAP.test(e.subject) || titleWords(meeting.title).some((w) => String(e.subject).toLowerCase().includes(w));
    if ((overlap || !att.size) && aboutIt) sigs.push("mail:recap");
    for (const r of e.to || []) if (r.email) sigs.push(`mail:to:${r.email}`);
    return sigs;
  }
  return [];
}

function label(sig, names = {}) {
  if (sig === "mail:recap") return "email the meeting recap to the attendees";
  if (sig.startsWith("mail:to:")) { const em = sig.slice(8); return `email ${names[em] || em} about the meeting`; }
  if (sig.startsWith("file:")) return `update ${path.basename(sig.slice(5))}`;
  if (sig === "cmd:draft notifications") return "draft the 'who to inform' messages";
  if (sig === "cmd:dashboard") return "open your dashboard";
  if (sig === "cmd:mail sync") return "sync your Outlook mail";
  return `run "${sig.replace(/^cmd:/, "")}"`;
}

// detect() -> candidate habits from the event log (pure over events).
function detect({ events = loadEvents(), windowHours = Number(process.env.FRIDAY_HABIT_HOURS) || 3, minCount = Number(process.env.FRIDAY_HABIT_MIN) || 3, minRatio = 0.6, lookback = 12 } = {}) {
  const meetings = events.filter((e) => e.type === "meeting").slice(-lookback);
  if (meetings.length < minCount) return [];
  const names = {};
  for (const e of events) for (const r of e.to || []) if (r.email && r.name) names[r.email] = r.name;
  const followed = meetings.map((m, i) => {
    const start = new Date(m.at).getTime();
    const nextAt = i + 1 < meetings.length ? new Date(meetings[i + 1].at).getTime() : Infinity;
    const end = Math.min(start + windowHours * 3600000, nextAt);
    const sigs = new Set();
    for (const e of events) { const t = new Date(e.at).getTime(); if (t > start && t <= end && e.type !== "meeting") signatures(e, m).forEach((s) => sigs.add(s)); }
    return { m, sigs };
  });
  const tally = (subset) => {
    const c = new Map();
    for (const f of subset) for (const s of f.sigs) c.set(s, (c.get(s) || 0) + 1);
    return [...c].filter(([, n]) => n >= minCount && n / subset.length >= minRatio).map(([sig, n]) => ({ sig, count: n, of: subset.length }));
  };
  const out = tally(followed).map((h) => ({ key: h.sig, keyword: null, ...h, label: label(h.sig, names) }));
  const general = new Set(out.map((h) => h.sig));
  // title-specific habits ("after Walmart meetings ...")
  const words = new Map();
  for (const f of followed) for (const w of titleWords(f.m.title)) words.set(w, (words.get(w) || 0) + 1);
  for (const [w, n] of words) {
    if (n < minCount) continue;
    for (const h of tally(followed.filter((f) => titleWords(f.m.title).includes(w)))) {
      if (general.has(h.sig)) continue;
      out.push({ key: `${w}|${h.sig}`, keyword: w, ...h, label: label(h.sig, names) });
    }
  }
  return out;
}

function loadHabits() { return readJson(habitsFile(), []); }

// Merge new candidates into the store. Declined habits stay declined.
function refresh(opts = {}) {
  return withLock(habitsFile(), () => {
    const store = loadHabits();
    const byKey = new Map(store.map((h) => [h.key, h]));
    const fresh = [];
    for (const c of detect(opts)) {
      const h = byKey.get(c.key);
      if (h) { h.count = c.count; h.of = c.of; h.label = c.label; continue; }
      const nh = { id: `h${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`, key: c.key, sig: c.sig, keyword: c.keyword, label: c.label, count: c.count, of: c.of, status: "new", createdAt: new Date().toISOString() };
      store.push(nh); fresh.push(nh);
    }
    writeJson(habitsFile(), store);
    return { fresh, all: store };
  });
}

const pending = () => loadHabits().filter((h) => h.status === "new");

function decide(idOrKey, approve) {
  return withLock(habitsFile(), () => {
    const store = loadHabits();
    const h = store.find((x) => x.id === idOrKey || x.key === idOrKey || x.id.endsWith(String(idOrKey)));
    if (!h) return { error: `no habit '${idOrKey}'` };
    h.status = approve ? "approved" : "declined";
    h.decidedAt = new Date().toISOString();
    writeJson(habitsFile(), store);
    return { ok: true, habit: h };
  });
}
const forget = (idOrKey) => decide(idOrKey, false);

// Approved habits that apply after this meeting.
function forMeeting(title) {
  const words = titleWords(title);
  return loadHabits().filter((h) => h.status === "approved" && (!h.keyword || words.includes(h.keyword)));
}

const describe = (h) => `${h.keyword ? `after "${h.keyword}" meetings` : "after meetings"} you usually ${h.label} (${h.count} of your last ${h.of})`;

module.exports = { record, recordMeeting, recordCommand, recordFileEdit, recordSentMail, loadEvents, detect, refresh, pending, decide, forget, forMeeting, loadHabits, describe, label, LEARNABLE };
