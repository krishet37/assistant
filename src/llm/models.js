// Which model does which job, what it costs, and what the API allows on it.
//
// One table, so cost is computed from real reported usage (never guessed) and
// model-specific API rules live in exactly one place.
//
// Default: every role uses claude-opus-5-5 (the current Opus, and cheaper than
// the claude-opus-4-8 this project used before: $4/$20 vs $5/$25 per 1M tokens).
// Cheaper models for routine roles are opt-in (FRIDAY_MODEL_PRESET=economy, or
// per-role overrides) - trading quality for cost is the owner's call.
//
// Prices: Anthropic first-party API, USD per 1M tokens, as of 2026-11.
// Cache writes bill at 1.25x input (5-minute TTL); cache reads at the listed rate.

const PRICES = {
  "claude-opus-5-5": { input: 4, output: 20, cacheRead: 0.2 },
  "claude-opus-5": { input: 5, output: 25, cacheRead: 0.5 },
  "claude-opus-4-8": { input: 5, output: 25, cacheRead: 0.5 },
  "claude-sonnet-5-5": { input: 2, output: 10, cacheRead: 0.1 },
  "claude-sonnet-5": { input: 2, output: 10, cacheRead: 0.2 },
  "claude-haiku-5-5": { input: 0.1, output: 0.5, cacheRead: 0.01 },
};

// These models reject a FORCED tool call (tool_choice {type:"tool"|"any"} -> 400).
// structured() asks for the tool in "auto" mode on them and verifies it came back.
// Haiku 5.5 also always thinks, so it takes the same auto path (it works on any model).
const NO_FORCED_TOOL = new Set(["claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-5-5", "claude-fable-5-1", "claude-fable-5-2"]);

// Thinking is always on for these, so replies need headroom for thinking tokens.
// Output is billed for tokens used, not for max_tokens, so headroom is free.
const THINKING_ALWAYS_ON = new Set(["claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-5-5", "claude-opus-5", "claude-fable-5-1", "claude-fable-5-2"]);

// Models with the newer web search tool (dynamic filtering).
const NEW_WEB_SEARCH = new Set(["claude-opus-5-5", "claude-opus-5", "claude-opus-4-8", "claude-sonnet-5-5", "claude-sonnet-5", "claude-fable-5-1", "claude-fable-5-2"]);

// call name (schemaName / tag) -> role
const ROLE_OF = {
  friday_route: "router",
  friday_websearch: "router",
  attempter_step: "attempter",
  diagnose_failure: "diagnostician",
  victor_tool_spec: "builder",
  victor_tool_impl: "builder",
  victor_tool_heldout: "heldout",
  propose_action: "builder",
  propose_skill: "builder",
  propose_transport: "builder",
  propose_http_action: "builder",
  victor_research: "builder",
  butler_verdict: "judge",
  butler_tool_verdict: "judge",
  judge_verdict: "judge",
  adversary_verification: "judge",
  skill_adversary_verification: "judge",
  retrospective: "judge",
  agent_spec: "builder",
  agent_instructions: "builder",
  butler_agent_verdict: "judge",
  desktop_plan: "builder",
  rea_report: "builder",
  self_review: "judge",
};
const ROLES = ["router", "attempter", "diagnostician", "builder", "heldout", "judge"];

const DEFAULT_MODEL = "claude-opus-5-5";

// "economy": the strong model only where mistakes are expensive (writing tool
// code, judging it); Sonnet for routing, attempting, diagnosing and extra cases.
const PRESETS = {
  quality: {},
  economy: { router: "claude-sonnet-5-5", attempter: "claude-sonnet-5-5", diagnostician: "claude-sonnet-5-5", heldout: "claude-sonnet-5-5" },
};

function roleOf(callName) {
  return ROLE_OF[callName] || "builder";
}

// Precedence: per-role env (FRIDAY_MODEL_ROUTER, ...) > FRIDAY_MODEL (global,
// kept for backward compatibility) > preset > default.
function modelFor(callName, env = process.env) {
  const role = roleOf(callName);
  const perRole = env[`FRIDAY_MODEL_${role.toUpperCase()}`];
  if (perRole) return perRole;
  if (env.FRIDAY_MODEL) return env.FRIDAY_MODEL;
  const preset = PRESETS[(env.FRIDAY_MODEL_PRESET || "quality").toLowerCase()] || PRESETS.quality;
  return preset[role] || DEFAULT_MODEL;
}

// Real dollars from a response's reported usage. Unknown model -> null (never a guess).
function costUsd(model, usage = {}) {
  const p = PRICES[model];
  if (!p) return null;
  const input = (usage.input_tokens || 0) * p.input;
  const write = (usage.cache_creation_input_tokens || 0) * p.input * 1.25;
  const read = (usage.cache_read_input_tokens || 0) * p.cacheRead;
  const output = (usage.output_tokens || 0) * p.output;
  return (input + write + read + output) / 1e6;
}

module.exports = { PRICES, NO_FORCED_TOOL, THINKING_ALWAYS_ON, NEW_WEB_SEARCH, ROLE_OF, ROLES, PRESETS, DEFAULT_MODEL, roleOf, modelFor, costUsd };
