// DEPTH battery for llm/client (config + backend selection) — 12 scenarios. Which
// backend answers (Anthropic vs local Ollama), whether it's configured, the one-line
// description, and the structured() call via an injected fake client. Env-injected +
// _setClient seam -> no real API, no key, no cost.
const assert = require("assert");
// Route to the anthropic path so the INJECTED fake client is used (default backend
// is local Ollama, which would try a real socket). No real key is read — _setClient
// short-circuits getClient().
process.env.FRIDAY_LLM = "anthropic";
process.env.ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY || "sk-test-not-used";
process.env.FRIDAY_DAILY_BUDGET_USD = "0"; // disable the spend cap for this hermetic test
const C = require("../src/llm/client");

let pass = 0, fail = 0;
const seq = [];
const A = (name, fn) => seq.push([name, fn]);
const T = (name, fn) => seq.push([name, fn]);

// ── backend selection (env precedence) ───────────────────────────────────────
T("FRIDAY_LLM=anthropic selects anthropic", () => assert.strictEqual(C.backend({ FRIDAY_LLM: "anthropic" }), "anthropic"));
T("FRIDAY_LLM=claude is an alias for anthropic", () => assert.strictEqual(C.backend({ FRIDAY_LLM: "claude" }), "anthropic"));
T("FRIDAY_LLM=ollama selects ollama", () => assert.strictEqual(C.backend({ FRIDAY_LLM: "ollama" }), "ollama"));
T("FRIDAY_LLM=local is an alias for ollama", () => assert.strictEqual(C.backend({ FRIDAY_LLM: "local" }), "ollama"));
T("with no FRIDAY_LLM, a present API key implies anthropic", () => assert.strictEqual(C.backend({ ANTHROPIC_API_KEY: "sk-xxx" }), "anthropic"));
T("with nothing set, it defaults to local ollama", () => assert.strictEqual(C.backend({}), "ollama"));

// ── describeBackend (one UI line) ────────────────────────────────────────────
T("describeBackend for ollama says data stays local", () => assert.ok(/stays on this PC/.test(C.describeBackend({ FRIDAY_LLM: "ollama" }))));
T("describeBackend for anthropic names Claude", () => assert.ok(/Claude/.test(C.describeBackend({ FRIDAY_LLM: "anthropic" }))));

// ── structured() via an injected fake client ─────────────────────────────────
A("structured returns the parsed tool result from a fake client", async () => {
  C._setClient({ messages: { create: async () => ({ content: [{ type: "tool_use", name: "t", input: { answer: 42 } }], usage: { input_tokens: 1, output_tokens: 1 } }) } });
  try {
    const r = await C.structured({ system: "s", prompt: "p", schema: { type: "object", required: ["answer"], properties: { answer: { type: "number" } } }, schemaName: "t", maxTokens: 50 });
    assert.strictEqual(r.answer, 42);
  } finally { C._setClient(null); }
});
A("structured surfaces a client error", async () => {
  C._setClient({ messages: { create: async () => { throw new Error("api boom"); } } });
  try { let threw = false; try { await C.structured({ system: "s", prompt: "p", schema: { type: "object", properties: {} }, schemaName: "t" }); } catch { threw = true; } assert.ok(threw); }
  finally { C._setClient(null); }
});

// ── module surface ───────────────────────────────────────────────────────────
T("isConfigured is true for the local backend", () => { const saved = process.env.FRIDAY_LLM; process.env.FRIDAY_LLM = "ollama"; try { assert.strictEqual(C.isConfigured(), true); } finally { if (saved === undefined) delete process.env.FRIDAY_LLM; else process.env.FRIDAY_LLM = saved; } });
T("structured and _setClient are exported", () => assert.ok(typeof C.structured === "function" && typeof C._setClient === "function"));

(async () => { for (const [n, fn] of seq) { try { await fn(); pass++; } catch (e) { fail++; console.log("FAIL ", n, "\n      ", String((e && e.message) || e).split("\n")[0]); } } console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0); })();
