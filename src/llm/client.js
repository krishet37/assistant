// Thin Anthropic client wrapper: a lazily constructed client that reads
// ANTHROPIC_API_KEY from the environment, and an isConfigured() check callers
// use to fail honestly instead of faking output. There is exactly one way to
// reach the model in Friday, which is also what makes real usage tracking
// possible from a single place (see logUsage() below).
//
// Deliberately does NOT fall back to a template or canned response when no key
// is set. Missing configuration is a loud error, not a degraded mode.
//
// Two backends (FRIDAY_LLM):
//   ollama     — a model running on THIS PC through Ollama. Nothing leaves the
//                machine: the host must be localhost and Ollama "cloud" models
//                are refused (set FRIDAY_ALLOW_REMOTE_LLM=1 to override).
//   anthropic  — Claude through the Anthropic API (ANTHROPIC_API_KEY).
// Default: ollama, unless FRIDAY_LLM is unset and an ANTHROPIC_API_KEY exists.

const fs = require("fs");
const path = require("path");
const Anthropic = require("@anthropic-ai/sdk");

const { modelFor, costUsd, roleOf, NO_FORCED_TOOL, THINKING_ALWAYS_ON, NEW_WEB_SEARCH } = require("./models");

// The default model for calls with no role mapping (see src/llm/models.js).
const MODEL = modelFor("default");
// Overridable so tests never write into the real spend log.
const USAGE_LOG = process.env.FRIDAY_USAGE_LOG || path.join(__dirname, "..", "..", "data", "usage-log.jsonl");

let client = null;

// Test seam: inject a fake Anthropic client (hermetic tests only).
function _setClient(c) {
  client = c;
}

function backend(env = process.env) {
  const b = String(env.FRIDAY_LLM || "").toLowerCase();
  if (b === "anthropic" || b === "claude") return "anthropic";
  if (b === "ollama" || b === "local") return "ollama";
  return env.ANTHROPIC_API_KEY ? "anthropic" : "ollama";
}

function isConfigured() {
  return backend() === "ollama" ? true : Boolean(process.env.ANTHROPIC_API_KEY);
}

// One line for the UI: which model answers, and where it runs.
function describeBackend(env = process.env) {
  return backend(env) === "ollama"
    ? `local model ${ollamaModel(env)} via Ollama (${ollamaHost(env)}) — data stays on this PC`
    : `Claude (${MODEL}) via the Anthropic API`;
}

function getClient() {
  if (client) return client;
  if (!isConfigured()) {
    throw new Error(
      "ANTHROPIC_API_KEY is not set. Friday needs a real model call for chat and " +
        "meeting summaries — copy .env.example to .env and add your key. There is " +
        "no template fallback."
    );
  }
  client = new Anthropic(); // reads ANTHROPIC_API_KEY from env
  return client;
}

// Every real API response's own reported token usage, appended verbatim —
// not estimated, not derived from string length. `tag` is whatever the
// caller passes (structured()'s schemaName), so a usage report can be
// broken down by which role/stage made the call (victor propose_action,
// butler_verdict, judge_verdict, retrospective, ...) without guessing.
function logUsage(tag, usage, model = MODEL) {
  try {
    fs.mkdirSync(path.dirname(USAGE_LOG), { recursive: true });
    const cost = costUsd(model, usage);
    fs.appendFileSync(
      USAGE_LOG,
      JSON.stringify({ timestamp: new Date().toISOString(), model, tag, role: roleOf(tag), ...usage, costUsd: cost }) + "\n"
    );
  } catch {
    // Usage logging is observability, never load-bearing — a filesystem
    // hiccup here must not fail the real call that already succeeded.
  }
}

// ── Spending cap ────────────────────────────────────────────────────────────
// FRIDAY_DAILY_BUDGET_USD (default 5): before any model call, today's real
// logged spend is summed; at or over the cap, the call is refused with
// BudgetExhausted instead of spending. Unset or 0 disables the cap.
class BudgetExhausted extends Error {
  constructor(spent, cap) {
    super(`daily model budget reached: $${spent.toFixed(2)} spent of $${cap.toFixed(2)} (FRIDAY_DAILY_BUDGET_USD)`);
    this.name = "BudgetExhausted";
  }
}

