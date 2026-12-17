// DEPTH battery for diff — 22 adversarial scenarios. A deterministic line diff is
// the machine-edge safety net for "what changed between two contracts" — it must
// catch every changed clause, count exactly, number lines 1-based, treat CRLF/LF
// as equal (no phantom diffs), and render a readable +/- block with context only
// near changes. Pure LCS, no model. diffLines / diffText / lcsOps.
const assert = require("assert");
const { diffLines, diffText, lcsOps } = require("../src/work/diff");

let pass = 0, fail = 0;
const T = (name, fn) => { try { fn(); pass++; } catch (e) { fail++; console.log("FAIL ", name, "\n      ", String((e && e.message) || e).split("\n")[0]); } };

// ── diffLines ────────────────────────────────────────────────────────────────
T("identical text → no changes", () => { const d = diffLines("a\nb\nc", "a\nb\nc"); assert.strictEqual(d.changed, false); assert.strictEqual(d.added.length + d.removed.length, 0); });
T("a pure addition is one added line", () => { const d = diffLines("a\nb", "a\nb\nc"); assert.strictEqual(d.added.length, 1); assert.strictEqual(d.removed.length, 0); assert.strictEqual(d.added[0].text, "c"); });
T("a pure removal is one removed line", () => { const d = diffLines("a\nb\nc", "a\nc"); assert.strictEqual(d.removed.length, 1); assert.strictEqual(d.removed[0].text, "b"); });
T("a changed line = one add + one del", () => { const d = diffLines("the fee is 5%", "the fee is 7%"); assert.strictEqual(d.added.length, 1); assert.strictEqual(d.removed.length, 1); });
T("summary string counts add/remove/unchanged", () => assert.strictEqual(diffLines("a\nb\nc", "a\nX\nc").summary, "1 added, 1 removed, 2 unchanged"));
T("added line numbers are 1-based in the NEW file", () => { const d = diffLines("a\nb", "a\nb\nc\nd"); assert.deepStrictEqual(d.added.map((x) => x.line), [3, 4]); });
T("removed line numbers are 1-based in the OLD file", () => { const d = diffLines("a\nb\nc\nd", "a\nd"); assert.deepStrictEqual(d.removed.map((x) => x.line), [2, 3]); });
T("CRLF vs LF is NOT a difference", () => assert.strictEqual(diffLines("a\r\nb\r\nc", "a\nb\nc").changed, false));
T("a lone CR is normalized too", () => assert.strictEqual(diffLines("a\rb", "a\nb").changed, false));
T("empty vs text → every line added", () => { const d = diffLines("", "x\ny"); assert.strictEqual(d.added.length, 2); });
T("text vs empty → every line removed", () => { const d = diffLines("x\ny", ""); assert.strictEqual(d.removed.length, 2); });
T("null inputs are treated as empty, not crashed", () => assert.strictEqual(diffLines(null, null).changed, false));
T("a middle insertion keeps the surrounding lines 'same'", () => { const d = diffLines("a\nb\nc", "a\nX\nb\nc"); assert.strictEqual(d.same, 3); assert.strictEqual(d.added[0].text, "X"); });
T("a moved block shows as one remove + one add, not noise", () => { const d = diffLines("x\na\nb", "a\nb\nx"); assert.strictEqual(d.added.length, 1); assert.strictEqual(d.removed.length, 1); });
T("duplicate lines are matched, not double-counted", () => { const d = diffLines("a\na\na", "a\na"); assert.strictEqual(d.removed.length, 1); assert.strictEqual(d.added.length, 0); });

// ── diffText ─────────────────────────────────────────────────────────────────
T("diffText prefixes added with + and removed with -", () => { const t = diffText("old line", "new line"); assert.ok(t.includes("- old line") && t.includes("+ new line")); });
T("unchanged-only diff renders nothing changed", () => assert.strictEqual(diffText("a\nb\nc", "a\nb\nc"), ""));
T("context lines sit next to a change (prefixed with two spaces)", () => { const t = diffText("a\nb\nc\nd\ne", "a\nb\nX\nd\ne", { context: 1 }); assert.ok(/  b/.test(t) && /\+ X/.test(t) && /  d/.test(t)); });
T("far-away unchanged lines are omitted from the block", () => { const t = diffText("a\nb\nc\nd\ne\nf\ng", "a\nb\nc\nd\ne\nf\nZ", { context: 1 }); assert.ok(!/\ba\b/.test(t) && /\+ Z/.test(t)); });

// ── lcsOps ───────────────────────────────────────────────────────────────────
T("lcsOps emits same/add/del in document order", () => { const ops = lcsOps(["a", "b"], ["a", "c"]); assert.deepStrictEqual(ops.map((o) => o.op), ["same", "del", "add"]); });
T("lcsOps on equal arrays is all 'same'", () => assert.ok(lcsOps(["a", "b"], ["a", "b"]).every((o) => o.op === "same")));
T("lcsOps carries the original indices", () => { const ops = lcsOps(["a", "b"], ["a", "b", "c"]); const add = ops.find((o) => o.op === "add"); assert.strictEqual(add.b, 2); });

console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
