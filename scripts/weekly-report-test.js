// Weekly status report: done this week, open, at-risk, by project.
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "weekly-"));
process.env.FRIDAY_RECORDS_FILE = path.join(TMP, "followups.json");
process.env.FRIDAY_DATA_DIR = TMP;

const now = () => new Date("2026-12-14T09:00:00");
const dAgo = (n) => new Date(new Date("2026-12-14T09:00:00").getTime() - n * 86400000).toISOString();
const seed = {
  records: [],
  followUps: [
    { id: "d1", status: "done", doneAt: dAgo(2), what: "shipped the deck", who: "Dana", direction: "mine", workspace: "acme-program", createdAt: dAgo(9) },
    { id: "d2", status: "done", doneAt: dAgo(20), what: "old thing", direction: "mine", workspace: "acme-program", createdAt: dAgo(30) }, // outside the week
    { id: "o1", status: "open", what: "overdue task", direction: "mine", workspace: "acme-program", due: "2026-12-09", timelineKind: "date", createdAt: dAgo(15) },
    { id: "o2", status: "open", what: "due soon", direction: "mine", workspace: "initiatives", due: "2026-12-16", timelineKind: "date", createdAt: dAgo(1) },
  ],
  trash: [],
};
fs.writeFileSync(process.env.FRIDAY_RECORDS_FILE, JSON.stringify(seed));

const W = require("../src/work/weeklyReport");

let pass = 0, fail = 0;
const T = (name, fn) => { try { fn(); pass++; } catch (e) { fail++; console.log("FAIL ", name, "\n      ", String((e && e.message) || e).split("\n")[0]); } };

T("counts only work completed within the window", () => {
  const r = W.report({ now, days: 7 });
  assert.strictEqual(r.doneCount, 1);
  assert.strictEqual(r.done[0].what, "shipped the deck");
});

T("summarises open / overdue / due-this-week", () => {
  const r = W.report({ now, days: 7 });
  assert.strictEqual(r.open, 2);
  assert.strictEqual(r.overdue, 1);
  assert.strictEqual(r.dueThisWeek, 1);
});

T("surfaces the overdue item as at-risk", () => {
  const r = W.report({ now, days: 7 });
  assert.ok(r.atRisk.some((x) => x.what === "overdue task"));
});

T("breaks down by project", () => {
  const r = W.report({ now, days: 7 });
  const acme = r.projects.find((p) => p.id === "acme-program");
  assert.ok(acme && acme.done === 1 && acme.open === 1 && acme.overdue === 1);
});

T("renders readable text", () => {
  const txt = W.render(W.report({ now, days: 7 }));
  assert.ok(/Weekly status/.test(txt) && /shipped the deck/.test(txt) && /By project/.test(txt));
});

console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
