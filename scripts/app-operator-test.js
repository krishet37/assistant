#!/usr/bin/env node
// Hermetic tests for desktop GUI control: the UIA perceiver/actor (src/desktop/
// uia.js) and the cost-aware operator loop (src/desktop/appOperator.js). All I/O
// (PowerShell, the model, vision) is injected — no OS, no screenshots, no budget.
// Proves: perceive by element (not pixels), UIA-first acting is gated, a vision
// "look" is gated AND capped (cost control), and it stops at login/sensitive.
require("dotenv").config({ quiet: true });
const assert = require("assert");
const uia = require("../src/desktop/uia");
const { operate } = require("../src/desktop/appOperator");

let pass = 0, fail = 0;
const t = async (name, fn) => { try { await fn(); pass++; console.log(`PASS  ${name}`); } catch (e) { fail++; console.log(`FAIL  ${name}\n      ${e.message}`); } };
function scriptLlm(seq) { let i = 0; return { structured: async () => seq[Math.min(i++, seq.length - 1)] }; }

(async () => {
  // ---- UIA perceive / act parsing ----
  await t("uia.perceive parses the element JSON and assigns refs", () => {
    const run = () => JSON.stringify({ window: "Power BI Desktop", elements: [{ type: "Button", name: "Get data" }, { type: "MenuItem", name: "File" }] });
    const r = uia.perceive({ window: "Power BI", run });
    assert.strictEqual(r.window, "Power BI Desktop");
    assert.deepStrictEqual(r.elements, [{ ref: "e1", type: "Button", name: "Get data" }, { ref: "e2", type: "MenuItem", name: "File" }]);
  });
  await t("uia.perceive surfaces a 'window not found' error", () => {
    const r = uia.perceive({ window: "Nope", run: () => '{"error":"window not found"}' });
    assert.ok(/window not found/.test(r.error));
  });
  await t("uia.act validates verb + name and reports the result", () => {
    assert.ok(/verb must be/.test(uia.act({ verb: "frob", name: "x" }).error));
    assert.ok(/name is required/.test(uia.act({ verb: "invoke" }).error));
    const ok = uia.act({ window: "W", verb: "invoke", name: "Get data", run: () => '{"ok":true}' });
    assert.strictEqual(ok.ok, true);
  });
  await t("uia act script targets the element by name (reliable, not pixels)", () => {
    const s = uia.actScript("Power BI", { verb: "invoke", name: "Get data" });
    assert.ok(/\$target='Get data'/.test(s) && /InvokePattern/.test(s), "invokes the named element");
  });

  // ---- operator loop ----
  const perceived = { window: "Power BI Desktop", elements: [{ ref: "e1", type: "Button", name: "Get data" }, { ref: "e2", type: "Edit", name: "Search" }] };

  await t("operate: perceives elements, acts on one (gated), then done", async () => {
    const acts = [];
    const r = await operate("import data", {
      perceive: async () => perceived,
      act: async (a) => (acts.push(a), { ok: true }),
      approve: async () => true,
      llm: scriptLlm([{ thought: "open import", action: "invoke", ref: "e1" }, { thought: "done", action: "done", note: "data imported" }]),
    });
    assert.ok(r.ok && /imported/.test(r.note));
    assert.strictEqual(acts.length, 1);
    assert.strictEqual(acts[0].name, "Get data"); // acted by element NAME, not a pixel
    assert.strictEqual(acts[0].verb, "invoke");
  });

  await t("operate: a declined gate stops without acting", async () => {
    let acted = false;
    const r = await operate("do it", {
      perceive: async () => perceived, act: async () => (acted = true, { ok: true }),
      approve: async () => false,
      llm: scriptLlm([{ thought: "go", action: "invoke", ref: "e1" }]),
    });
    assert.ok(r.declined && !acted);
  });

  await t("COST: a vision 'look' is gated AND capped (maxLooks) so cost can't run away", async () => {
    let looks = 0;
    const r = await operate("read the chart", {
      perceive: async () => perceived,
      act: async () => ({ ok: true }),
      look: async () => (looks++, "a bar chart of sales by month"),
      approve: async () => true,
      maxLooks: 2,
      llm: scriptLlm([{ action: "look", thought: "need eyes" }]), // keeps asking to look
    });
    assert.ok(r.blocked && /look/.test(r.note), "stops at the look cap");
    assert.strictEqual(looks, 2, "only paid for 2 vision looks, then stopped");
  });

  await t("COST: with no element needed, it acts for FREE (no look) when UIA suffices", async () => {
    let looked = false;
    const r = await operate("click get data", {
      perceive: async () => perceived, act: async () => ({ ok: true }),
      look: async () => (looked = true, "..."), approve: async () => true,
      llm: scriptLlm([{ action: "invoke", ref: "e1", thought: "" }, { action: "done", note: "ok" }]),
    });
    assert.ok(r.ok && looked === false, "no vision call was needed");
  });

  await t("SAFETY: stops and asks the user at a login/sensitive step", async () => {
    const r = await operate("sign in", {
      perceive: async () => perceived, act: async () => ({ ok: true }), approve: async () => true,
      llm: scriptLlm([{ action: "ask_user", note: "there's a password field — you sign in" }]),
    });
    assert.ok(r.needsUser && /password/.test(r.note));
  });

  await t("operate: an unknown ref is skipped, not acted on", async () => {
    let acts = 0;
    const r = await operate("x", {
      perceive: async () => perceived, act: async () => (acts++, { ok: true }), approve: async () => true,
      maxSteps: 3,
      llm: scriptLlm([{ action: "invoke", ref: "e99", thought: "" }]),
    });
    assert.strictEqual(acts, 0);
  });

  await t("DEEPENED: type/press/scroll execute via injected keyboard/mouse, verify checks an element", async () => {
    const kb = [], mo = [];
    const r = await operate("fill it", {
      perceive: async () => perceived, act: async () => ({ ok: true }),
      keyboard: { type: async (o) => (kb.push(["type", o.text]), { ok: true }), press: async (o) => (kb.push(["press", o.combo]), { ok: true }) },
      mouse: { scroll: async (o) => (mo.push(o.direction), { ok: true }) },
      approve: async () => true,
      llm: scriptLlm([
        { action: "type", value: "hello", thought: "" },
        { action: "press", value: "ctrl+s", thought: "" },
        { action: "scroll", value: "down", thought: "" },
        { action: "verify", ref: "e1", thought: "" },
        { action: "done", note: "ok" },
      ]),
    });
    assert.ok(r.ok, r.note);
    assert.deepStrictEqual(kb, [["type", "hello"], ["press", "ctrl+s"]]);
    assert.deepStrictEqual(mo, ["down"]);
  });

  await t("DEEPENED: verify fails cleanly when the expected element is gone (no false success)", async () => {
    const r = await operate("x", { perceive: async () => perceived, act: async () => ({ ok: true }), approve: async () => true, llm: scriptLlm([{ action: "verify", ref: "e99", thought: "" }]) });
    assert.ok(r.verifyFailed && !r.ok && /didn't happen/.test(r.note));
  });

  console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