function spendSince(sinceIso) {
  if (!fs.existsSync(USAGE_LOG)) return 0;
  let total = 0;
  for (const line of fs.readFileSync(USAGE_LOG, "utf8").split("\n")) {
    if (!line) continue;
    try {
      const r = JSON.parse(line);
      if (r.timestamp < sinceIso) continue;
      total += typeof r.costUsd === "number" ? r.costUsd : costUsd(r.model, r) || 0;
    } catch {}
  }
  return total;
}

function todayStartIso() {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d.toISOString();
}

function checkBudget() {
  const cap = Number(process.env.FRIDAY_DAILY_BUDGET_USD ?? 5);
  if (!cap) return;
  const spent = spendSince(todayStartIso());
  if (spent >= cap) throw new BudgetExhausted(spent, cap);
}

// One structured call: a system prompt, a user message, and a JSON Schema
// the reply must satisfy. Returns the parsed object. Throws (does not
// degrade) on any failure — every caller in this project wants a real
// answer or a clear reason there isn't one. Every real call's actual
// reported usage is logged to data/usage-log.jsonl before returning.
//
// The system prompt is sent with a cache_control breakpoint (real
// Anthropic prompt caching, not a local cache) — a real, measured finding
// from the n=40 scaled experiment (docs/SCALED-EXPERIMENT-RESULTS.md) was
// that every one of that run's 91 calls logged
// cache_creation_input_tokens: 0, because this function resent the model's
// full few-shot system prompt (several reference action files) in full,
// uncached, on every single call. Callers whose system prompt repeats
// across many calls in the same run (any of the adversarial/scaled
// harnesses) now get real cache writes/reads reflected honestly in
// data/usage-log.jsonl's own cache_read_input_tokens field going forward.
//
// Model per call comes from src/llm/models.js (role-based). On models that
// reject a forced tool call (claude-opus-5-5, claude-sonnet-5-5, ...), the
// tool is offered in "auto" mode with an explicit instruction to call it, and
// the reply is checked for that call; one retry, then a clear error. Structured
// outputs (output_config.format) can't replace this here because several
// schemas carry free-form objects (tool inputs, action params), which strict
// schemas don't allow.
async function structured({ system, prompt, schema, schemaName, maxTokens = 4096, model: modelOverride }) {
  if (backend() === "ollama") return ollamaStructured({ system, prompt, schema, schemaName, maxTokens });
  checkBudget();
  const anthropic = getClient();
  const model = modelOverride || modelFor(schemaName);
  const forcedOk = !NO_FORCED_TOOL.has(model);
  const tool = { name: schemaName, description: `Return ${schemaName} matching the required schema.`, input_schema: schema };
  const sys = forcedOk
    ? system
    : `${system}\n\nRespond ONLY by calling the tool "${schemaName}" exactly once with your complete answer. Do not answer in plain text.`;

  for (let attempt = 1; attempt <= (forcedOk ? 1 : 2); attempt++) {
    const response = await anthropic.messages.create({
      model,
      max_tokens: THINKING_ALWAYS_ON.has(model) ? Math.max(maxTokens, 16000) : maxTokens,
      system: [{ type: "text", text: sys, cache_control: { type: "ephemeral" } }],
      messages: [{ role: "user", content: prompt }],
      tools: [tool],
      tool_choice: forcedOk ? { type: "tool", name: schemaName } : { type: "auto", disable_parallel_tool_use: true },
    });
    logUsage(schemaName, response.usage, model);

    if (response.stop_reason === "refusal") {
      throw new Error(`Model declined the ${schemaName} request (refusal${response.stop_details?.category ? `: ${response.stop_details.category}` : ""}).`);
    }
    const toolUse = response.content.find((block) => block.type === "tool_use" && block.name === schemaName);
    if (toolUse) return toolUse.input;
    if (response.stop_reason === "max_tokens") {
      throw new Error(`Model ran out of output tokens before returning ${schemaName} (max_tokens) — raise maxTokens for this call.`);
    }
  }
  throw new Error(`Model did not return a structured ${schemaName} response.`);
}

