// DEPTH battery for tabular — 30 adversarial scenarios. Deterministic data crunching
// over rows-as-objects: real CSV/TSV parse, numeric-aware num(), toCsv round-trip,
// select/filter/sort/dedupe/groupCount/aggregate/pivot/join. Adversarial: quoted
// fields, "$1,200"/"45%" as numbers, stable sort, missing pivot cells, left-vs-inner
// join + unmatched + duplicate keys. No model, no I/O, never mutates input.
const assert = require("assert");
const D = require("../src/work/tabular");

let pass = 0, fail = 0;
const T = (name, fn) => { try { fn(); pass++; } catch (e) { fail++; console.log("FAIL ", name, "\n      ", String((e && e.message) || e).split("\n")[0]); } };

// ── parse ────────────────────────────────────────────────────────────────────
T("parses headers + rows", () => { const { headers, rows } = D.parse("a,b\n1,2"); assert.deepStrictEqual(headers, ["a", "b"]); assert.deepStrictEqual(rows[0], { a: "1", b: "2" }); });
T("auto-detects tab delimiter", () => assert.deepStrictEqual(D.parse("a\tb\n1\t2").headers, ["a", "b"]));
T("parses a quoted embedded comma", () => assert.strictEqual(D.parse('a,b\n"x,y",z').rows[0].a, "x,y"));
T("unescapes doubled quotes", () => assert.strictEqual(D.parse('a\n"he said ""hi"""').rows[0].a, 'he said "hi"'));
T("skips a blank trailing line", () => assert.strictEqual(D.parse("a\n1\n").rows.length, 1));
T("names a blank header col1", () => assert.strictEqual(D.parse(",b\n1,2").headers[0], "col1"));
T("empty text → empty headers+rows", () => assert.deepStrictEqual(D.parse("   "), { headers: [], rows: [] }));

// ── num / columnIsNumeric ────────────────────────────────────────────────────
T("num reads a currency string", () => assert.strictEqual(D.num("$1,200.50"), 1200.5));
T("num reads a percent string", () => assert.strictEqual(D.num("45%"), 45));
T("num passes a number through", () => assert.strictEqual(D.num(3), 3));
T("num of non-numeric is NaN", () => assert.ok(Number.isNaN(D.num("abc"))));
T("columnIsNumeric true for all-numeric (ignoring blanks)", () => assert.ok(D.columnIsNumeric([{ x: "1" }, { x: "" }, { x: "2" }], "x")));
T("columnIsNumeric false when a value isn't numeric", () => assert.ok(!D.columnIsNumeric([{ x: "1" }, { x: "a" }], "x")));

// ── toCsv / toJson ───────────────────────────────────────────────────────────
T("toCsv quotes fields needing it", () => assert.ok(/"x,y"/.test(D.toCsv([{ a: "x,y", b: "z" }]))));
T("toCsv round-trips through parse", () => { const rows = [{ a: "1", b: "two" }]; assert.deepStrictEqual(D.parse(D.toCsv(rows)).rows, rows); });
T("toCsv honours explicit headers/order", () => assert.strictEqual(D.toCsv([{ a: 1, b: 2 }], ["b", "a"]).split("\n")[0], "b,a"));

// ── select / filter ──────────────────────────────────────────────────────────
T("select keeps only named columns in order", () => assert.deepStrictEqual(D.select([{ a: 1, b: 2, c: 3 }], ["c", "a"]), [{ c: 3, a: 1 }]));
T("filter eq", () => assert.strictEqual(D.filter([{ s: "x" }, { s: "y" }], { col: "s", op: "eq", value: "x" }).length, 1));
T("filter gt is numeric-aware", () => assert.strictEqual(D.filter([{ n: "100" }, { n: "9" }], { col: "n", op: "gt", value: "50" }).length, 1));
T("filter contains is case-insensitive", () => assert.strictEqual(D.filter([{ s: "Apple" }], { col: "s", op: "contains", value: "ppl" }).length, 1));
T("filter nonempty", () => assert.strictEqual(D.filter([{ s: "" }, { s: "x" }], { col: "s", op: "nonempty" }).length, 1));
T("an unknown filter op throws", () => assert.throws(() => D.filter([], { col: "x", op: "wat" }), /unknown filter op/));

