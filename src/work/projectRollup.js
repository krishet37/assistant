// PER-PROJECT ROLLUP — "where does each project stand?" in one view.
// Groups the open ledger by workspace (project): how many you owe / are owed /
// overdue / unassigned, the next deadline, the top few priorities, and the last
// meeting. Pure aggregation over the ledger + priority ranker; testable.

const records = require("./records");
const ws = require("../friday/workspaces");
const priority = require("./priority");

function rollup({ now = () => new Date() } = {}) {
  const projects = ws.list().map((w) => {
    const open = records.listFollowUps({ status: "open", workspace: w.id, now });
    const by = (d) => open.filter((f) => f.direction === d).length;
    const dated = open.filter((f) => f.due).sort((a, b) => String(a.due).localeCompare(String(b.due)));
    const meetings = records.listRecords({ workspace: w.id }).filter((r) => r.kind === "meeting");
    const top = priority.list({ workspace: w.id, now, limit: 3 });
    return {
      id: w.id, name: w.name,
      open: open.length, iOwe: by("mine"), owedToMe: by("theirs"), unassigned: by("unassigned"),
      overdue: open.filter((f) => f.when === "overdue").length,
      nextDue: dated.length ? dated[0].due : null,
      top: top.map((f) => ({ what: f.what, who: f.who, when: f.when, why: f.why })),
      lastMeeting: meetings[0] ? { id: meetings[0].id, title: meetings[0].title, date: meetings[0].date } : null,
    };
  }).filter((p) => p.open || p.lastMeeting);
  return { projects };
}

function render(data) {
  if (!data.projects.length) return "No projects with anything open yet.";
  const L = [];
  for (const p of data.projects) {
    const bits = [`you owe ${p.iOwe}`, `owed to you ${p.owedToMe}`, p.unassigned ? `${p.unassigned} unassigned` : null, p.overdue ? `${p.overdue} overdue` : null].filter(Boolean);
    L.push(`${p.name} — ${p.open} open (${bits.join(", ")})${p.nextDue ? ` · next due ${String(p.nextDue).slice(0, 10)}` : ""}`);
    for (const t of p.top) L.push(`   • ${t.what}${t.who ? ` (${t.who})` : ""} — ${t.why}`);
    if (p.lastMeeting) L.push(`   last meeting: ${p.lastMeeting.title} (${p.lastMeeting.date})`);
    L.push("");
  }
  return L.join("\n").trim();
}

module.exports = { rollup, render };
