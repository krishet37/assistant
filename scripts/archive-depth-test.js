// DEPTH battery for archive — 16 adversarial scenarios. Zip a folder, list a .zip,
// and extract it (gated, with a zip-slip guard). Hermetic temp tree with
// FRIDAY_FILE_ROOTS; extraction uses injected approve()+apply() so no real files are
// written. Built on the project's own zip writer/reader. No model.
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const A = require("../src/work/archive");
const xlsx = require("../src/work/xlsx");

const root = fs.mkdtempSync(path.join(os.tmpdir(), "fri-arc-"));
process.env.FRIDAY_FILE_ROOTS = root;
const w = (rel, body) => { const p = path.join(root, rel); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, body); return p; };

let pass = 0, fail = 0;
const seq = [];
const Test = (name, fn) => seq.push([name, fn]);

const src = path.join(root, "src"); fs.mkdirSync(src, { recursive: true });
w("src/a.txt", "alpha"); w("src/b.md", "# beta"); w("src/sub/c.txt", "gamma");
const zipPath = path.join(root, "out.zip");

// ── create ───────────────────────────────────────────────────────────────────
Test("create zips a folder into one file", () => { const r = A.create(src, zipPath); assert.ok(r.ok && r.files === 3 && fs.existsSync(zipPath)); });
Test("create preserves relative paths with forward slashes", () => { const l = A.list(zipPath); assert.ok(l.entries.some((e) => e.name === "sub/c.txt")); });
Test("create honours an ext filter", () => { const z2 = path.join(root, "md.zip"); const r = A.create(src, z2, { exts: ["md"] }); assert.strictEqual(r.files, 1); });
Test("create refuses a folder outside the roots", () => assert.ok(/outside the folders/.test(A.create("C:/Windows", zipPath).error)));
Test("create needs an output path", () => assert.ok(/output .zip path is required/.test(A.create(src, "").error)));
Test("create reports an empty folder", () => { const empty = path.join(root, "empty"); fs.mkdirSync(empty, { recursive: true }); assert.ok(/no files to archive/.test(A.create(empty, path.join(root, "e.zip")).error)); });

// ── list ─────────────────────────────────────────────────────────────────────
Test("list reports entries, count and total bytes", () => { const l = A.list(zipPath); assert.strictEqual(l.count, 3); assert.ok(l.totalBytes > 0); });
Test("list reports each entry's byte size", () => { const l = A.list(zipPath); const a = l.entries.find((e) => e.name === "a.txt"); assert.strictEqual(a.bytes, "alpha".length); });
Test("list errors on a non-archive file", () => { const bad = path.join(root, "bad.zip"); fs.writeFileSync(bad, "not a zip"); assert.ok(/couldn't read the archive/.test(A.list(bad).error)); });
Test("list refuses a file outside the roots", () => assert.ok(/outside the allowed roots/.test(A.list("C:/Windows/x.zip").error)));

// ── extract (gated) ──────────────────────────────────────────────────────────
Test("extract does nothing when the gate is declined", async () => { const writes = []; const r = await A.extract(zipPath, path.join(root, "ex"), { approve: async () => false, apply: (p, d) => writes.push(p) }); assert.strictEqual(r.declined, true); assert.strictEqual(writes.length, 0); });
Test("extract writes every entry when approved (injected writer)", async () => { const writes = []; const r = await A.extract(zipPath, path.join(root, "ex"), { approve: async () => true, apply: (p, d) => writes.push(p) }); assert.ok(r.ok && r.extracted === 3 && writes.length === 3); });
Test("extract lands files under the output dir", async () => { const out = path.join(root, "ex2"); const writes = []; await A.extract(zipPath, out, { approve: async () => true, apply: (p) => writes.push(p) }); assert.ok(writes.every((p) => path.resolve(p).startsWith(path.resolve(out)))); });
Test("extract neutralizes a zip-slip path (stays under out)", async () => { const evil = path.join(root, "evil.zip"); fs.writeFileSync(evil, xlsx.zip([{ name: "../../escape.txt", data: Buffer.from("x") }])); const out = path.join(root, "ex3"); const writes = []; const r = await A.extract(evil, out, { approve: async () => true, apply: (p) => writes.push(p) }); assert.ok(writes.every((p) => path.resolve(p).startsWith(path.resolve(out)))); });
Test("extract refuses an archive outside the roots", async () => { const r = await A.extract("C:/Windows/x.zip", path.join(root, "ex4"), { approve: async () => true }); assert.ok(/outside the allowed roots/.test(r.error)); });
Test("extract errors on a non-archive file", async () => { const bad = path.join(root, "bad2.zip"); fs.writeFileSync(bad, "nope"); const r = await A.extract(bad, path.join(root, "ex5"), { approve: async () => true }); assert.ok(/couldn't read the archive/.test(r.error)); });

(async () => { for (const [n, fn] of seq) { try { await fn(); pass++; } catch (e) { fail++; console.log("FAIL ", n, "\n      ", String((e && e.message) || e).split("\n")[0]); } } console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0); })();
