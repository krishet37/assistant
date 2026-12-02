// Thin Anthropic client wrapper: a lazily constructed client that reads
// ANTHROPIC_API_KEY from the environment, and an isConfigured() check callers
// use to fail honestly instead of faking output. There is exactly one way to
// reach the model in Friday, which is also what makes real usage tracking
// possible from a single place (see logUsage() below).
//
// Deliberately does NOT fall back to a template or canned response when no key
// is set. Missing configuration is a loud error, not a degraded mode.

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

function isConfigured() {
  return Boolean(process.env.ANTHROPIC_API_KEY);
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

module.exports = { getClient, isConfigured, structured, searchAndAnswer, MODEL, USAGE_LOG, BudgetExhausted, spendSince, todayStartIso, checkBudget, _setClient };
