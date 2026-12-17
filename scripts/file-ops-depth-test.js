// DEPTH battery for desktop/fileOps — 18 adversarial scenarios. Gated file ops
// confined to allowed roots: withinAllowed confinement, read-only findFiles
// (pattern + bound + outside-root refusal), extension grouping, and gated
// organizeByType (approval + injected move, never overwrites). Hermetic temp tree +
// injected env/approve/apply. No model.
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const FO = require("../src/desktop/fileOps");

const root = fs.mkdtempSync(path.join(os.tmpdir(), "fri-fo-"));
const env = { FRIDAY_FILE_ROOTS: root };
fs.writeFileSync(path.join(root, "photo.jpg"), "x");
fs.writeFileSync(path.join(root, "report.pdf"), "x");
fs.writeFileSync(path.join(root, "song.mp3"), "x");
fs.writeFileSync(path.join(root, "notes.txt"), "x");
fs.mkdirSync(path.join(root, "sub"));
fs.writeFileSync(path.join(root, "sub", "deep.pdf"), "x");

let pass = 0, fail = 0;
const seq = [];
const A = (name, fn) => seq.push([name, fn]);
const T = (name, fn) => seq.push([name, fn]);

// ── withinAllowed ────────────────────────────────────────────────────────────
T("a path inside an allowed root is allowed", () => assert.ok(FO.withinAllowed(path.join(root, "x.txt"), env)));
T("a path outside allowed roots is rejected", () => assert.ok(!FO.withinAllowed(path.join(os.tmpdir(), "elsewhere.txt"), env)));
T("a traversal that escapes the root is rejected", () => assert.ok(!FO.withinAllowed(path.join(root, "..", "..", "etc"), env)));
T("the root itself is allowed", () => assert.ok(FO.withinAllowed(root, env)));

// ── groupFor ─────────────────────────────────────────────────────────────────
T("images group", () => assert.strictEqual(FO.groupFor("png"), "images"));
T("documents group", () => assert.strictEqual(FO.groupFor("docx"), "documents"));
T("audio group", () => assert.strictEqual(FO.groupFor("mp3"), "audio"));
T("an unknown extension falls into 'other'", () => assert.strictEqual(FO.groupFor("xyz"), "other"));

// ── findFiles ────────────────────────────────────────────────────────────────
T("finds everything with no pattern", () => { const r = FO.findFiles(root, null, { env }); assert.ok(r.ok && r.count >= 5); });
T("a substring pattern filters by name", () => { const r = FO.findFiles(root, "report", { env }); assert.ok(r.files.every((f) => /report/i.test(path.basename(f)))); });
T("a glob-ish *.pdf matches extension and recurses", () => { const r = FO.findFiles(root, "*.pdf", { env }); assert.ok(r.files.some((f) => /report\.pdf$/.test(f)) && r.files.some((f) => /deep\.pdf$/.test(f))); });
T("the max bound caps results", () => { const r = FO.findFiles(root, null, { env, max: 2 }); assert.ok(r.count <= 2); });
T("findFiles refuses a dir outside allowed roots", () => { const r = FO.findFiles(os.tmpdir(), null, { env }); assert.ok(!r.ok && /outside the folders/.test(r.error)); });
T("a regex-special pattern is treated literally (no crash)", () => { const r = FO.findFiles(root, "a(b", { env }); assert.ok(r.ok); });

// ── organizeByType (gated) ───────────────────────────────────────────────────
A("declined when the gate says no", async () => { const r = await FO.organizeByType(root, { env, approve: async () => false, apply: () => true }); assert.strictEqual(r.declined, true); });
A("organises into type folders on approval (injected move)", async () => { const moved = []; const r = await FO.organizeByType(root, { env, approve: async () => true, apply: (m) => { moved.push(m.group); return true; } }); assert.ok(r.ok && r.moved >= 4 && r.byGroup.images >= 1 && r.byGroup.documents >= 1); });
A("an outside-root dir is refused", async () => { const r = await FO.organizeByType(os.tmpdir(), { env, approve: async () => true }); assert.ok(!r.ok && /outside the folders/.test(r.error)); });
A("a move that reports false is counted as skipped (never overwrite)", async () => { const r = await FO.organizeByType(root, { env, approve: async () => true, apply: () => false }); assert.ok(r.ok && r.moved === 0 && r.skipped >= 1); });

(async () => { for (const [n, fn] of seq) { try { await fn(); pass++; } catch (e) { fail++; console.log("FAIL ", n, "\n      ", String((e && e.message) || e).split("\n")[0]); } } console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0); })();
