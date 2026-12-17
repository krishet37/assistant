// DEPTH battery for csvClean — 25 adversarial scenarios. Turn a messy real-world CSV
// into tidy typed rows: detect delimiter, parse quoted/embedded-comma/doubled-quote/
// embedded-newline fields, strip BOM, normalize + de-dupe headers, trim, coerce
// numbers/booleans (but NOT single letters), drop empty rows/cols, dedupe rows, and
// optionally fill blanks down — with a report of every change. No model.
const assert = require("assert");
const C = require("../src/work/csvClean");

let pass = 0, fail = 0;
const T = (name, fn) => { try { fn(); pass++; } catch (e) { fail++; console.log("FAIL ", name, "\n      ", String((e && e.message) || e).split("\n")[0]); } };

// ── detectDelimiter ──────────────────────────────────────────────────────────
T("detects comma", () => assert.strictEqual(C.detectDelimiter("a,b,c\n1,2,3"), ","));
T("detects tab", () => assert.strictEqual(C.detectDelimiter("a\tb\tc"), "\t"));
T("detects semicolon", () => assert.strictEqual(C.detectDelimiter("a;b;c"), ";"));
T("detects pipe", () => assert.strictEqual(C.detectDelimiter("a|b|c"), "|"));

// ── parse ────────────────────────────────────────────────────────────────────
T("parses a quoted field with an embedded comma", () => { const { rows } = C.parse('a,b\n"x,y",z'); assert.deepStrictEqual(rows[1], ["x,y", "z"]); });
T("unescapes doubled quotes", () => { const { rows } = C.parse('a\n"say ""hi"""'); assert.strictEqual(rows[1][0], 'say "hi"'); });
T("handles a newline inside quotes", () => { const { rows } = C.parse('a,b\n"line1\nline2",z'); assert.strictEqual(rows[1][0], "line1\nline2"); });
T("strips a BOM", () => { const { rows } = C.parse("﻿a,b\n1,2"); assert.strictEqual(rows[0][0], "a"); });
T("handles CRLF line endings", () => { const { rows } = C.parse("a,b\r\n1,2"); assert.deepStrictEqual(rows[1], ["1", "2"]); });

// ── coerce ───────────────────────────────────────────────────────────────────
T("coerces a grouped number", () => assert.strictEqual(C.coerce("1,234.5"), 1234.5));
T("coerces a plain integer", () => assert.strictEqual(C.coerce("42"), 42));
T("coerces yes/true → true", () => { assert.strictEqual(C.coerce("yes"), true); assert.strictEqual(C.coerce("TRUE"), true); });
T("coerces no/false → false", () => assert.strictEqual(C.coerce("no"), false));
T("a single letter N is NOT a boolean", () => assert.strictEqual(C.coerce("N"), "N"));
T("empty stays empty", () => assert.strictEqual(C.coerce(""), ""));

// ── clean ────────────────────────────────────────────────────────────────────
T("normalizes header whitespace and reports it", () => { const r = C.clean(" First Name , Age \n a,1"); assert.ok(r.headers.includes("First Name") && r.report.headerChanges.length >= 1); });
T("snakeCase headers when asked", () => { const r = C.clean("First Name,Age\na,1", { snakeCase: true }); assert.deepStrictEqual(r.headers, ["first_name", "age"]); });
T("de-duplicates header names", () => { const r = C.clean("id,id\n1,2"); assert.deepStrictEqual(r.headers, ["id", "id_1"]); });
T("drops fully-empty rows", () => { const r = C.clean("a,b\n1,2\n,\n3,4"); assert.strictEqual(r.report.emptyRowsDropped, 1); assert.strictEqual(r.rows.length, 2); });
T("drops fully-empty columns", () => { const r = C.clean("a,b,c\n1,,3\n4,,6"); assert.strictEqual(r.report.emptyColsDropped, 1); assert.ok(!r.headers.includes("b")); });
T("de-duplicates identical rows", () => { const r = C.clean("a,b\n1,2\n1,2\n3,4"); assert.strictEqual(r.report.duplicatesDropped, 1); });
T("coerces body cells and counts them", () => { const r = C.clean("n,ok\n42,yes"); assert.strictEqual(r.rows[0].n, 42); assert.strictEqual(r.rows[0].ok, true); assert.ok(r.report.cellsCoerced >= 2); });
T("fillDown carries a value into blanks below it", () => { const r = C.clean("region,v\nEast,1\n,2\n,3", { fillDown: true }); assert.ok(r.rows.every((x) => x.region === "East")); assert.strictEqual(r.report.blanksFilled, 2); });
T("accepts an array of objects", () => { const r = C.clean([{ a: 1, b: 2 }, { a: 3, b: 4 }]); assert.deepStrictEqual(r.headers, ["a", "b"]); assert.strictEqual(r.rows.length, 2); });
T("empty input yields empty rows + headers", () => { const r = C.clean(""); assert.deepStrictEqual([r.rows, r.headers], [[], []]); });

console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
