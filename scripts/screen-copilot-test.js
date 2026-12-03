#!/usr/bin/env node
// Hermetic tests for the live screen copilot — detection logic over an injected
// screen read. No display, no UIA.
require("dotenv").config({ quiet: true });
const assert = require("assert");

let pass = 0, fail = 0;
const t = async (name, fn) => { try { await fn(); pass++; console.log(`PASS  ${name}`); } catch (e) { fail++; console.log(`FAIL  ${name}\n      ${e.message}`); } };

const sc = require("../src/desktop/screenCopilot");

(async () => {
  await t("inspect: detects a fillable form and offers to fill it", () => {
    const r = sc.inspect({ window: "Sign up", elements: [
      { type: "edit", name: "Email" }, { type: "edit", name: "Full name" }, { type: "edit", name: "Password" },
      { type: "button", name: "Sign up" },
    ] });
    const form = r.suggestions.find((s) => s.kind === "form");
    assert.ok(form && /fill/.test(form.text) && form.fields.includes("Email") && r.fields === 3);
    assert.ok(/submit button/.test(form.text)); // "Sign up" counts as submit-ish
  });

  await t("inspect: a single field is NOT treated as a form", () => {
    const r = sc.inspect({ elements: [{ type: "edit", name: "Search" }, { type: "button", name: "Go" }] });
    assert.ok(!r.suggestions.some((s) => s.kind === "form"));
  });

  await t("inspect: detects an error on screen and offers to explain/fix", () => {
    const r = sc.inspect({ window: "App", elements: [{ type: "text", name: "", value: "Error: the file could not be saved" }, { type: "button", name: "OK" }] });
    const err = r.suggestions.find((s) => s.kind === "error");
    assert.ok(err && /explain it or fix it/.test(err.text) && /could not be saved/.test(err.snippet));
  });

  await t("inspect: a clean screen yields no suggestions", () => {
    const r = sc.inspect({ elements: [{ type: "text", name: "Welcome" }, { type: "button", name: "Start" }] });
    assert.strictEqual(r.suggestions.length, 0);
  });

  await t("tick: reads the screen (injected) and returns suggestions", async () => {
    const r = await sc.tick({ read: async () => ({ elements: [{ type: "edit", name: "A" }, { type: "edit", name: "B" }] }) });
    assert.ok(r.suggestions.some((s) => s.kind === "form"));
  });

  await t("tick: optional repeat nudges are appended (Friday-only senses)", async () => {
    const seen = [];
    const r = await sc.tick({ read: async () => ({ elements: [] }), repeats: ["You've done this 3× — automate it?"], onSuggest: (s) => seen.push(s.kind) });
    assert.ok(r.suggestions.some((s) => s.kind === "repeat") && seen.includes("repeat"));
  });

  await t("tick: a failing screen read is caught, not fatal", async () => {
    const r = await sc.tick({ read: async () => { throw new Error("no window"); } });
    assert.deepStrictEqual(r.suggestions, []);
  });

  console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
