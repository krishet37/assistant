// DEPTH battery for timeMachine — 20 adversarial scenarios. Longitudinal machine
// memory: gather compact snapshots, diff two, summarize "what changed since X",
// recall what was open near a time, and find when a metric first crossed a
// threshold. Snapshots are injected so the timeline logic is tested with no
// hardware and no stored file. Deterministic.
const assert = require("assert");
const TM = require("../src/work/timeMachine");

let pass = 0, fail = 0;
const T = (name, fn) => { try { fn(); pass++; } catch (e) { fail++; console.log("FAIL ", name, "\n      ", String((e && e.message) || e).split("\n")[0]); } };
const MIN = 60000;
const snap = (t, ram, disk, wins = [], apps = []) => ({ ts: t, ramUsedPct: ram, diskFreePct: disk, windows: wins, topApps: apps });

// ── gather (injected sources) ────────────────────────────────────────────────
T("gather pulls fields from injected system info", () => { const s = TM.gather({ system: { ramUsedPct: 70, ramTotalGb: 8, disks: [{ freePct: 40 }], uptimeHours: 3 }, windows: ["VS Code"], processes: ["node"] }); assert.strictEqual(s.ramUsedPct, 70); assert.strictEqual(s.diskFreePct, 40); });
T("gather filters out the Program Manager window", () => { const s = TM.gather({ system: {}, windows: ["Program Manager", "Chrome"], processes: [] }); assert.deepStrictEqual(s.windows, ["Chrome"]); });
T("gather stamps a timestamp", () => assert.ok(typeof TM.gather({ system: {}, windows: [], processes: [] }).ts === "number"));

// ── diff ─────────────────────────────────────────────────────────────────────
const a = snap(1000 * MIN, 50, 60, ["A", "B"], ["node"]);
const b = snap(1030 * MIN, 65, 55, ["B", "C"], ["chrome"]);
T("diff computes minutes apart", () => assert.strictEqual(TM.diff(a, b).minutesApart, 30));
T("diff computes RAM delta", () => assert.strictEqual(TM.diff(a, b).ramDelta, 15));
T("diff computes disk delta", () => assert.strictEqual(TM.diff(a, b).diskDelta, -5));
T("diff lists windows opened", () => assert.deepStrictEqual(TM.diff(a, b).windowsOpened, ["C"]));
T("diff lists windows closed", () => assert.deepStrictEqual(TM.diff(a, b).windowsClosed, ["A"]));
T("diff reports the current apps", () => assert.deepStrictEqual(TM.diff(a, b).appsNow, ["chrome"]));
T("diff needs two snapshots", () => assert.ok(/two snapshots/.test(TM.diff(a, null).error)));

// ── changesSince ─────────────────────────────────────────────────────────────
const history = [snap(1000 * MIN, 40, 70, ["A"]), snap(1060 * MIN, 55, 65, ["A", "B"]), snap(1120 * MIN, 80, 60, ["B", "C"])];
T("changesSince diffs latest vs the snapshot nearest the time", () => { const d = TM.changesSince(1060 * MIN, { snaps: history }); assert.strictEqual(d.ramDelta, 25); });
T("changesSince writes a human summary", () => { const d = TM.changesSince(1000 * MIN, { snaps: history }); assert.ok(/RAM \+40%/.test(d.summary)); });
T("changesSince needs at least two snapshots", () => assert.ok(/not enough history/.test(TM.changesSince(0, { snaps: [history[0]] }).error)));

// ── recallAround ─────────────────────────────────────────────────────────────
T("recallAround surfaces windows open near a time", () => { const r = TM.recallAround(new Date(1060 * MIN), { snaps: history, windowMin: 90 }); assert.ok(r.found && r.windows.includes("B")); });
T("recallAround reports nothing when no history is near", () => { const r = TM.recallAround(new Date(5000 * MIN), { snaps: history }); assert.strictEqual(r.found, false); });
T("recallAround rejects an unparseable time", () => assert.ok(/couldn't understand/.test(TM.recallAround("whenever", { snaps: history }).error)));

// ── firstCrossed ─────────────────────────────────────────────────────────────
T("firstCrossed finds when RAM first went over a threshold", () => { const r = TM.firstCrossed("ramUsedPct", 75, { snaps: history }); assert.strictEqual(r.value, 80); assert.strictEqual(r.ts, 1120 * MIN); });
T("firstCrossed below a threshold", () => { const r = TM.firstCrossed("diskFreePct", 62, { snaps: history, above: false }); assert.strictEqual(r.value, 60); });
T("firstCrossed returns not-found when never crossed", () => assert.strictEqual(TM.firstCrossed("ramUsedPct", 99, { snaps: history }).found, false));

// ── stats ────────────────────────────────────────────────────────────────────
T("stats reports the snapshot count and span", () => { const s = TM.stats({ snaps: history }); assert.strictEqual(s.snapshots, 3); assert.ok(s.from && s.to); });

console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
