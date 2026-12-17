// Proactive follow-up engine — turns the passive record book (src/work/records.js)
// into something that chases YOU, along both sides of the ledger:
//   • what YOU owe (do it)          • what's OWED TO YOU (chase that person)
//   • FYI between others — shown in the digest, never nagged about
// A digest buckets open items by urgency; nudges are short one-liners the
// ambient/alert layer can surface unprompted. Pure read over records; `now` injected.

const records = require("./records");

function digest({ now = () => new Date(), source = null } = {}) {
  const open = records.listFollowUps({ status: "open", source, now });
  const by = (w) => open.filter((f) => f.when === w);
  const side = (d) => open.filter((f) => f.direction === d);
  return {
    overdue: by("overdue"),
    today: by("today"),
    soon: by("soon"),
    later: by("later"),
    undated: by("undated"),
    youOwe: side("mine"),
    owedToYou: side("theirs"),
    fyi: side("others"),
    unassigned: side("unassigned"),
    total: open.length,
    counts: {
      overdue: by("overdue").length, today: by("today").length, soon: by("soon").length,
      youOwe: side("mine").length, owedToYou: side("theirs").length,
    },
  };
}

const tag = (f) => (f.direction === "theirs" ? ` [waiting on ${f.who || "them"}]` : f.direction === "others" ? " [FYI]" : f.direction === "unassigned" ? " [no owner]" : "");

// A human-readable digest (for a morning / end-of-day summary).
function render(d) {
  if (!d.total) return "You're all caught up — no open follow-ups. 🎉";
  const line = (f) => `  - ${f.what}${f.direction === "mine" && f.who ? ` → ${f.who}` : ""}${f.due ? ` (${String(f.due).slice(0, 10)})` : f.dueText ? ` (${f.dueText})` : ""}${tag(f)}${f.source === "mail" ? " [mail]" : ""}`;
  const head = [`${d.total} open follow-up${d.total === 1 ? "" : "s"}${d.counts.overdue ? ` — ${d.counts.overdue} OVERDUE` : ""}`];
  if (d.counts.youOwe || d.counts.owedToYou) head.push(` (you owe ${d.counts.youOwe}, owed to you ${d.counts.owedToYou})`);
  const L = [head.join("") + ":"];
  const sec = (name, arr) => { if (arr.length) { L.push(`\n${name}:`); arr.forEach((f) => L.push(line(f))); } };
  sec("Overdue", d.overdue);
  sec("Today", d.today);
  sec("This week", d.soon);
  sec("Later", d.later);
  sec("No date", d.undated);
  return L.join("\n");
}

// Short proactive nudges, capped — for ambient surfacing. Order: a count line,
// then what you owe (overdue, then today), then people to chase (overdue, then
// today). FYI and ownerless items never nag.
function nudges({ now = () => new Date(), max = 3 } = {}) {
  const d = digest({ now });
  const hot = (dir) => [...d.overdue, ...d.today].filter((f) => f.direction === dir);
  const mine = hot("mine");
  const chase = hot("theirs");
  const naggable = mine.length + chase.length;
  const overdueNaggable = [...mine, ...chase].filter((f) => f.when === "overdue").length;
  const out = [];
  if (overdueNaggable) out.push(`${overdueNaggable} follow-up${overdueNaggable === 1 ? " is" : "s are"} overdue.`);
  for (const f of mine) out.push(`${f.when === "overdue" ? "Overdue" : "Due today"}: ${f.what}${f.who ? ` → ${f.who}` : ""}.`);
  for (const f of chase) out.push(`Chase ${f.who || "them"}: ${f.what}${f.when === "overdue" ? " (overdue)" : " (due today)"}.`);
  return naggable ? out.slice(0, max + 1) : [];
}

module.exports = { digest, render, nudges };
