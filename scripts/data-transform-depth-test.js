// DEPTH battery for dataTransform — 28 adversarial scenarios. Column-level ops +
// a recipe runner: a SAFE arithmetic evaluator (no eval), compute/split/merge/
// rename/map/fill/reformatDate, and runRecipe chaining them with per-step error
// reporting. Adversarial: operator precedence, parens, unary minus, divide-by-zero,
// non-numeric cells → 0, unknown tokens rejected, unknown recipe step. No model.
const assert = require("assert");
const X = require("../src/work/dataTransform");

let pass = 0, fail = 0;
const T = (name, fn) => { try { fn(); pass++; } catch (e) { fail++; console.log("FAIL ", name, "\n      ", String((e && e.message) || e).split("\n")[0]); } };

// ── compileExpr (safe evaluator) ─────────────────────────────────────────────
T("respects multiply-over-add precedence", () => assert.strictEqual(X.compileExpr("2 + 3 * 4")({}), 14));
T("parentheses override precedence", () => assert.strictEqual(X.compileExpr("(2 + 3) * 4")({}), 20));
T("reads bare column identifiers from the row", () => assert.strictEqual(X.compileExpr("qty * price")({ qty: "3", price: "10" }), 30));
T("strips commas in numeric cells", () => assert.strictEqual(X.compileExpr("amount * 2")({ amount: "1,000" }), 2000));
T("unary minus works", () => assert.strictEqual(X.compileExpr("-x + 5")({ x: "3" }), 2));
T("divide-by-zero yields 0, not Infinity", () => assert.strictEqual(X.compileExpr("x / 0")({ x: "5" }), 0));
T("modulo works", () => assert.strictEqual(X.compileExpr("10 % 3")({}), 1));
T("a non-numeric cell counts as 0", () => assert.strictEqual(X.compileExpr("x + 1")({ x: "abc" }), 1));
T("an unexpected token is rejected", () => assert.throws(() => X.compileExpr("x ^ 2"), /unexpected/));
T("trailing garbage is rejected", () => assert.throws(() => X.compileExpr("1 2")));

// ── computeColumn ────────────────────────────────────────────────────────────
T("computeColumn adds a derived column", () => { const r = X.computeColumn([{ a: "2", b: "3" }], { name: "c", expr: "a + b" }); assert.strictEqual(r.rows[0].c, 5); });
T("computeColumn rounds when asked", () => { const r = X.computeColumn([{ a: "10" }], { name: "c", expr: "a / 3", round: 2 }); assert.strictEqual(r.rows[0].c, 3.33); });
T("computeColumn surfaces a bad expression", () => assert.ok(/bad expression/.test(X.computeColumn([{ a: 1 }], { name: "c", expr: "a ^ 2" }).error)));
T("computeColumn needs name and expr", () => assert.ok(X.computeColumn([], { name: "c" }).error));

// ── split / merge / rename ───────────────────────────────────────────────────
T("splitColumn splits into named columns", () => { const r = X.splitColumn([{ full: "Priya Sharma" }], { col: "full", sep: " ", into: ["first", "last"] }); assert.deepStrictEqual([r.rows[0].first, r.rows[0].last], ["Priya", "Sharma"]); });
T("splitColumn auto-names when into is omitted", () => { const r = X.splitColumn([{ x: "a,b" }], { col: "x" }); assert.ok("x_1" in r.rows[0] && "x_2" in r.rows[0]); });
T("mergeColumns joins and drops sources by default", () => { const r = X.mergeColumns([{ a: "x", b: "y" }], { cols: ["a", "b"], into: "c", sep: "-" }); assert.strictEqual(r.rows[0].c, "x-y"); assert.ok(!("a" in r.rows[0])); });
T("mergeColumns keeps sources with keep:true", () => { const r = X.mergeColumns([{ a: "x", b: "y" }], { cols: ["a", "b"], into: "c", keep: true }); assert.ok("a" in r.rows[0] && "c" in r.rows[0]); });
T("renameColumns renames keys", () => { const r = X.renameColumns([{ old: 1 }], { old: "neu" }); assert.deepStrictEqual(r.rows[0], { neu: 1 }); });

// ── mapValues / fillMissing ──────────────────────────────────────────────────
T("mapValues remaps case-insensitively", () => { const r = X.mapValues([{ s: "YES" }], { col: "s", mapping: { yes: "1" } }); assert.strictEqual(r.rows[0].s, "1"); });
T("mapValues uses a default for unmapped values", () => { const r = X.mapValues([{ s: "maybe" }], { col: "s", mapping: { yes: "1" }, default: "0" }); assert.strictEqual(r.rows[0].s, "0"); });
T("mapValues leaves unmapped values when no default", () => { const r = X.mapValues([{ s: "x" }], { col: "s", mapping: { y: "1" } }); assert.strictEqual(r.rows[0].s, "x"); });
T("fillMissing with a static value", () => { const r = X.fillMissing([{ a: "" }], { col: "a", value: "N/A" }); assert.strictEqual(r.rows[0].a, "N/A"); });
T("fillMissing with method 'down' carries the last value", () => { const r = X.fillMissing([{ a: "X" }, { a: "" }, { a: "" }], { col: "a", method: "down" }); assert.ok(r.rows.every((x) => x.a === "X")); });

// ── reformatDate ─────────────────────────────────────────────────────────────
T("reformatDate normalizes d/m/yy → ISO", () => { const r = X.reformatDate([{ d: "5/3/26" }], { col: "d" }); assert.strictEqual(r.rows[0].d, "2026-03-05"); });
T("reformatDate honours a target format", () => { const r = X.reformatDate([{ d: "2026-12-22" }], { col: "d", to: "dd/mm/yyyy" }); assert.strictEqual(r.rows[0].d, "22/12/2026"); });
T("reformatDate leaves an unparseable value alone", () => { const r = X.reformatDate([{ d: "soon" }], { col: "d" }); assert.strictEqual(r.rows[0].d, "soon"); });

// ── runRecipe ────────────────────────────────────────────────────────────────
T("runRecipe chains ops and reports steps", () => { const r = X.runRecipe([{ a: "2", b: "3" }, { a: "4", b: "1" }], [{ op: "compute", name: "c", expr: "a + b" }, { op: "sort", col: "c", dir: "desc" }]); assert.strictEqual(r.rows[0].c, 5); assert.strictEqual(r.steps.length, 2); });
T("runRecipe reports an unknown op with its step index", () => { const r = X.runRecipe([{ a: 1 }], [{ op: "bogus" }]); assert.ok(/step 1: unknown op "bogus"/.test(r.error)); });
T("runRecipe propagates a step error", () => { const r = X.runRecipe([{ a: 1 }], [{ op: "compute", name: "c", expr: "a ^ 2" }]); assert.ok(/step 1 \(compute\)/.test(r.error)); });

console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
