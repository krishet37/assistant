// Wiring test for carry-over (meetingSeries) end-to-end through the REAL records
// layer, plus the "Slipping" section it feeds into the My Day brief. The pure
// carryover/slippage logic is covered by meeting-series(-depth)-test; this proves
// the plumbing: saved meetings → fromRecords(listRecords()) → digest, and that an
// empty/one-off history stays quiet. No model, no shell.
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "carryover-"));
process.env.FRIDAY_RECORDS_FILE = path.join(TMP, "followups.json");
process.env.FRIDAY_DATA_DIR = TMP;
process.env.FRIDAY_ME_NAME = "Alex";
fs.writeFileSync(process.env.FRIDAY_RECORDS_FILE, JSON.stringify({ records: [], followUps: [], trash: [] }));

const records = require("../src/work/records");
const MSE = require("../src/work/meetingSeries");
const MD = require("../src/work/myDay");

let pass = 0, fail = 0;
const T = (name, fn) => { try { fn(); pass++; } catch (e) { fail++; console.log("FAIL ", name, "\n      ", String((e && e.message) || e).split("\n")[0]); } };

// A one-off meeting and a non-meeting record should never produce a series.
T("fromRecords on an empty ledger → no series", () => assert.deepStrictEqual(MSE.fromRecords(records.listRecords()), []));

// Two occurrences of the same weekly meeting, one task still open across both
// with its due date pushed later: a carryover that is slipping.
records.saveMeeting(
  { title: "Weekly Standup", summary: "", actionItems: [{ what: "ship the status report", owner: "Dana", due: "2026-12-10" }] },
  { source: "test", date: "2026-12-01" }
);
records.saveMeeting(
  { title: "Weekly Standup", summary: "", actionItems: [{ what: "ship the status report", owner: "Dana", due: "2026-12-18" }] },
  { source: "test", date: "2026-12-08" }
);
// A one-off meeting that must NOT become a series.
records.saveMeeting(
  { title: "Board Review", summary: "", actionItems: [{ what: "approve the budget", owner: "Alex" }] },
  { source: "test", date: "2026-12-05" }
);

const digest = MSE.fromRecords(records.listRecords());

T("a task open across two occurrences is detected through the real records layer", () => {
  assert.strictEqual(digest.length, 1, "exactly one recurring series");
  assert.strictEqual(digest[0].title, "Weekly Standup");
  assert.ok(digest[0].carryover.some((c) => /status report/.test(c.what) && c.times === 2));
});
T("the slipping due date survives the round-trip (from → to)", () => {
  const c = digest[0].slipped.find((x) => /status report/.test(x.what));
  assert.ok(c, "the report item is flagged as slipped");
  assert.strictEqual(c.dueFrom, "2026-12-10");
  assert.strictEqual(c.dueTo, "2026-12-18");
});
T("the carried-through owner is kept", () => assert.strictEqual(digest[0].carryover[0].owner, "Dana"));
T("non-meeting / one-off records are ignored", () => assert.ok(!digest.some((s) => /Board Review/.test(s.title))));

// My Day brief: the digest feeds a "Slipping" section + a Focus line.
T("myDay shows a Slipping section when a series has carryover", () => {
  const board = MD.compose({ series: digest, now: () => new Date("2026-12-20T09:00:00") });
  const sec = board.sections.find((s) => s.title === "Slipping");
  assert.ok(sec, "a Slipping section is present");
  assert.ok(sec.items.some((it) => /status report/.test(it) && /slipped/i.test(it)));
  assert.ok(MD.render(board).includes("Slipping"));
});
T("myDay stays quiet about slipping when there is no series", () => {
  const board = MD.compose({ series: [], now: () => new Date("2026-12-20T09:00:00") });
  assert.ok(!board.sections.some((s) => s.title === "Slipping"));
});

console.log(`${fail ? "" : "OK — "}carryover-wiring: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
