// DEPTH battery for machineIndex — 20 adversarial scenarios. A persistent inverted
// index over file CONTENT with incremental re-indexing and fuzzy (prefix/typo)
// query. Hermetic: a temp tree + FRIDAY_INDEX_FILE. Tests tokenize, editDist1,
// fuzzyMatch, build (counts + incremental reuse), and ranked query. No model.
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fri-mi-"));
process.env.FRIDAY_INDEX_FILE = path.join(dir, "index.json");
const MI = require("../src/work/machineIndex");

const tree = path.join(dir, "tree"); fs.mkdirSync(tree, { recursive: true });
fs.writeFileSync(path.join(tree, "budget.txt"), "the quarterly budget report for Acme pricing");
fs.writeFileSync(path.join(tree, "notes.md"), "meeting notes about hiring and onboarding");
fs.writeFileSync(path.join(tree, "readme.txt"), "installation steps and configuration details");

let pass = 0, fail = 0;
const T = (name, fn) => { try { fn(); pass++; } catch (e) { fail++; console.log("FAIL ", name, "\n      ", String((e && e.message) || e).split("\n")[0]); } };

// ── tokenize ─────────────────────────────────────────────────────────────────
T("tokenize lowercases and drops stopwords", () => { const t = MI.tokenize("The Budget and the Report"); assert.ok(t.has("budget") && t.has("report") && !t.has("the") && !t.has("and")); });
T("tokenize drops 1-char tokens", () => assert.ok(!MI.tokenize("a bb ccc").has("a")));
T("tokenize de-duplicates", () => { const t = MI.tokenize("acme acme acme"); assert.strictEqual([...t].filter((x) => x === "acme").length, 1); });

// ── editDist1 / fuzzyMatch (internal, via query behavior + direct if exported) ─
// (editDist1/fuzzyMatch aren't exported; exercised through query fuzzy matching)

// ── build ────────────────────────────────────────────────────────────────────
T("build indexes the text files under a root", () => { const r = MI.build({ roots: [tree], reset: true }); assert.strictEqual(r.indexedFiles, 3); assert.ok(r.tokens > 0); });
T("build is incremental — unchanged files are reused", () => { MI.build({ roots: [tree], reset: true }); const r = MI.build({ roots: [tree] }); assert.strictEqual(r.indexedFiles, 0); assert.strictEqual(r.reused, 3); });
T("a changed file is re-indexed on the next build", () => { MI.build({ roots: [tree], reset: true }); const p = path.join(tree, "budget.txt"); const future = Date.now() + 5000; fs.utimesSync(p, new Date(future), new Date(future)); const r = MI.build({ roots: [tree] }); assert.ok(r.indexedFiles >= 1); });
T("build honours an ext filter", () => { const r = MI.build({ roots: [tree], exts: ["md"], reset: true }); assert.strictEqual(r.docs, 1); });
T("build with an injected reader", () => { const r = MI.build({ roots: [tree], reset: true, read: () => "injected words here" }); assert.ok(r.indexedFiles === 3); });

// ── query ────────────────────────────────────────────────────────────────────
MI.build({ roots: [tree], reset: true });
T("an exact term finds the right file", () => { const r = MI.query("budget"); assert.ok(r.hits.some((h) => /budget\.txt$/.test(h.path))); });
T("a different term finds a different file", () => { const r = MI.query("hiring"); assert.ok(r.hits.some((h) => /notes\.md$/.test(h.path))); });
T("an empty query returns a note", () => { const r = MI.query("   "); assert.ok(/nothing to search/.test(r.note)); });
T("a prefix fuzzily matches (budg → budget)", () => { const r = MI.query("budg"); assert.ok(r.hits.some((h) => /budget\.txt$/.test(h.path))); });
T("a one-typo term fuzzily matches (hirng → hiring)", () => { const r = MI.query("hirng"); assert.ok(r.hits.some((h) => /notes\.md$/.test(h.path))); });
T("a nonsense term finds nothing", () => { const r = MI.query("zzzxqpwarble"); assert.strictEqual(r.total, 0); });
T("multi-token query ranks a doc matching more tokens higher", () => { const r = MI.query("budget pricing acme"); assert.ok(/budget\.txt$/.test(r.hits[0].path)); });
T("a hit reports its matched/total token ratio", () => { const r = MI.query("budget pricing"); assert.ok(/\/2$/.test(r.hits[0].matched)); });
T("fuzzy can be disabled", () => { const r = MI.query("budg", { fuzzy: false }); assert.strictEqual(r.total, 0); });
T("query accepts an injected index object", () => { const idx = { docs: { 1: { id: 1, path: "/x/a.txt", snippet: "s" } }, index: { apple: [1] } }; const r = MI.query("apple", { idx }); assert.strictEqual(r.hits[0].path, "/x/a.txt"); });
T("a hit carries a snippet", () => { const r = MI.query("budget"); assert.ok(typeof r.hits[0].snippet === "string" && r.hits[0].snippet.length > 0); });

// ── stats ────────────────────────────────────────────────────────────────────
T("stats reports file + token counts", () => { MI.build({ roots: [tree], reset: true }); const s = MI.stats(); assert.ok(s.files === 3 && s.tokens > 0 && s.built); });

console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
