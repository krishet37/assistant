// DEPTH battery for xlsxRead (reader) — 18 adversarial scenarios. Reads real .xlsx:
// shared strings, inline strings, numbers, booleans, cell-ref→column mapping (so
// gaps don't shift data), and multiple sheets. The strongest tests are full
// round-trips through the writer (xlsx.toBuffer → readRows). Dependency-free.
const assert = require("assert");
const R = require("../src/work/xlsxRead");
const X = require("../src/work/xlsx");

let pass = 0, fail = 0;
const T = (name, fn) => { try { fn(); pass++; } catch (e) { fail++; console.log("FAIL ", name, "\n      ", String((e && e.message) || e).split("\n")[0]); } };

// ── colIndex ─────────────────────────────────────────────────────────────────
T("colIndex A1→0", () => assert.strictEqual(R.colIndex("A1"), 0));
T("colIndex Z9→25", () => assert.strictEqual(R.colIndex("Z9"), 25));
T("colIndex AA1→26, AB12→27", () => { assert.strictEqual(R.colIndex("AA1"), 26); assert.strictEqual(R.colIndex("AB12"), 27); });

// ── parseSharedStrings ───────────────────────────────────────────────────────
T("parseSharedStrings reads simple strings", () => assert.deepStrictEqual(R.parseSharedStrings("<sst><si><t>hello</t></si><si><t>world</t></si></sst>"), ["hello", "world"]));
T("parseSharedStrings concatenates rich-text runs", () => assert.deepStrictEqual(R.parseSharedStrings("<sst><si><r><t>foo</t></r><r><t>bar</t></r></si></sst>"), ["foobar"]));
T("parseSharedStrings unescapes entities", () => assert.deepStrictEqual(R.parseSharedStrings("<sst><si><t>a &amp; b</t></si></sst>"), ["a & b"]));
T("parseSharedStrings of nothing is []", () => assert.deepStrictEqual(R.parseSharedStrings(""), []));

// ── parseSheet (gaps / types) ────────────────────────────────────────────────
T("parseSheet pads a gap so columns line up", () => { const m = R.parseSheet('<worksheet><row r="1"><c r="A1" t="inlineStr"><is><t>a</t></is></c><c r="C1" t="inlineStr"><is><t>c</t></is></c></row></worksheet>'); assert.deepStrictEqual(m[0], ["a", "", "c"]); });
T("parseSheet reads a number cell", () => { const m = R.parseSheet('<worksheet><row r="1"><c r="A1"><v>42</v></c></row></worksheet>'); assert.strictEqual(m[0][0], 42); });
T("parseSheet reads a boolean cell", () => { const m = R.parseSheet('<worksheet><row r="1"><c r="A1" t="b"><v>1</v></c></row></worksheet>'); assert.strictEqual(m[0][0], true); });
T("parseSheet resolves a shared-string index", () => { const m = R.parseSheet('<worksheet><row r="1"><c r="A1" t="s"><v>1</v></c></row></worksheet>', ["zero", "one"]); assert.strictEqual(m[0][0], "one"); });

// ── round-trip through the writer ────────────────────────────────────────────
const rows = [{ name: "Alice", age: 30, city: "Pune" }, { name: "Bob", age: 25, city: "Oslo" }];
T("readRows round-trips objects written by xlsx", () => { const got = R.readRows(X.toBuffer(rows)); assert.deepStrictEqual(got, rows); });
T("numbers survive the round-trip as numbers", () => { const got = R.readRows(X.toBuffer(rows)); assert.strictEqual(got[0].age, 30); assert.strictEqual(typeof got[0].age, "number"); });
T("strings survive the round-trip as strings", () => { const got = R.readRows(X.toBuffer(rows)); assert.strictEqual(got[1].city, "Oslo"); });
T("readWorkbook reports the sheet names", () => { const wb = R.readWorkbook(X.toBuffer([{ name: "People", rows }, { name: "Towns", rows: [{ t: "Pune" }] }])); assert.deepStrictEqual(wb.sheetNames, ["People", "Towns"]); });
T("readRows can target a named sheet", () => { const buf = X.toBuffer([{ name: "People", rows }, { name: "Towns", rows: [{ t: "Pune" }] }]); assert.deepStrictEqual(R.readRows(buf, "Towns"), [{ t: "Pune" }]); });
T("a special character round-trips (XML-escaped then unescaped)", () => { const got = R.readRows(X.toBuffer([{ note: "a & b < c" }])); assert.strictEqual(got[0].note, "a & b < c"); });
T("an empty sheet reads back as no rows", () => { const buf = X.toBuffer([{ name: "Empty", rows: [] }]); assert.deepStrictEqual(R.readRows(buf, "Empty"), []); });

console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
