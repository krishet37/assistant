// DEPTH battery for llm/models — 20 adversarial scenarios. The one table of which
// model does which job, what the API allows, and what a call really cost. Pure +
// env-injected, so model selection precedence and cost math are tested with no API.
// A wrong cost or a wrong default here silently overbills or mis-routes, so it earns
// scrutiny. No real API call.
const assert = require("assert");
const M = require("../src/llm/models");

let pass = 0, fail = 0;
const T = (name, fn) => { try { fn(); pass++; } catch (e) { fail++; console.log("FAIL ", name, "\n      ", String((e && e.message) || e).split("\n")[0]); } };

// ── roleOf ───────────────────────────────────────────────────────────────────
T("a known call name maps to its role", () => assert.strictEqual(M.roleOf("friday_route"), "router"));
T("a judge call maps to judge", () => assert.strictEqual(M.roleOf("judge_verdict"), "judge"));
T("an unknown call name defaults to builder", () => assert.strictEqual(M.roleOf("something_new"), "builder"));

// ── modelFor: precedence ─────────────────────────────────────────────────────
T("default is the current Opus", () => assert.strictEqual(M.modelFor("friday_route", {}), "claude-opus-5-5"));
T("a preset routes routine roles to a cheaper model", () => assert.strictEqual(M.modelFor("friday_route", { FRIDAY_MODEL_PRESET: "economy" }), "claude-sonnet-5-5"));
T("economy keeps the strong model for the judge role", () => assert.strictEqual(M.modelFor("judge_verdict", { FRIDAY_MODEL_PRESET: "economy" }), "claude-opus-5-5"));
T("FRIDAY_MODEL overrides the preset globally", () => assert.strictEqual(M.modelFor("friday_route", { FRIDAY_MODEL: "claude-haiku-5-5", FRIDAY_MODEL_PRESET: "economy" }), "claude-haiku-5-5"));
T("a per-role env var wins over everything", () => assert.strictEqual(M.modelFor("friday_route", { FRIDAY_MODEL_ROUTER: "claude-sonnet-5", FRIDAY_MODEL: "claude-haiku-5-5" }), "claude-sonnet-5"));
T("an unknown preset falls back to quality/default", () => assert.strictEqual(M.modelFor("friday_route", { FRIDAY_MODEL_PRESET: "nonsense" }), "claude-opus-5-5"));

// ── costUsd: real math from reported usage ───────────────────────────────────
T("cost from input+output tokens", () => { const c = M.costUsd("claude-opus-5-5", { input_tokens: 1e6, output_tokens: 1e6 }); assert.ok(Math.abs(c - 24) < 1e-9); }); // 4 + 20
T("cache reads bill at the low cache rate", () => { const c = M.costUsd("claude-opus-5-5", { cache_read_input_tokens: 1e6 }); assert.ok(Math.abs(c - 0.2) < 1e-9); });
T("cache writes bill at 1.25x input", () => { const c = M.costUsd("claude-opus-5-5", { cache_creation_input_tokens: 1e6 }); assert.ok(Math.abs(c - 5) < 1e-9); }); // 4 * 1.25
T("an unknown model returns null (never a guess)", () => assert.strictEqual(M.costUsd("gpt-whatever", { input_tokens: 1e6 }), null));
T("empty usage is zero cost", () => assert.strictEqual(M.costUsd("claude-opus-5-5", {}), 0));
T("Haiku is far cheaper than Opus for the same tokens", () => { const h = M.costUsd("claude-haiku-5-5", { input_tokens: 1e6 }); const o = M.costUsd("claude-opus-5-5", { input_tokens: 1e6 }); assert.ok(h < o); });

// ── capability sets ──────────────────────────────────────────────────────────
T("Opus 5.5 is on the no-forced-tool path", () => assert.ok(M.NO_FORCED_TOOL.has("claude-opus-5-5")));
T("Opus 5.5 always thinks", () => assert.ok(M.THINKING_ALWAYS_ON.has("claude-opus-5-5")));
T("the new web-search tool list includes current models", () => assert.ok(M.NEW_WEB_SEARCH.has("claude-opus-5-5") && M.NEW_WEB_SEARCH.has("claude-sonnet-5-5")));
T("every price row has input/output/cacheRead", () => assert.ok(Object.values(M.PRICES).every((p) => typeof p.input === "number" && typeof p.output === "number" && typeof p.cacheRead === "number")));
T("ROLES lists the six roles", () => assert.ok(M.ROLES.length === 6 && M.ROLES.includes("router") && M.ROLES.includes("judge")));

console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
