// DEPTH battery for semanticOrganizer — 16 adversarial scenarios. Group files into
// TOPIC folders by meaning (the model proposes; plan() is a plan only, apply() moves
// and is GATED). The model + move() are injected so it's $0/offline and nothing moves
// without approval. We assert name safety, that invented names are dropped, dedup
// across groups, the unassigned remainder, and the gate. No real model.
const assert = require("assert");
const SO = require("../src/work/semanticOrganizer");

let pass = 0, fail = 0;
const seq = [];
const A = (name, fn) => seq.push([name, fn]);
const llmOf = (groups) => ({ structured: async () => ({ groups }) });

// ── safeFolder ───────────────────────────────────────────────────────────────
A("safeFolder strips path separators and illegal chars", () => assert.strictEqual(SO.safeFolder("a/b:c*?"), "abc"));
A("safeFolder falls back to Misc when empty", () => assert.strictEqual(SO.safeFolder("///"), "Misc"));
A("safeFolder truncates very long names", () => assert.ok(SO.safeFolder("x".repeat(100)).length <= 60));

// ── plan ─────────────────────────────────────────────────────────────────────
A("plan groups files by the model's proposal", async () => { const r = await SO.plan(["acme1.pdf", "acme2.pdf", "trip.jpg"], { llm: llmOf([{ folder: "Acme", files: ["acme1.pdf", "acme2.pdf"] }, { folder: "Trip", files: ["trip.jpg"] }]) }); assert.strictEqual(r.groups.length, 2); assert.ok(r.groups[0].files.length === 2); });
A("plan drops a file name the model invented", async () => { const r = await SO.plan(["real.pdf"], { llm: llmOf([{ folder: "X", files: ["real.pdf", "ghost.pdf"] }]) }); assert.deepStrictEqual(r.groups[0].files, ["real.pdf"]); });
A("plan de-duplicates a file placed in two groups", async () => { const r = await SO.plan(["a.pdf"], { llm: llmOf([{ folder: "One", files: ["a.pdf"] }, { folder: "Two", files: ["a.pdf"] }]) }); const total = r.groups.reduce((n, g) => n + g.files.length, 0); assert.strictEqual(total, 1); });
A("plan sanitizes a folder name from the model", async () => { const r = await SO.plan(["a.pdf"], { llm: llmOf([{ folder: "../evil", files: ["a.pdf"] }]) }); assert.ok(!/\//.test(r.groups[0].folder)); });
A("plan drops an empty group", async () => { const r = await SO.plan(["a.pdf"], { llm: llmOf([{ folder: "Empty", files: ["nope.pdf"] }]) }); assert.strictEqual(r.groups.length, 0); });
A("files the model didn't place go to unassigned", async () => { const r = await SO.plan(["a.pdf", "b.pdf"], { llm: llmOf([{ folder: "A", files: ["a.pdf"] }]) }); assert.deepStrictEqual(r.unassigned, ["b.pdf"]); });
A("plan accepts {name,snippet} objects", async () => { const r = await SO.plan([{ name: "a.pdf", snippet: "acme invoice" }], { llm: llmOf([{ folder: "Acme", files: ["a.pdf"] }]) }); assert.ok(r.groups[0].files.includes("a.pdf")); });
A("an empty file list short-circuits (no model call)", async () => { let called = false; const r = await SO.plan([], { llm: { structured: async () => { called = true; return {}; } } }); assert.strictEqual(called, false); assert.deepStrictEqual(r.groups, []); });

// ── apply (gated) ────────────────────────────────────────────────────────────
const planObj = { groups: [{ folder: "Acme", files: ["a.pdf", "b.pdf"] }], unassigned: [] };
A("apply does nothing when the gate is declined", async () => { const moves = []; const r = await SO.apply(planObj, "/base", { approve: async () => false, move: (f, t) => moves.push([f, t]) }); assert.strictEqual(r.declined, true); assert.strictEqual(moves.length, 0); });
A("apply moves files into dir/<folder> when approved", async () => { const moves = []; const r = await SO.apply(planObj, "/base", { approve: async () => true, move: (f, t) => moves.push({ f, t }) }); assert.ok(r.ok && r.moved === 2 && moves.every((m) => /Acme/.test(m.t))); });
A("apply reports nothing to organize for an empty plan", async () => { const r = await SO.apply({ groups: [] }, "/base", { approve: async () => true }); assert.ok(/nothing to organize/.test(r.note)); });
A("apply captures a per-file move error", async () => { const r = await SO.apply(planObj, "/base", { approve: async () => true, move: (f) => { if (/b\.pdf/.test(f)) throw new Error("locked"); } }); assert.ok(!r.ok && r.failed.length === 1); });

(async () => { for (const [n, fn] of seq) { try { await fn(); pass++; } catch (e) { fail++; console.log("FAIL ", n, "\n      ", String((e && e.message) || e).split("\n")[0]); } } console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0); })();