// A real, model-driven web search call — deliberately NOT structured()
// above, since Anthropic's server-side web_search tool and a forced
// tool_choice can't be combined (tool_choice pins the model to exactly one
// tool, which would prevent it from ever actually deciding to search).
// Used for genuinely current/external questions native knowledge can't
// answer reliably (src/friday/router.js's needsWebSearch field), and for
// the model researching real CLI syntax before proposing an action
// (src/victor/propose.js) — both real searches against the live web via
// Anthropic's own server-side tool, never an offline guess dressed up as
// current.
async function searchAndAnswer({ system, prompt, maxTokens = 1536, maxSearches = 3, tag = "web_search" }) {
  if (backend() === "ollama") throw new Error("web search isn't available with the local model (it would send your question to the internet)");
  checkBudget();
  const anthropic = getClient();
  const model = modelFor(tag);
  const response = await anthropic.messages.create({
    model,
    max_tokens: THINKING_ALWAYS_ON.has(model) ? Math.max(maxTokens, 16000) : maxTokens,
    system: system ? [{ type: "text", text: system, cache_control: { type: "ephemeral" } }] : undefined,
    messages: [{ role: "user", content: prompt }],
    tools: [
      NEW_WEB_SEARCH.has(model)
        ? { type: "web_search_20260209", name: "web_search", max_uses: maxSearches }
        : { type: "web_search_20250305", name: "web_search", max_uses: maxSearches },
    ],
  });

  logUsage(tag, response.usage, model);

  const searched = response.content.some((b) => b.type === "server_tool_use" && b.name === "web_search");
  const text = response.content
    .filter((b) => b.type === "text")
    .map((b) => b.text)
    .join("\n")
    .trim();
  const queries = response.content
    .filter((b) => b.type === "server_tool_use")
    .map((b) => b.input?.query)
    .filter(Boolean);

  return { text, searched, queries };
}

// ── Ollama (local) ──────────────────────────────────────────────────────────
// Ollama's own /api/chat with `format` = the JSON Schema: the model is
// constrained to return JSON of that shape. (Ollama's Anthropic-compatible
// endpoint doesn't support forcing a tool call, which is how the Anthropic path
// gets structured output, so the native endpoint is used instead.)
let _fetch = (...a) => fetch(...a);
function _setFetch(f) { _fetch = f; }

function ollamaHost(env = process.env) {
  let h = String(env.OLLAMA_HOST || "http://127.0.0.1:11434").trim();
  if (!/^https?:\/\//i.test(h)) h = "http://" + h;
  h = h.replace(/\/\/0\.0\.0\.0/, "//127.0.0.1").replace(/\/+$/, "");
  if (!/:\d+$/.test(new URL(h).host) && !/:\d+$/.test(h)) h += ":11434";
  return h;
}
function ollamaModel(env = process.env) {
  if (env.FRIDAY_OLLAMA_MODEL) return env.FRIDAY_OLLAMA_MODEL;
  try { const p = require("../friday/profile").load(); if (p.ollamaModel) return p.ollamaModel; } catch {}
  return "qwen3:8b";
}

// Is Ollama running, and which models are pulled? (for the app's settings screen)
async function ollamaStatus(env = process.env) {
  try {
    assertLocal(env);
    const r = await _fetch(`${ollamaHost(env)}/api/tags`, { signal: AbortSignal.timeout(3000) });
    const j = JSON.parse(await r.text());
    return { running: true, host: ollamaHost(env), model: ollamaModel(env), models: (j.models || []).map((m) => ({ name: m.name, sizeGb: m.size ? Math.round(m.size / 1e8) / 10 : null })) };
  } catch (e) {
    return { running: false, host: ollamaHost(env), model: ollamaModel(env), models: [], error: /not this PC|cloud model/.test(e.message) ? e.message : "Ollama isn't running" };
  }
}
function assertLocal(env = process.env) {
  if (env.FRIDAY_ALLOW_REMOTE_LLM === "1") return;
  const host = new URL(ollamaHost(env)).hostname;
  if (!["127.0.0.1", "localhost", "::1", "[::1]"].includes(host))
    throw new Error(`OLLAMA_HOST points at ${host}, which is not this PC. Friday keeps data local; set FRIDAY_ALLOW_REMOTE_LLM=1 if you really mean it.`);
  if (/(^|[-:])cloud$/i.test(ollamaModel(env)))
    throw new Error(`${ollamaModel(env)} is an Ollama cloud model (it runs on Ollama's servers). Pick a local model, or set FRIDAY_ALLOW_REMOTE_LLM=1.`);
}

function parseJsonLoose(text) {
  const t = String(text || "").replace(/<think>[\s\S]*?<\/think>/g, "").trim().replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, "");
  try { return JSON.parse(t); } catch {}
  const a = t.indexOf("{"), b = t.lastIndexOf("}");
  if (a >= 0 && b > a) { try { return JSON.parse(t.slice(a, b + 1)); } catch {} }
  return null;
}

