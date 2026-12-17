// DEPTH battery for spreadsheetReport — 20 adversarial scenarios. Profile rows
// (per-column type/missing/distinct/stats/top), grouped summaries (sum/avg/count/
// min/max), and a written .xlsx report. Deterministic math; the written file is
// round-tripped back through xlsxRead. Hermetic temp file. No model.
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const SR = require("../src/work/spreadsheetReport");
const R = require("../src/work/xlsxRead");

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fri-sr-"));
let pass = 0, fail = 0;
const T = (name, fn) => { try { fn(); pass++; } catch (e) { fail++; console.log("FAIL ", name, "\n      ", String((e && e.message) || e).split("\n")[0]); } };

const rows = [
  { region: "East", amount: "100", rep: "Priya" },
  { region: "West", amount: "50", rep: "Rahul" },
  { region: "East", amount: "30", rep: "Priya" },
  { region: "West", amount: "", rep: "Deepa" },
];

// ── profile ──────────────────────────────────────────────────────────────────
T("profile reports row count and columns", () => { const p = SR.profile(rows); assert.strictEqual(p.rows, 4); assert.strictEqual(p.columns.length, 3); });
T("a numeric column is typed number with stats", () => { const amt = SR.profile(rows).columns.find((c) => c.name === "amount"); assert.strictEqual(amt.type, "number"); assert.strictEqual(amt.sum, 180); assert.strictEqual(amt.min, 30); assert.strictEqual(amt.max, 100); });
T("missing values are counted", () => { const amt = SR.profile(rows).columns.find((c) => c.name === "amount"); assert.strictEqual(amt.missing, 1); });
T("mean and median are computed", () => { const amt = SR.profile(rows).columns.find((c) => c.name === "amount"); assert.strictEqual(amt.mean, 60); assert.strictEqual(amt.median, 50); });
T("a text column lists top categories", () => { const rep = SR.profile(rows).columns.find((c) => c.name === "rep"); assert.strictEqual(rep.type, "text"); assert.ok(rep.top[0].value === "Priya" && rep.top[0].n === 2); });
T("distinct counts unique present values", () => { const region = SR.profile(rows).columns.find((c) => c.name === "region"); assert.strictEqual(region.distinct, 2); });
T("a mostly-text column stays text (80% rule)", () => { const p = SR.profile([{ x: "1" }, { x: "2" }, { x: "a" }]); assert.strictEqual(p.columns[0].type, "text"); });
T("an 80%-numeric column is number", () => { const p = SR.profile([{ x: "1" }, { x: "2" }, { x: "3" }, { x: "4" }, { x: "a" }]); assert.strictEqual(p.columns[0].type, "number"); });
T("median of an even count averages the middle two", () => { const p = SR.profile([{ n: "1" }, { n: "2" }, { n: "3" }, { n: "4" }]); assert.strictEqual(p.columns[0].median, 2.5); });
T("empty rows profile safely", () => assert.deepStrictEqual(SR.profile([]), { rows: 0, columns: [] }));

// ── summarize ────────────────────────────────────────────────────────────────
T("summarize needs a groupBy", () => assert.ok(/groupBy column is required/.test(SR.summarize(rows, {}).error)));
T("summarize sums a value by group", () => { const s = SR.summarize(rows, { groupBy: "region", valueCol: "amount", agg: "sum" }); const east = s.rows.find((r) => r.region === "East"); assert.strictEqual(east.sum_amount, 130); });
T("summarize counts rows per group with no valueCol", () => { const s = SR.summarize(rows, { groupBy: "region", agg: "count" }); assert.strictEqual(s.rows.find((r) => r.region === "West").count_rows, 2); });
T("summarize avg", () => { const s = SR.summarize(rows, { groupBy: "region", valueCol: "amount", agg: "avg" }); assert.strictEqual(s.rows.find((r) => r.region === "East").avg_amount, 65); });
T("summarize max", () => { const s = SR.summarize(rows, { groupBy: "region", valueCol: "amount", agg: "max" }); assert.strictEqual(s.rows.find((r) => r.region === "East").max_amount, 100); });
T("summarize sorts groups by the metric desc", () => { const s = SR.summarize(rows, { groupBy: "region", valueCol: "amount", agg: "sum" }); assert.strictEqual(s.rows[0].region, "East"); });

// ── report (writes + round-trips) ────────────────────────────────────────────
T("report errors on no rows", () => assert.ok(/no rows/.test(SR.report([]).error)));
T("report returns a profile and summary", () => { const r = SR.report(rows, { groupBy: "region", valueCol: "amount" }); assert.ok(r.profile.rows === 4 && r.summary.rows.length === 2); });
T("report writes an xlsx that reads back", () => { const out = path.join(dir, "rep.xlsx"); const r = SR.report(rows, { groupBy: "region", valueCol: "amount", agg: "sum", outFile: out }); assert.strictEqual(r.path, out); const back = R.readRows(out); assert.ok(back.some((x) => x.region === "East")); });
T("the written report appends a Total row (2 groups + total)", () => { const out = path.join(dir, "rep2.xlsx"); SR.report(rows, { groupBy: "region", valueCol: "amount", agg: "sum", outFile: out }); const back = R.readRows(out); assert.strictEqual(back.length, 3); });

console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
