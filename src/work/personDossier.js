// PER-PERSON DOSSIER — everything about one person in one view, for 1:1 prep:
// what they owe you, what you owe them, recent meetings together, and threads
// between them and others. Pure over the ledger; the app layer adds recent mail.

const records = require("./records");

const first = (s) => String(s || "").toLowerCase().split(/\s+/)[0];
function dossier(name, { now = () => new Date() } = {}) {
  const q = String(name || "").trim();
  if (!q) return null;
  const match = (x) => { const n = String(x || "").toLowerCase(); return !!n && (n === q.toLowerCase() || first(x) === first(q)); };
  const owes = records.whoOwesWhom({ now });
  const person = owes.people.find((p) => match(p.name));
  const iOwe = person ? person.iOwe : [];
  const theyOwe = person ? person.theyOwe : [];
  const meetings = records.listRecords().filter((r) => r.kind === "meeting" && (r.attendees || []).some((a) => match(a.name)))
    .slice(0, 6).map((r) => ({ id: r.id, title: r.title, date: r.date, summary: r.summary }));
  const involves = owes.between.filter((b) => match(b.from) || match(b.to));
  return {
    name: person ? person.name : q, iOwe, theyOwe, meetings, involves,
    counts: { iOwe: iOwe.length, theyOwe: theyOwe.length, meetings: meetings.length },
  };
}

const due = (f) => f.timeline || (f.due ? String(f.due).slice(0, 10) : "") || "no timeline";
function render(d) {
  if (!d) return "Who? Give a name.";
  const L = [d.name, ""];
  if (d.theyOwe.length) { L.push(`${d.name} owes you:`); d.theyOwe.forEach((f) => L.push(`  ⏳ ${f.what} (${due(f)})`)); L.push(""); }
  if (d.iOwe.length) { L.push(`You owe ${d.name}:`); d.iOwe.forEach((f) => L.push(`  ☐ ${f.what} (${due(f)})`)); L.push(""); }
  if (!d.theyOwe.length && !d.iOwe.length) L.push("Nothing open between you.", "");
  if (d.meetings.length) { L.push("Recent meetings together:"); d.meetings.forEach((m) => L.push(`  • ${m.title} (${m.date})`)); L.push(""); }
  if (d.involves.length) { L.push("Between them and others:"); d.involves.forEach((b) => L.push(`  · ${b.from} → ${b.to}: ${b.what}`)); }
  return L.join("\n").trim();
}

module.exports = { dossier, render };
