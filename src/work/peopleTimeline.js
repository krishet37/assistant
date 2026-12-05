// People timeline — your whole history with a person, assembled from the record
// book: every meeting, mail and follow-up that involves them, newest-first, with
// how many are still open and when you last/first dealt with them. Contacts shows
// the open load; this is the chronological story. Pure read over src/work/records.js
// (now injectable for tests).

const records = () => require("./records");
const norm = (s) => String(s || "").trim().toLowerCase();
const contains = (hay, needle) => { const a = norm(hay), b = norm(needle); return !!a && !!b && (a.includes(b) || b.includes(a)); };
const ms = (x) => (x ? Date.parse(x) || 0 : 0);

function timeline(name, { now = () => new Date(), rec = records() } = {}) {
  if (!name || !String(name).trim()) return { error: "who?" };
  const fus = rec.listFollowUps({ status: "all", now }).filter((f) => f.who && contains(f.who, name));
  const recs = rec.listRecords().filter((r) => (r.from && contains(r.from, name)) || contains(r.title, name) || contains(r.summary, name));

  const events = [];
  for (const f of fus) events.push({ at: ms(f.createdAt), date: String(f.createdAt || "").slice(0, 10), kind: "follow-up", what: f.what, status: f.status, due: f.due, source: f.source });
  for (const r of recs) events.push({ at: ms(r.createdAt) || ms(r.date), date: r.date || String(r.createdAt || "").slice(0, 10), kind: r.kind, what: r.title, summary: r.summary });
  events.sort((a, b) => b.at - a.at);

  const open = fus.filter((f) => f.status === "open");
  return {
    name: String(name).trim(),
    events,
    open: open.length,
    lastTouch: events.length ? events[0].date : null,
    firstSeen: events.length ? events[events.length - 1].date : null,
  };
}

function render(tl) {
  if (tl.error) return tl.error;
  if (!tl.events.length) return `No history with ${tl.name} yet.`;
  const tag = { meeting: "🗓", mail: "✉", "follow-up": "☐" };
  const L = [`${tl.name} — ${tl.events.length} event(s), ${tl.open} open · last ${tl.lastTouch}, since ${tl.firstSeen}:`];
  for (const e of tl.events.slice(0, 12)) L.push(`  ${e.date || "?"} ${tag[e.kind] || "•"} ${e.what}${e.status === "done" ? " (done)" : ""}`);
  return L.join("\n");
}

module.exports = { timeline, render };
