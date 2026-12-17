// DEPTH battery for batchFiles — 16 adversarial scenarios. Folder-scale operations:
// redact a whole folder into NEW scrubbed copies (originals untouched, free), and a
// gated bulk find-and-replace (preview, then approve+apply). Hermetic temp tree with
// FRIDAY_FILE_ROOTS; the extractor + writers are injected so no real file is touched
// by the redact path and the gated replace uses injected approve()+apply(). No model.
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");

const root = fs.mkdtempSync(path.join(os.tmpdir(), "fri-bf-"));
process.env.FRIDAY_FILE_ROOTS = root;
const BF = require("../src/work/batchFiles");

const w = (rel, body) => { const p = path.join(root, rel); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, body); return p; };
let pass = 0, fail = 0;
const seq = [];
const A = (name, fn) => seq.push([name, fn]);

w("doc1.txt", "Call me at 98765 43210 or priya@co.com");
w("doc2.md", "My card is 4111 1111 1111 1111 and email sam@x.org");
w("notes.txt", "the quick brown fox; the lazy dog; the end");
w("sub/more.txt", "the cat; the hat");

// ── redactFolder ─────────────────────────────────────────────────────────────
A("redactFolder scrubs each document into a new copy (injected writer)", () => { const writes = []; const r = BF.redactFolder(root, { apply: (p, t) => writes.push({ p, t }) }); assert.ok(r.processed >= 2 && writes.length === r.processed); });
A("redacted output masks the PII", () => { const writes = []; BF.redactFolder(root, { apply: (p, t) => writes.push({ p, t }) }); const email = writes.find((x) => /doc1/.test(x.p)); assert.ok(!/priya@co\.com/.test(email.t)); });
A("redactFolder counts total findings", () => { const r = BF.redactFolder(root, { apply: () => {} }); assert.ok(r.totalFindings >= 3); });
A("redactFolder output names end in .redacted.txt", () => { const writes = []; BF.redactFolder(root, { apply: (p) => writes.push(p) }); assert.ok(writes.every((p) => /\.redacted\.txt$/.test(p))); });
A("redactFolder honours an ext filter", () => { const r = BF.redactFolder(root, { exts: ["md"], apply: () => {} }); assert.ok(r.byFile.every((f) => /\.md$/.test(f.file))); });
A("redactFolder with a custom reader (injected text)", () => { const r = BF.redactFolder(root, { read: () => "ssn 123-45-6789", apply: () => {} }); assert.ok(r.totalFindings >= r.processed); });
A("redactFolder refuses a folder outside the roots", () => assert.ok(/outside the folders/.test(BF.redactFolder("C:/Windows", {}).error)));
A("redactFolder reports an empty folder", () => { const empty = path.join(root, "empty"); fs.mkdirSync(empty, { recursive: true }); const r = BF.redactFolder(empty, { apply: () => {} }); assert.ok(/no documents/.test(r.message)); });

// ── previewReplace ───────────────────────────────────────────────────────────
A("previewReplace counts matches per file", () => { const r = BF.previewReplace(root, { find: "the" }); assert.ok(r.totalMatches >= 5 && r.totalFiles >= 2); });
A("previewReplace escapes a literal find by default", () => { w("dots.txt", "a.b a.b axb"); const r = BF.previewReplace(root, { find: "a.b" }); const f = r.files.find((x) => /dots\.txt$/.test(x.file)); assert.strictEqual(f.matches, 2); });
A("previewReplace regex mode", () => { const r = BF.previewReplace(root, { find: "the (quick|lazy)", regex: true }); assert.ok(r.totalMatches >= 2); });
A("previewReplace needs a search term", () => assert.ok(/search term is required/.test(BF.previewReplace(root, {}).error)));
A("previewReplace rejects a bad regex", () => assert.ok(/bad pattern/.test(BF.previewReplace(root, { find: "(", regex: true }).error)));

// ── replaceInFiles (gated) ───────────────────────────────────────────────────
A("replaceInFiles does nothing when the gate is declined", async () => { const writes = []; const r = await BF.replaceInFiles(root, { find: "the", replace: "THE", approve: async () => false, apply: (f, t) => writes.push(f) }); assert.strictEqual(r.declined, true); assert.strictEqual(writes.length, 0); });
A("replaceInFiles applies when approved (injected writer)", async () => { const writes = []; const r = await BF.replaceInFiles(root, { find: "the", replace: "THE", approve: async () => true, apply: (f, t) => writes.push({ f, t }) }); assert.ok(r.ok && r.filesChanged === writes.length && r.replacements >= 5); });
A("replaceInFiles reports when nothing matches", async () => { const r = await BF.replaceInFiles(root, { find: "zzzznotfound", approve: async () => true, apply: () => {} }); assert.ok(/nothing matched/.test(r.message)); });

(async () => { for (const [n, fn] of seq) { try { await fn(); pass++; } catch (e) { fail++; console.log("FAIL ", n, "\n      ", String((e && e.message) || e).split("\n")[0]); } } console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0); })();
