// DEPTH battery for mdTable — 17 adversarial scenarios. "I pasted a table, give me
// the data": parse a Markdown/pipe table into header-keyed row objects. Must handle
// optional leading/trailing pipes, the ---|--- separator (incl alignment colons),
// ragged rows (pad short / truncate long to the header), escaped pipes, empty header
// cells, and text that isn't a table. Deterministic, no model.
const assert = require("assert");
const MT = require("../src/work/mdTable");

let pass = 0, fail = 0;
const T = (name, fn) => { try { fn(); pass++; } catch (e) { fail++; console.log("FAIL ", name, "\n      ", String((e && e.message) || e).split("\n")[0]); } };

// ── parse ────────────────────────────────────────────────────────────────────
T("a basic table → header-keyed row objects", () => { const { headers, rows } = MT.parse("| Name | Score |\n|------|-------|\n| Ada | 97 |\n| Bob | 85 |"); assert.deepStrictEqual(headers, ["Name", "Score"]); assert.deepStrictEqual(rows, [{ Name: "Ada", Score: "97" }, { Name: "Bob", Score: "85" }]); });
T("the separator row is skipped", () => { const { rows } = MT.parse("| A |\n|---|\n| 1 |"); assert.strictEqual(rows.length, 1); });
T("alignment colons in the separator are tolerated", () => { const { rows } = MT.parse("| L | R |\n|:---|---:|\n| a | b |"); assert.strictEqual(rows.length, 1); });
T("tables without outer pipes parse", () => { const { headers, rows } = MT.parse("Name | Score\n--- | ---\nAda | 97"); assert.deepStrictEqual(headers, ["Name", "Score"]); assert.strictEqual(rows[0].Score, "97"); });
T("a short (ragged) row is padded with empty strings", () => { const { rows } = MT.parse("| A | B | C |\n|---|---|---|\n| 1 | 2 |"); assert.strictEqual(rows[0].C, ""); });
T("an over-long row is truncated to the header width", () => { const { rows } = MT.parse("| A | B |\n|---|---|\n| 1 | 2 | 3 |"); assert.deepStrictEqual(Object.keys(rows[0]), ["A", "B"]); });
T("an escaped pipe inside a cell is preserved", () => { const { rows } = MT.parse("| expr | val |\n|---|---|\n| a \\| b | 1 |"); assert.strictEqual(rows[0].expr, "a | b"); });
T("an empty header cell becomes colN", () => { const { headers } = MT.parse("| | Score |\n|---|---|\n| x | 1 |"); assert.strictEqual(headers[0], "col1"); });
T("cells are trimmed", () => { const { rows } = MT.parse("| A |\n|---|\n|   spaced   |"); assert.strictEqual(rows[0].A, "spaced"); });
T("text with no pipes → empty result", () => { const r = MT.parse("just a sentence"); assert.deepStrictEqual(r, { headers: [], rows: [] }); });
T("null input → empty result", () => assert.deepStrictEqual(MT.parse(null), { headers: [], rows: [] }));
T("header is detected even with leading prose lines containing pipes? only real header (next row is separator)", () => { const { headers } = MT.parse("| A | B |\n|---|---|\n| 1 | 2 |"); assert.deepStrictEqual(headers, ["A", "B"]); });

// ── splitRow ─────────────────────────────────────────────────────────────────
T("splitRow strips the outer pipes", () => assert.deepStrictEqual(MT.splitRow("| a | b |"), ["a", "b"]));
T("splitRow keeps interior empties", () => assert.deepStrictEqual(MT.splitRow("| a || c |"), ["a", "", "c"]));
T("splitRow unescapes \\|", () => assert.deepStrictEqual(MT.splitRow("| a \\| b | c |"), ["a | b", "c"]));

// ── isSeparator ──────────────────────────────────────────────────────────────
T("a dashes row is a separator", () => assert.ok(MT.isSeparator("|---|---|")));
T("a data row is NOT a separator", () => assert.ok(!MT.isSeparator("| 1 | 2 |")));

console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
