// DEPTH battery for xlsx (writer) — 22 adversarial scenarios. Builds a REAL .xlsx
// (a ZIP of OOXML) with no dependency. Tests the CRC32 (known vector), the STORE zip,
// column naming past Z, matrix normalization, auto widths, rich cells (formula /
// formatted), header styling + freeze, and that toBuffer produces a package whose
// parts unzip back. Pure bytes-in/bytes-out. No model.
const assert = require("assert");
const X = require("../src/work/xlsx");
const { unzip } = require("../src/work/zip");

let pass = 0, fail = 0;
const T = (name, fn) => { try { fn(); pass++; } catch (e) { fail++; console.log("FAIL ", name, "\n      ", String((e && e.message) || e).split("\n")[0]); } };

// ── crc32 ────────────────────────────────────────────────────────────────────
T("crc32 of '123456789' is the known 0xCBF43926", () => assert.strictEqual(X.crc32(Buffer.from("123456789")), 0xCBF43926));
T("crc32 of empty is 0", () => assert.strictEqual(X.crc32(Buffer.alloc(0)), 0));

// ── colName ──────────────────────────────────────────────────────────────────
T("colName 0→A, 25→Z", () => { assert.strictEqual(X.colName(0), "A"); assert.strictEqual(X.colName(25), "Z"); });
T("colName 26→AA, 51→AZ", () => { assert.strictEqual(X.colName(26), "AA"); assert.strictEqual(X.colName(51), "AZ"); });
T("colName 701→ZZ, 702→AAA", () => { assert.strictEqual(X.colName(701), "ZZ"); assert.strictEqual(X.colName(702), "AAA"); });

// ── toMatrix ─────────────────────────────────────────────────────────────────
T("toMatrix: objects → header + rows", () => assert.deepStrictEqual(X.toMatrix([{ a: 1, b: 2 }]), [["a", "b"], [1, 2]]));
T("toMatrix: union of keys as headers", () => assert.deepStrictEqual(X.toMatrix([{ a: 1 }, { b: 2 }])[0], ["a", "b"]));
T("toMatrix: arrays passthrough", () => assert.deepStrictEqual(X.toMatrix([[1, 2]]), [[1, 2]]));
T("toMatrix: explicit headers prepended to arrays", () => assert.deepStrictEqual(X.toMatrix([[1, 2]], ["x", "y"]), [["x", "y"], [1, 2]]));
T("toMatrix rejects a non-array", () => assert.throws(() => X.toMatrix("nope")));

// ── colWidths ────────────────────────────────────────────────────────────────
T("colWidths clamps to a minimum of 8", () => assert.strictEqual(X.colWidths([["a"]])[0], 8));
T("colWidths clamps to a maximum of 60", () => assert.strictEqual(X.colWidths([["x".repeat(100)]])[0], 60));

// ── cellDisplay ──────────────────────────────────────────────────────────────
T("cellDisplay renders a formula with '='", () => assert.strictEqual(X.cellDisplay({ f: "SUM(A1:A2)" }), "=SUM(A1:A2)"));
T("cellDisplay renders a {v} value", () => assert.strictEqual(X.cellDisplay({ v: 42 }), "42"));
T("cellDisplay of null is empty", () => assert.strictEqual(X.cellDisplay(null), ""));

// ── sheetXml ─────────────────────────────────────────────────────────────────
T("a numeric cell is written as <v>", () => assert.ok(/<v>30<\/v>/.test(X.sheetXml([["age"], [30]]))));
T("a string cell is an inlineStr", () => assert.ok(/t="inlineStr"/.test(X.sheetXml([["name"], ["Alice"]]))));
T("the header row is styled bold (s=\"1\")", () => assert.ok(/s="1"/.test(X.sheetXml([["name"], ["Alice"]]))));
T("a formula cell emits <f>", () => assert.ok(/<f>SUM\(A2:A3\)<\/f>/.test(X.sheetXml([["n"], [{ f: "SUM(A2:A3)" }]]))));
T("the header is frozen when there are data rows", () => assert.ok(/state="frozen"/.test(X.sheetXml([["h"], ["v"]]))));

// ── withTotals ───────────────────────────────────────────────────────────────
T("withTotals appends a SUM formula row over the data", () => { const r = X.withTotals([{ item: "a", amount: 10 }, { item: "b", amount: 20 }], { sum: ["amount"], fmt: { amount: "currency" } }); const total = r[r.length - 1]; assert.ok(total.amount.f === "SUM(B2:B3)" && total.item === "Total"); });

// ── toBuffer produces a valid package ────────────────────────────────────────
T("toBuffer yields a zip containing the required OOXML parts", () => { const parts = unzip(X.toBuffer([{ a: 1 }])); assert.ok(parts["[Content_Types].xml"] && parts["xl/workbook.xml"] && parts["xl/worksheets/sheet1.xml"] && parts["xl/styles.xml"]); });
T("multi-sheet specs produce multiple worksheet parts", () => { const parts = unzip(X.toBuffer([{ name: "One", rows: [{ a: 1 }] }, { name: "Two", rows: [{ b: 2 }] }])); assert.ok(parts["xl/worksheets/sheet1.xml"] && parts["xl/worksheets/sheet2.xml"]); });

console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
