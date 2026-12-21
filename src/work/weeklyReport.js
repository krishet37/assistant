// WEEKLY STATUS REPORT — "what got done, what's open, what's at risk, by
// project" over the last N days, as a shareable write-up. Pure aggregation over
// the ledger + priority ranker; the same data powers an email draft to a boss.

const records = require("./records");
const ws = require("../friday/workspaces");
const priority = require("./priority");

const pad = (n) => String(n).padStart(2, "0");
const localDate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const wsOf = (f) => require("../friday/workspaces").of(f);

function report({ now = () => new Date(), days = 7 } = {}) {
  const t = now();
  const since = t.getTime() - days * 86400000;
  const all = records.listFollowUps({ status: "all", now });
  const done = all.filter((f) => f.status === "done" && f.doneAt && Date.parse(f.doneAt) >= since);
  const open = records.listFollowUps({ status: "open", now });
  const ranked = priority.rank(open, priority.configFromProfile(now));
  const atRisk = ranked
    .filter((f) => f.bucket === "overdue" || (f.factors || []).some((x) => /at risk|blocking you/.test(x.label)))
    .slice(0, 8)
    .map((f) => ({ what: f.what, who: f.who, when: f.when, why: f.why }));
  const projects = ws.list().map((w) => {
    const o = open.filter((f) => wsOf(f) === w.id);
    const d = done.filter((f) => wsOf(f) === w.id);
    return {
      id: w.id, name: w.name, open: o.length, done: d.length,
      iOwe: o.filter((x) => x.direction === "mine").length,
      owedToMe: o.filter((x) => x.direction === "theirs").length,
      overdue: o.filter((x) => x.when === "overdue").length,
    };
  }).filter((p) => p.open || p.done);
  return {
    from: localDate(new Date(since)), to: localDate(t), days,
    doneCount: done.length,
    done: done.map((f) => ({ what: f.what, who: f.who, workspace: wsOf(f), doneAt: f.doneAt })),
    open: open.length,
    overdue: open.filter((f) => f.when === "overdue").length,
    dueThisWeek: open.filter((f) => f.when === "soon" || f.when === "today").length,
    atRisk, projects,
  };
}

function render(data) {
  const L = [`Weekly status — ${data.from} to ${data.to}`, ""];
  L.push(`Done this week: ${data.doneCount} · Open: ${data.open} (${data.overdue} overdue, ${data.dueThisWeek} due this week)`, "");
  if (data.done.length) {
    L.push("Completed:");
    data.done.slice(0, 15).forEach((d) => L.push(`  ✓ ${d.what}${d.who ? ` (${d.who})` : ""}`));
    if (data.done.length > 15) L.push(`  …and ${data.done.length - 15} more`);
    L.push("");
  }
  if (data.atRisk.length) {
    L.push("At risk / overdue:");
    data.atRisk.forEach((r) => L.push(`  ⚠ ${r.what}${r.who ? ` (${r.who})` : ""} — ${r.why}`));
    L.push("");
  }
  if (data.projects.length) {
    L.push("By project:");
    data.projects.forEach((p) => L.push(`  ${p.name}: ${p.done} done, ${p.open} open (you owe ${p.iOwe}, owed to you ${p.owedToMe}${p.overdue ? `, ${p.overdue} overdue` : ""})`));
  }
  return L.join("\n").trim();
}

module.exports = { report, render };
