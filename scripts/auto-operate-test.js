#!/usr/bin/env node
// Hermetic tests for "just do it" autonomy. Fake planner (llm), fake operate/
// verify/narrate — no model, no apps, no overlay.
require("dotenv").config({ quiet: true });
const assert = require("assert");

let pass = 0, fail = 0;
const t = async (name, fn) => { try { await fn(); pass++; console.log(`PASS  ${name}`); } catch (e) { fail++; console.log(`FAIL  ${name}\n      ${e.message}`); } };

const auto = require("../src/desktop/autoOperate");

const PLAN = { steps: [
  { app: "Excel", goal: "read the totals", expect: ["Total"] },
  { app: "Notepad", goal: "write a summary", expect: ["Summary"] },
] };
const FAKE_LLM = { async structured() { return PLAN; } };

(async () => {
  await t("plan: returns ordered app steps from the model", async () => {
    const p = await auto.plan("summarize the sheet into a note", { llm: FAKE_LLM });
    assert.ok(p.steps.length === 2 && p.steps[0].app === "Excel");
  });
  await t("plan: empty goal throws", async () => {
    await assert.rejects(() => auto.plan("  ", { llm: FAKE_LLM }));
  });

  await t("run dryRun: returns the plan, touches nothing", async () => {
    let operated = false;
    const r = await auto.run("x", { llm: FAKE_LLM, dryRun: true, operate: async () => (operated = true, {}) });
    assert.ok(r.dryRun && r.plan.length === 2 && !operated && /Nothing done yet/.test(r.note));
  });

  await t("run: operates each app in order, verifies, narrates", async () => {
    const narrated = [], steps = [];
    const r = await auto.run("x", {
      llm: FAKE_LLM,
      operate: async (goal, o) => (steps.push(o.window), { ok: true, note: "did it" }),
      verify: async (win, expect) => ({ ok: true, missing: [] }),
      narrate: (s) => narrated.push(s.state),
      onEvent: () => {},
    });
    assert.ok(r.ok && r.steps === 2);
    assert.deepStrictEqual(steps, ["Excel", "Notepad"]);
    assert.ok(r.done.every((d) => d.verified === true));
    assert.ok(narrated.includes("acting") && narrated.includes("done"));
  });

  await t("run: stops at the first failing step (doesn't plow on)", async () => {
    let calls = 0;
    const r = await auto.run("x", {
      llm: FAKE_LLM,
      operate: async () => (++calls === 1 ? { ok: false, error: "couldn't open Excel" } : { ok: true }),
      narrate: () => {},
    });
    assert.ok(!r.ok && r.failedAt === "Excel" && r.atStep === 1 && calls === 1 && /couldn't open/.test(r.note));
  });

  await t("run: a step that runs but fails verification is flagged unverified", async () => {
    const r = await auto.run("x", {
      llm: FAKE_LLM,
      operate: async () => ({ ok: true }),
      verify: async () => ({ ok: false, missing: ["Total"] }),
      narrate: () => {},
    });
    assert.ok(!r.ok && r.unverified && r.failedAt === "Excel");
  });

  await t("run: no verify fn -> steps run, verified stays null (not a failure)", async () => {
    const r = await auto.run("x", { llm: FAKE_LLM, operate: async () => ({ ok: true }), narrate: () => {} });
    assert.ok(r.ok && r.done.every((d) => d.verified === null));
  });

  console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
