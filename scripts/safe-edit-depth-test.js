// DEPTH battery for safeEdit — 26 adversarial scenarios. Friday must never change a
// file without a recoverable backup, must stay inside the allowed folders, must
// refuse binary/office/oversize files, and the pure applyOp must do exactly the
// edit asked (replace first vs all, literal $ in replacement, line bounds, EOL
// preserved). Gate/approval is injected; temp root. No model, no real app.
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "friday-se-"));
process.env.FRIDAY_DATA_DIR = TMP;
const SE = require("../src/work/safeEdit");
const ENV = { FRIDAY_FILE_ROOTS: TMP };
const yes = async () => true, no = async () => false;
const f = (name, body) => { const p = path.join(TMP, name); fs.writeFileSync(p, body); return p; };

let pass = 0, fail = 0;
const T = (name, fn) => { (async () => { try { await fn(); pass++; } catch (e) { fail++; console.log("FAIL ", name, "\n      ", String((e && e.message) || e).split("\n")[0]); } })(); };
const run = [];
const A = (name, fn) => run.push([name, fn]);

// ── applyOp (pure) ───────────────────────────────────────────────────────────
A("replace: first occurrence only", () => assert.strictEqual(SE.applyOp("a b a", { op: "replace", find: "a", with: "X" }), "X b a"));
A("replace all", () => assert.strictEqual(SE.applyOp("a b a", { op: "replace", find: "a", with: "X", all: true }), "X b X"));
A("replace: missing 'find' throws", () => assert.throws(() => SE.applyOp("x", { op: "replace", with: "y" }), /what should I replace/));
A("replace: not-found throws (never silently no-ops)", () => assert.throws(() => SE.applyOp("abc", { op: "replace", find: "z", with: "y" }), /couldn't find/));
A("replace: '$&' in the replacement stays literal", () => assert.strictEqual(SE.applyOp("a", { op: "replace", find: "a", with: "$&b" }), "$&b"));
A("append adds a trailing newline", () => assert.strictEqual(SE.applyOp("line1", { op: "append", text: "line2" }), "line1\nline2\n"));
A("append doesn't double the newline", () => assert.strictEqual(SE.applyOp("line1\n", { op: "append", text: "line2" }), "line1\nline2\n"));
A("append to empty file", () => assert.strictEqual(SE.applyOp("", { op: "append", text: "x" }), "x\n"));
A("prepend puts text before", () => assert.strictEqual(SE.applyOp("body", { op: "prepend", text: "head" }), "head\nbody"));
A("write replaces the whole file", () => assert.strictEqual(SE.applyOp("old", { op: "write", text: "new" }), "new"));
A("replace-line swaps one line", () => assert.strictEqual(SE.applyOp("a\nb\nc", { op: "replace-line", line: 2, text: "B" }), "a\nB\nc"));
A("replace-line out of range throws with the line count", () => assert.throws(() => SE.applyOp("a\nb", { op: "replace-line", line: 9, text: "x" }), /has 2 lines/));
A("replace-line 0 is rejected", () => assert.throws(() => SE.applyOp("a", { op: "replace-line", line: 0, text: "x" }), /has 1 lines/));
A("an unknown op throws", () => assert.throws(() => SE.applyOp("x", { op: "frobnicate" }), /unknown edit/));
A("CRLF files keep CRLF line endings", () => { const out = SE.applyOp("a\r\nb", { op: "append", text: "c" }); assert.ok(out.endsWith("c\r\n") && out.includes("b\r\nc")); });

// ── check / preview ──────────────────────────────────────────────────────────
A("a path outside the allowed roots is refused", () => { const r = SE.preview(path.join(os.tmpdir(), "..", "nope.txt"), { op: "append", text: "x" }, { env: { FRIDAY_FILE_ROOTS: path.join(TMP, "sub") } }); assert.ok(r.error && /outside the folders/.test(r.error)); });
A("preview of a missing file → error", () => { const r = SE.preview(path.join(TMP, "ghost.txt"), { op: "append", text: "x" }, { env: ENV }); assert.ok(/no such file/.test(r.error)); });
A("preview of an office file → guided error", () => { const r = SE.preview(f("deck.docx", "x"), { op: "append", text: "y" }, { env: ENV }); assert.ok(/Office file/.test(r.error)); });
A("a binary file is refused", () => { const p = path.join(TMP, "bin.txt"); fs.writeFileSync(p, Buffer.from([65, 0, 66])); const r = SE.preview(p, { op: "append", text: "y" }, { env: ENV }); assert.ok(/binary/.test(r.error)); });
A("preview shows a diff without touching the file", () => { const p = f("p.txt", "hello"); const r = SE.preview(p, { op: "append", text: "world" }, { env: ENV }); assert.ok(r.changed && r.after === "hello\nworld\n" && /world/.test(r.diff)); assert.strictEqual(fs.readFileSync(p, "utf8"), "hello"); });
A("a no-op edit is reported as unchanged", () => { const p = f("q.txt", "abc"); const r = SE.preview(p, { op: "replace", find: "abc", with: "abc" }, { env: ENV }); assert.strictEqual(r.changed, false); });

// ── edit / create (gate injected) ────────────────────────────────────────────
A("edit declined → file untouched", async () => { const p = f("d.txt", "orig"); const r = await SE.edit(p, { op: "append", text: "more" }, { approve: no, env: ENV }); assert.ok(r.declined); assert.strictEqual(fs.readFileSync(p, "utf8"), "orig"); });
A("edit approved → file changed and a backup kept", async () => { const p = f("e.txt", "orig"); const r = await SE.edit(p, { op: "append", text: "more" }, { approve: yes, keepBackup: yes, env: ENV }); assert.ok(r.ok && r.backup); assert.strictEqual(fs.readFileSync(p, "utf8"), "orig\nmore\n"); assert.ok(fs.existsSync(r.backup.backup)); });
A("edit with keepBackup:false deletes the copy after a good write", async () => { const p = f("g.txt", "orig"); const r = await SE.edit(p, { op: "append", text: "x" }, { approve: yes, keepBackup: no, env: ENV }); assert.ok(r.ok && r.backup === null); });
A("create a new file (approved); creating over an existing one errors", async () => { const p = path.join(TMP, "new.txt"); const r = await SE.create(p, "hi", { approve: yes, env: ENV }); assert.ok(r.ok && fs.readFileSync(p, "utf8") === "hi"); const r2 = await SE.create(p, "again", { approve: yes, env: ENV }); assert.ok(/already exists/.test(r2.error)); });
A("restore brings a backed-up original back", async () => { const p = f("h.txt", "v1"); const e = await SE.edit(p, { op: "write", text: "v2" }, { approve: yes, keepBackup: yes, env: ENV }); const r = await SE.restore(e.backup.id, { approve: yes }); assert.ok(r.ok && fs.readFileSync(p, "utf8") === "v1"); });

(async () => { for (const [n, fn] of run) { try { await fn(); pass++; } catch (e) { fail++; console.log("FAIL ", n, "\n      ", String((e && e.message) || e).split("\n")[0]); } } try { fs.rmSync(TMP, { recursive: true, force: true }); } catch {} console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0); })();
