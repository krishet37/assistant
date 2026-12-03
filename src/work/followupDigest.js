// Proactive follow-up engine — turns the passive record book (src/work/records.js)
// into something that chases YOU. A digest buckets open items by urgency; nudges
// are short one-liners the ambient/alert layer can surface unprompted (overdue
// and due-today first), so nothing slips. Pure read over records; `now` injected.

const records = require("./records");

function digest({ now = () => new Date(), source = null } = {}) {
  const open = records.listFollowUps({ status: "open", source, now });
  const by = (w) => open.filter((f) => f.when === w);
  return {
    overdue: by("overdue"),
    today: by("today"),
    soon: by("soon"),
    later: by("later"),
    undated: by("undated"),
    total: open.length,
    counts: { overdue: by("overdue").length, today: by("today").length, soon: by("soon").length },
  };
}

// A human-readable digest (for a morning / end-of-day summary).
function render(d) {
  if (!d.total) return "You're all caught up — no open follow-ups. 🎉";
  const line = (f) => `  - ${f.what}${f.who ? ` — ${f.who}` : ""}${f.due ? ` (${String(f.due).slice(0, 10)})` : ""}${f.source === "mail" ? " [mail]" : ""}`;
  const L = [`${d.total} open follow-up${d.total === 1 ? "" : "s"}${d.counts.overdue ? ` — ${d.counts.overdue} OVERDUE` : ""}:`];
  const sec = (name, arr) => { if (arr.length) { L.push(`\n${name}:`); arr.forEach((f) => L.push(line(f))); } };
  sec("Overdue", d.overdue);
  sec("Today", d.today);
  sec("This week", d.soon);
  sec("Later", d.later);
  sec("No date", d.undated);
  return L.join("\n");
}

// Short proactive nudges (overdue + today first), capped — for ambient surfacing.
function nudges({ now = () => new Date(), max = 3 } = {}) {
  const d = digest({ now });
  const hot = [...d.overdue, ...d.today];
  const out = [];
  if (d.counts.overdue) out.push(`${d.counts.overdue} follow-up${d.counts.overdue === 1 ? " is" : "s are"} overdue.`);
  for (const f of hot.slice(0, max)) {
    out.push(`${f.when === "overdue" ? "Overdue" : "Due today"}: ${f.what}${f.who ? ` — ${f.who}` : ""}.`);
  }
  return out.slice(0, max + 1);
}

module.exports = { digest, render, nudges };
