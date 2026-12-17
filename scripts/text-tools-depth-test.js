// DEPTH battery for textTools — 26 adversarial scenarios. Deterministic string/line
// chores: case transforms (incl camel/pascal/snake/kebab from mixed input), slugify,
// and line ops (sort numeric/ci, unique, duplicates, number, trim, filter by
// contains/regex/invert, cut columns, count) + hard-wrap. No model.
const assert = require("assert");
const TT = require("../src/work/textTools");

let pass = 0, fail = 0;
const T = (name, fn) => { try { fn(); pass++; } catch (e) { fail++; console.log("FAIL ", name, "\n      ", String((e && e.message) || e).split("\n")[0]); } };

// ── case transforms ──────────────────────────────────────────────────────────
T("upper / lower", () => { assert.strictEqual(TT.changeCase("aB", "upper"), "AB"); assert.strictEqual(TT.changeCase("aB", "lower"), "ab"); });
T("title case", () => assert.strictEqual(TT.changeCase("hello world", "title"), "Hello World"));
T("sentence case capitalizes after . ! ?", () => assert.strictEqual(TT.changeCase("hi there. how are you? good! yes", "sentence"), "Hi there. How are you? Good! Yes"));
T("snake from spaced words", () => assert.strictEqual(TT.changeCase("Hello World Foo", "snake"), "hello_world_foo"));
T("constant case", () => assert.strictEqual(TT.changeCase("hello world", "constant"), "HELLO_WORLD"));
T("kebab case", () => assert.strictEqual(TT.changeCase("Hello World", "kebab"), "hello-world"));
T("camel splits an existing camelHump", () => assert.strictEqual(TT.changeCase("fooBar baz", "camel"), "fooBarBaz"));
T("pascal case", () => assert.strictEqual(TT.changeCase("foo bar", "pascal"), "FooBar"));
T("an unknown case returns a helpful error", () => { const r = TT.changeCase("x", "spongebob"); assert.ok(r && /unknown case/.test(r.error)); });

// ── slugify ──────────────────────────────────────────────────────────────────
T("slugify strips punctuation and spaces", () => assert.strictEqual(TT.slugify("Hello, World! (v2)"), "hello-world-v2"));
T("slugify strips accents", () => assert.strictEqual(TT.slugify("Café déjà vu"), "cafe-deja-vu"));
T("slugify trims leading/trailing separators", () => assert.strictEqual(TT.slugify("  --Hi--  "), "hi"));
T("slugify honours a custom separator", () => assert.strictEqual(TT.slugify("a b c", { sep: "_" }), "a_b_c"));

// ── line ops ─────────────────────────────────────────────────────────────────
T("numeric sort beats lexical", () => assert.strictEqual(TT.lines.sort("10\n2\n1", { numeric: true }), "1\n2\n10"));
T("descending sort", () => assert.strictEqual(TT.lines.sort("a\nc\nb", { desc: true }), "c\nb\na"));
T("unique preserves first occurrence", () => assert.strictEqual(TT.lines.unique("a\nb\na\nc"), "a\nb\nc"));
T("unique case-insensitive", () => assert.strictEqual(TT.lines.unique("A\na\nB", { ci: true }), "A\nB"));
T("duplicates lists repeated lines", () => assert.deepStrictEqual(TT.lines.duplicates("a\nb\na\nc\nc"), ["a", "c"]));
T("number prefixes lines from a start", () => assert.strictEqual(TT.lines.number("x\ny", { start: 5 }), "5. x\n6. y"));
T("trim drops blank lines and whitespace", () => assert.strictEqual(TT.lines.trim("  a  \n\n  b"), "a\nb"));
T("filter by contains", () => assert.strictEqual(TT.lines.filter("apple\nbanana\napricot", { contains: "ap" }), "apple\napricot"));
T("filter by regex with invert", () => assert.strictEqual(TT.lines.filter("a1\nb\nc2", { regex: "\\d", invert: true }), "b"));
T("filter with neither contains nor regex errors", () => assert.ok(/contains.*regex/.test(TT.lines.filter("x", {}).error)));
T("cut picks delimited columns", () => assert.strictEqual(TT.lines.cut("a,b,c\nd,e,f", { delimiter: ",", fields: [1, 3] }), "a,c\nd,f"));
T("count reports lines/words/chars", () => { const c = TT.lines.count("one two\n\nthree"); assert.deepStrictEqual([c.lines, c.nonEmpty, c.blank, c.words], [3, 2, 1, 3]); });

// ── wrap ─────────────────────────────────────────────────────────────────────
T("wrap breaks at word boundaries under the width", () => { const r = TT.wrap("aaaa bbbb cccc", 9); assert.ok(r.split("\n").every((l) => l.length <= 9) && /aaaa bbbb/.test(r)); });

console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