async function ollamaStructured({ system, prompt, schema, schemaName, maxTokens }) {
  const env = process.env;
  assertLocal(env);
  const host = ollamaHost(env), model = ollamaModel(env);
  const sys = `${system}\n\nReply with ONE JSON object that matches this JSON Schema exactly (no prose, no markdown):\n${JSON.stringify(schema)}`;
  const messages = [{ role: "system", content: sys }, { role: "user", content: prompt }];
  for (let attempt = 1; attempt <= 2; attempt++) {
    let res;
    try {
      res = await _fetch(`${host}/api/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model, messages, stream: false, format: schema,
          think: env.FRIDAY_OLLAMA_THINK === "1",
          keep_alive: env.FRIDAY_OLLAMA_KEEP_ALIVE || "15m",
          options: { temperature: 0.2, num_ctx: Number(env.FRIDAY_OLLAMA_CTX) || 16384, num_predict: Math.max(maxTokens || 0, 2048) },
        }),
        signal: AbortSignal.timeout(Number(env.FRIDAY_OLLAMA_TIMEOUT_MS) || 600000),
      });
    } catch (e) {
      const why = String((e && (e.cause && e.cause.code)) || (e && e.message) || e);
      if (/ECONNREFUSED|fetch failed|ENOTFOUND/i.test(why))
        throw new Error(`can't reach Ollama at ${host}. Install it from ollama.com, start it, then run:  ollama pull ${model}`);
      if (/abort|timeout/i.test(why)) throw new Error(`the local model took too long (${schemaName}). Try a smaller model or raise FRIDAY_OLLAMA_TIMEOUT_MS.`);
      throw e;
    }
    const body = await res.text();
    if (!res.ok) {
      if (res.status === 404) throw new Error(`Ollama doesn't have the model "${model}". Run:  ollama pull ${model}`);
      throw new Error(`Ollama error ${res.status}: ${body.slice(0, 200)}`);
    }
    let j = {};
    try { j = JSON.parse(body); } catch {}
    logUsage(schemaName, { input_tokens: j.prompt_eval_count || 0, output_tokens: j.eval_count || 0 }, `ollama:${model}`);
    const out = parseJsonLoose(j.message && j.message.content);
    const missing = out ? (schema.required || []).filter((k) => !(k in out)) : ["(not JSON)"];
    if (out && !missing.length) return out;
    if (attempt === 2) {
      if (out) return out; // let the caller's normalize() fill the gaps
      throw new Error(`the local model didn't return valid ${schemaName} JSON — try again, or use a larger model (FRIDAY_OLLAMA_MODEL).`);
    }
    messages.push({ role: "assistant", content: String((j.message && j.message.content) || "").slice(0, 4000) },
      { role: "user", content: `That was not a complete JSON object for the schema (missing: ${missing.join(", ")}). Reply again with ONLY the JSON object.` });
  }
}

module.exports = { backend, describeBackend, ollamaHost, ollamaModel, ollamaStatus, parseJsonLoose, _setFetch, getClient, isConfigured, structured, searchAndAnswer, MODEL, USAGE_LOG, BudgetExhausted, spendSince, todayStartIso, checkBudget, _setClient };
