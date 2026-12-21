// Per-project rollup: the open ledger grouped by workspace (project).
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "rollup-"));
process.env.FRIDAY_RECORDS_FILE = path.join(TMP, "followups.json");
process.env.FRIDAY_DATA_DIR = TMP;

const now = () => new Date("2026-12-14T09:00:00");
const iso = "2026-12-01T00:00:00.000Z";
const seed = {
  records: [{ id: "mtg_1", kind: "meeting", title: "Acme kickoff", date: "2026-12-10", workspace: "acme-program", createdAt: iso }],
  followUps: [
    { id: "a1", status: "open", source: "meeting", direction: "mine", what: "send deck", who: "Dana", owner: "me", workspace: "acme-program", due: "2026-12-10", timelineKind: "date", createdAt: iso }, // overdue
    { id: "a2", status: "open", source: "meeting", direction: "theirs", what: "the invoice", who: "Morgan", owner: "Morgan", workspace: "acme-program", due: "2026-12-20", timelineKind: "date", createdAt: iso },
    { id: "a3", status: "open", source: "meeting", direction: "unassigned", what: "book venue", workspace: "acme-program", createdAt: iso },
    { id: "b1", status: "open", source: "meeting", direction: "mine", what: "draft policy", owner: "me", workspace: "initiatives", due: "2026-12-18", timelineKind: "date", createdAt: iso },
  ],
  trash: [],
};
fs.writeFileSync(process.env.FRIDAY_RECORDS_FILE, JSON.stringify(seed));

const R = require("../src/work/projectRollup");

let pass = 0, fail = 0;
const T = (name, fn) => { try { fn(); pass++; } catch (e) { fail++; console.log("FAIL ", name, "\n      ", String((e && e.message) || e).split("\n")[0]); } };
const proj = (data, id) => data.projects.find((p) => p.id === id);

T("groups open items by project with correct counts", () => {
  const data = R.rollup({ now });
  const acme = proj(data, "acme-program");
  assert.ok(acme, "acme project present");
  assert.strictEqual(acme.open, 3);
  assert.strictEqual(acme.iOwe, 1);
  assert.strictEqual(acme.owedToMe, 1);
  assert.strictEqual(acme.unassigned, 1);
  assert.strictEqual(acme.overdue, 1);
});

T("reports the next deadline and the last meeting", () => {
  const acme = proj(R.rollup({ now }), "acme-program");
  assert.strictEqual(String(acme.nextDue).slice(0, 10), "2026-12-10");
  assert.ok(acme.lastMeeting && acme.lastMeeting.title === "Acme kickoff");
});

T("the other project is separate", () => {
  const init = proj(R.rollup({ now }), "initiatives");
  assert.strictEqual(init.open, 1);
  assert.strictEqual(init.iOwe, 1);
  assert.strictEqual(init.lastMeeting, null);
});

T("top priorities are included, most-urgent first", () => {
  const acme = proj(R.rollup({ now }), "acme-program");
  assert.ok(acme.top.length >= 1 && acme.top.length <= 3);
  assert.strictEqual(acme.top[0].what, "send deck"); // overdue → ranks first
});

T("render produces readable text", () => {
  const txt = R.render(R.rollup({ now }));
  assert.ok(/Acme kickoff/.test(txt) && /you owe 1/.test(txt) && /overdue/.test(txt));
});

console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
