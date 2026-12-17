// DEPTH battery for fileTools — 26 adversarial scenarios. Content search, duplicate
// finding (by hash), big/old-file surfacing, and bulk rename (preview + gated apply).
// Hermetic: a real temp tree, FRIDAY_FILE_ROOTS pointed at it; the gated writes take
// an injected approve()+apply() so nothing real is renamed/deleted. No model.
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");

const root = fs.mkdtempSync(path.join(os.tmpdir(), "fri-ft-"));
process.env.FRIDAY_FILE_ROOTS = root;
const FT = require("../src/work/fileTools");

const w = (rel, body) => { const p = path.join(root, rel); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, body); return p; };
let pass = 0, fail = 0;
const seq = [];
const A = (name, fn) => seq.push([name, fn]);

// build a tree
w("a.txt", "hello world\nthe cat sat\nTODO: fix me");
w("sub/b.md", "# notes\nTODO later\ncat and dog");
w("node_modules/skip.txt", "TODO should be skipped");
w("dup1.txt", "IDENTICAL CONTENT");
w("sub/dup2.txt", "IDENTICAL CONTENT");
w("unique.txt", "one of a kind");

// ── searchContent ────────────────────────────────────────────────────────────
A("finds a term with file + line number", () => { const r = FT.searchContent(root, "TODO"); assert.ok(r.hits.some((h) => /a\.txt$/.test(h.file) && h.line === 3)); });
A("search skips node_modules", () => { const r = FT.searchContent(root, "TODO"); assert.ok(!r.hits.some((h) => /node_modules/.test(h.file))); });
A("case-insensitive by default", () => { const r = FT.searchContent(root, "todo"); assert.ok(r.hits.length >= 2); });
A("case-sensitive when asked", () => { const r = FT.searchContent(root, "todo", { ignoreCase: false }); assert.strictEqual(r.hits.length, 0); });
A("regex mode works", () => { const r = FT.searchContent(root, "cat (sat|and)", { regex: true }); assert.ok(r.hits.length >= 2); });
A("a literal query escapes regex metachars", () => { w("meta.txt", "a.b and axb"); const r = FT.searchContent(root, "a.b"); assert.ok(r.hits.some((h) => /meta\.txt$/.test(h.file)) && !r.hits.some((h) => /axb/.test(h.text) && !/a\.b/.test(h.text))); });
A("ext filter narrows the scan", () => { const r = FT.searchContent(root, "TODO", { exts: ["md"] }); assert.ok(r.hits.every((h) => /\.md$/.test(h.file))); });
A("a bad regex is reported", () => assert.ok(/bad pattern/.test(FT.searchContent(root, "(", { regex: true }).error)));
A("missing args error", () => assert.ok(/folder and a search term/.test(FT.searchContent(root, "").error)));
A("a folder outside the roots is refused", () => assert.ok(/outside the allowed roots/.test(FT.searchContent("C:/Windows", "x").error)));

// ── findDuplicates ───────────────────────────────────────────────────────────
A("finds byte-identical duplicates", () => { const r = FT.findDuplicates(root); assert.ok(r.groups.some((g) => g.copies === 2)); });
A("a unique file is not a duplicate", () => { const r = FT.findDuplicates(root); assert.ok(!r.groups.some((g) => g.files.some((f) => /unique\.txt$/.test(f)))); });
A("reports wasted space", () => { const r = FT.findDuplicates(root); assert.ok(r.wastedBytes === "IDENTICAL CONTENT".length); });

// ── findLarge / findOld ──────────────────────────────────────────────────────
A("findLarge surfaces files over the threshold", () => { w("big.bin", Buffer.alloc(2 * 1048576)); const r = FT.findLarge(root, { minMB: 1 }); assert.ok(r.files.some((f) => /big\.bin$/.test(f.file))); });
A("findLarge ignores small files", () => { const r = FT.findLarge(root, { minMB: 50 }); assert.strictEqual(r.files.length, 0); });
A("findOld surfaces files older than the cutoff", () => { const p = w("old.txt", "x"); const past = Date.now() - 400 * 86400000; fs.utimesSync(p, new Date(past), new Date(past)); const r = FT.findOld(root, { days: 180 }); assert.ok(r.files.some((f) => /old\.txt$/.test(f.file))); });
A("findOld ignores fresh files", () => { const r = FT.findOld(root, { days: 180 }); assert.ok(!r.files.some((f) => /a\.txt$/.test(f.file))); });

// ── planRename ───────────────────────────────────────────────────────────────
const rdir = path.join(root, "ren"); fs.mkdirSync(rdir, { recursive: true });
for (const n of ["IMG_2.jpg", "IMG_10.jpg", "IMG_1.jpg"]) fs.writeFileSync(path.join(rdir, n), "distinct-" + n); // distinct so they aren't duplicates
A("planRename sorts naturally (IMG_2 before IMG_10)", () => { const r = FT.planRename(rdir, { match: "IMG_(\\d+)", to: "photo_{n}" }); const froms = r.planned.map((p) => p.from); assert.ok(froms.indexOf("IMG_2.jpg") < froms.indexOf("IMG_10.jpg")); });
A("planRename keeps the extension and uses capture refs", () => { const r = FT.planRename(rdir, { match: "IMG_(\\d+)", to: "pic$1" }); assert.ok(r.planned.some((p) => p.from === "IMG_1.jpg" && p.to === "pic1.jpg")); });
A("planRename flags a name clash as a conflict", () => { const cdir = path.join(root, "clash"); fs.mkdirSync(cdir, { recursive: true }); fs.writeFileSync(path.join(cdir, "x1.txt"), "a"); fs.writeFileSync(path.join(cdir, "x2.txt"), "b"); const r = FT.planRename(cdir, { match: "x\\d", to: "same" }); assert.strictEqual(r.conflicts, 1); });
A("planRename needs match and template", () => assert.ok(/match pattern and a target/.test(FT.planRename(rdir, {}).error)));
A("planRename rejects a bad pattern", () => assert.ok(/bad match pattern/.test(FT.planRename(rdir, { match: "(", to: "x" }).error)));

// ── bulkRename (gated) ───────────────────────────────────────────────────────
A("bulkRename does nothing when the gate is declined", async () => { const calls = []; const r = await FT.bulkRename(rdir, { match: "IMG_(\\d+)", to: "p{n}", approve: async () => false, apply: (f, t) => calls.push([f, t]) }); assert.strictEqual(r.declined, true); assert.strictEqual(calls.length, 0); });
A("bulkRename applies when approved (injected apply)", async () => { const calls = []; const r = await FT.bulkRename(rdir, { match: "IMG_(\\d+)", to: "p$1", approve: async () => true, apply: (f, t) => calls.push([f, t]) }); assert.ok(r.ok && r.renamed === calls.length && calls.length >= 1); });
A("bulkRename reports when nothing matches", async () => { const r = await FT.bulkRename(rdir, { match: "ZZZ(\\d+)", to: "x", approve: async () => true, apply: () => {} }); assert.ok(/nothing matched/.test(r.message)); });

// ── removeDuplicates (gated) ─────────────────────────────────────────────────
A("removeDuplicates keeps one and deletes the rest when approved", async () => { const deleted = []; const r = await FT.removeDuplicates(root, { approve: async () => true, apply: (f) => deleted.push(f) }); assert.ok(r.ok && r.removed === 1 && deleted.length === 1); });

(async () => { for (const [n, fn] of seq) { try { await fn(); pass++; } catch (e) { fail++; console.log("FAIL ", n, "\n      ", String((e && e.message) || e).split("\n")[0]); } } console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0); })();