// ── sort / dedupe / groupCount ───────────────────────────────────────────────
T("sort is numeric-aware descending", () => assert.deepStrictEqual(D.sort([{ n: "2" }, { n: "10" }, { n: "1" }], "n", "desc").map((r) => r.n), ["10", "2", "1"]));
T("sort is stable on ties", () => { const r = D.sort([{ k: "a", i: 1 }, { k: "a", i: 2 }], "k"); assert.deepStrictEqual(r.map((x) => x.i), [1, 2]); });
T("dedupe by a key column keeps first", () => { const r = D.dedupe([{ id: "1", v: "a" }, { id: "1", v: "b" }], "id"); assert.deepStrictEqual(r, [{ id: "1", v: "a" }]); });
T("groupCount is busiest-first", () => assert.deepStrictEqual(D.groupCount([{ c: "x" }, { c: "y" }, { c: "x" }], "c"), [{ value: "x", count: 2 }, { value: "y", count: 1 }]));

// ── aggregate / pivot / join ─────────────────────────────────────────────────
T("aggregate sum over a column", () => assert.strictEqual(D.aggregate([{ a: "1" }, { a: "2" }], { fn: "sum", col: "a" }), 3));
T("aggregate grouped, sorted by value", () => { const r = D.aggregate([{ g: "x", a: "1" }, { g: "y", a: "5" }, { g: "x", a: "2" }], { fn: "sum", col: "a", groupBy: "g" }); assert.deepStrictEqual(r, [{ group: "y", value: 5 }, { group: "x", value: 3 }]); });
T("pivot fills a missing sum cell with 0 and totals the row", () => { const p = D.pivot([{ r: "A", c: "Jan", v: "10" }, { r: "A", c: "Feb", v: "5" }, { r: "B", c: "Jan", v: "3" }], { rowKey: "r", colKey: "c", valueCol: "v", fn: "sum" }); const A = p.rows.find((x) => x.r === "A"); assert.strictEqual(A.Jan, 10); assert.strictEqual(A.Total, 15); const B = p.rows.find((x) => x.r === "B"); assert.strictEqual(B.Feb, 0); });
T("left join keeps unmatched left rows and flags duplicate right keys", () => { const j = D.join([{ id: "1" }, { id: "2" }], [{ id: "1", name: "x" }, { id: "1", name: "y" }], { leftKey: "id", type: "left" }); assert.ok(j.unmatched.includes("2")); assert.ok(j.duplicateKeys.includes("1")); assert.strictEqual(j.rows.find((r) => r.id === "1").name, "x"); });
T("inner join drops unmatched left rows", () => { const j = D.join([{ id: "1" }, { id: "2" }], [{ id: "1", v: "a" }], { leftKey: "id", type: "inner" }); assert.strictEqual(j.rows.length, 1); });

// ── prototype-token op rejected (gap found + closed this pass) ───────────────
// OPS["constructor"] used to resolve via Object.prototype, so filter silently kept
// EVERY row instead of erroring.
T("filter op 'constructor' errors, does not keep all rows", () => { let threw = false; try { D.filter([{ n: 1 }, { n: 2 }], { col: "n", op: "constructor", value: 1 }); } catch { threw = true; } assert.ok(threw); });
T("filter op 'toString' errors too", () => { let threw = false; try { D.filter([{ n: 1 }], { col: "n", op: "toString", value: 1 }); } catch { threw = true; } assert.ok(threw); });
T("a real op still filters correctly after the guard", () => assert.deepStrictEqual(D.filter([{ n: 1 }, { n: 2 }, { n: 3 }], { col: "n", op: "eq", value: 2 }), [{ n: 2 }]));

console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
