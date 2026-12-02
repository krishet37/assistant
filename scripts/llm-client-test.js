#!/usr/bin/env node
// Hermetic tests for src/llm/models.js and src/llm/client.js — a fake Anthropic
// client, a temporary usage log, no network, no spend.

const fs = require("fs");
const os = require("os");
const path = require("path");
const assert = require("assert");

const LOG = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "friday-usage-")), "usage.jsonl");
process.env.FRIDAY_USAGE_LOG = LOG;
process.env.ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY || "test-key-not-used";
delete process.env.FRIDAY_MODEL;
delete process.env.FRIDAY_MODEL_PRESET;

const models = require("../src/llm/models");
const client = require("../src/llm/client");

let pass = 0;
let fail = 0;
const t = async (name, fn) => {
  try {
    await fn();
    pass++;
    console.log(`PASS  ${name}`);
  } catch (e) {
    fail++;
    console.log(`FAIL  ${name}\n      ${e.message}`);
  }
};

const usage = { input_tokens: 1000, output_tokens: 500, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 };
function fakeAnthropic(replies) {
  const calls = [];
  return {
    calls,
    messages: {
      create: async (req) => {
        calls.push(req);
        const r = replies.shift();
        if (!r) throw new Error("fake: no reply scripted");
        return { usage, stop_reason: "end_turn", ...r };
      },
    },
  };
}
const toolReply = (name, input) => ({ stop_reason: "tool_use", content: [{ type: "thinking", thinking: "" }, { type: "tool_use", name, input }] });
const textReply = (text) => ({ content: [{ type: "text", text }] });
const SCHEMA = { type: "object", properties: { a: { type: "integer" } }, required: ["a"] };

(async () => {
  console.log("— models —");
  await t("default is claude-opus-5-5 for every role", () => {
    for (const name of ["friday_route", "attempter_step", "victor_tool_impl", "butler_tool_verdict", "anything_else"]) {
      assert.strictEqual(models.modelFor(name, {}), "claude-opus-5-5", name);
    }
  });
  await t("economy preset uses Sonnet only for routine roles", () => {
    const env = { FRIDAY_MODEL_PRESET: "economy" };
    assert.strictEqual(models.modelFor("attempter_step", env), "claude-sonnet-5-5");
    assert.strictEqual(models.modelFor("victor_tool_impl", env), "claude-opus-5-5");
    assert.strictEqual(models.modelFor("butler_tool_verdict", env), "claude-opus-5-5");
  });
  await t("per-role override beats global beats preset", () => {
    assert.strictEqual(models.modelFor("friday_route", { FRIDAY_MODEL_ROUTER: "claude-haiku-5-5", FRIDAY_MODEL: "claude-opus-4-8" }), "claude-haiku-5-5");
    assert.strictEqual(models.modelFor("friday_route", { FRIDAY_MODEL: "claude-opus-4-8", FRIDAY_MODEL_PRESET: "economy" }), "claude-opus-4-8");
  });
  await t("cost is computed from reported usage, and unknown models give null", () => {
    const c = models.costUsd("claude-opus-5-5", { input_tokens: 1e6, output_tokens: 1e6, cache_creation_input_tokens: 1e6, cache_read_input_tokens: 1e6 });
    assert(Math.abs(c - (4 + 20 + 5 + 0.2)) < 1e-9, String(c));
    assert.strictEqual(models.costUsd("some-future-model", usage), null);
  });

  console.log("— client —");
  await t("forced tool call on models that allow it (claude-opus-4-8)", async () => {
    const fake = fakeAnthropic([toolReply("x", { a: 1 })]);
    client._setClient(fake);
    const out = await client.structured({ system: "s", prompt: "p", schema: SCHEMA, schemaName: "x", model: "claude-opus-4-8" });
    assert.deepStrictEqual(out, { a: 1 });
    assert.deepStrictEqual(fake.calls[0].tool_choice, { type: "tool", name: "x" });
  });
  await t("auto mode + instruction on claude-opus-5-5 (forced is a 400 there)", async () => {
    const fake = fakeAnthropic([toolReply("x", { a: 2 })]);
    client._setClient(fake);
    const out = await client.structured({ system: "s", prompt: "p", schema: SCHEMA, schemaName: "x", model: "claude-opus-5-5" });
    assert.deepStrictEqual(out, { a: 2 });
    assert.strictEqual(fake.calls[0].tool_choice.type, "auto");
    assert(/exactly once/.test(fake.calls[0].system[0].text));
    assert(fake.calls[0].max_tokens >= 16000, "thinking models need headroom");
  });
  await t("retries once when the model answers in text instead of calling the tool", async () => {
    const fake = fakeAnthropic([textReply("here you go"), toolReply("x", { a: 3 })]);
    client._setClient(fake);
    assert.deepStrictEqual(await client.structured({ system: "s", prompt: "p", schema: SCHEMA, schemaName: "x", model: "claude-opus-5-5" }), { a: 3 });
    assert.strictEqual(fake.calls.length, 2);
  });
  await t("gives a clear error after the retry, never a guessed object", async () => {
    client._setClient(fakeAnthropic([textReply("no"), textReply("still no")]));
    await assert.rejects(() => client.structured({ system: "s", prompt: "p", schema: SCHEMA, schemaName: "x", model: "claude-opus-5-5" }), /did not return a structured x/);
  });
  await t("a refusal and a max_tokens stop are reported as such", async () => {
    client._setClient(fakeAnthropic([{ stop_reason: "refusal", stop_details: { category: "cyber" }, content: [] }]));
    await assert.rejects(() => client.structured({ system: "s", prompt: "p", schema: SCHEMA, schemaName: "x", model: "claude-opus-5-5" }), /refusal: cyber/);
    client._setClient(fakeAnthropic([{ stop_reason: "max_tokens", content: [textReply("...").content[0]] }]));
    await assert.rejects(() => client.structured({ system: "s", prompt: "p", schema: SCHEMA, schemaName: "x", model: "claude-opus-5-5" }), /max_tokens/);
  });
  await t("every call is logged with its model, role and real cost", async () => {
    const lines = fs.readFileSync(LOG, "utf8").trim().split("\n").map(JSON.parse);
    const last = lines[lines.length - 1];
    assert.strictEqual(last.model, "claude-opus-5-5");
    assert.strictEqual(last.role, "builder");
    assert(Math.abs(last.costUsd - (1000 * 4 + 500 * 20) / 1e6) < 1e-12);
  });
  await t("the daily budget cap refuses calls once reached, before spending", async () => {
    process.env.FRIDAY_DAILY_BUDGET_USD = "0.0001";
    const fake = fakeAnthropic([toolReply("x", { a: 1 })]);
    client._setClient(fake);
    await assert.rejects(() => client.structured({ system: "s", prompt: "p", schema: SCHEMA, schemaName: "x" }), client.BudgetExhausted);
    assert.strictEqual(fake.calls.length, 0, "no request may be sent once the cap is reached");
    process.env.FRIDAY_DAILY_BUDGET_USD = "0";
    await client.structured({ system: "s", prompt: "p", schema: SCHEMA, schemaName: "x" });
    assert.strictEqual(fake.calls.length, 1, "0 disables the cap");
  });
  await t("web search picks the tool version the model supports", async () => {
    process.env.FRIDAY_DAILY_BUDGET_USD = "0";
    const fake = fakeAnthropic([textReply("answer")]);
    client._setClient(fake);
    await client.searchAndAnswer({ prompt: "q", tag: "friday_websearch" });
    assert.strictEqual(fake.calls[0].tools[0].type, "web_search_20260209");
  });

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
