#!/usr/bin/env node
// Hermetic tests for desktop control: the gated controller and validation,
// using the fake driver (records actions, performs nothing). Proves the safety
// rules — nothing runs without the human yes, risky steps always re-confirm,
// bad steps are rejected, and a kill/abort stops the run.

const assert = require("assert");
const os = require("os");
const path = require("path");
const { createDesktopController, validateStep, riskOf } = require("../src/desktop/controller");
const { createFakeDriver } = require("../src/desktop/driver");
const { escapeSendKeys } = require("../src/desktop/winDriver");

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
const logPath = path.join(os.tmpdir(), `friday-desktop-${Date.now()}.jsonl`);
const screen = { width: 1920, height: 1080 };

(async () => {
  console.log("— validation —");
  await t("accepts well-formed steps", () => {
    for (const s of [{ action: "screenshot" }, { action: "wait", ms: 500 }, { action: "move", x: 10, y: 20 }, { action: "click", button: "left", x: 5, y: 5 }, { action: "type", text: "hello" }, { action: "key", combo: "^c" }, { action: "key", combo: "%{F4}" }]) {
      assert.strictEqual(validateStep(s, screen), null, JSON.stringify(s));
    }
  });
  await t("rejects out-of-bounds coordinates and bad params", () => {
    assert(validateStep({ action: "move", x: 9999, y: 10 }, screen));
    assert(validateStep({ action: "move", x: -1, y: 10 }, screen));
    assert(validateStep({ action: "wait", ms: 999999 }, screen));
    assert(validateStep({ action: "click", button: "scroll" }, screen));
    assert(validateStep({ action: "nope" }, screen));
  });
  await t("rejects over-long text and control characters", () => {
    assert(validateStep({ action: "type", text: "x".repeat(2001) }, screen));
    assert(validateStep({ action: "type", text: "a\u0007b" }, screen));
    assert.strictEqual(validateStep({ action: "type", text: "line1\nline2\t!" }, screen), null);
  });
  await t("key combos are an allowlist — unknown keys are rejected", () => {
    for (const c of ["^c", "%{F4}", "{ENTER}", "+{TAB}", "^a{DELETE}"]) assert.strictEqual(validateStep({ action: "key", combo: c }, screen), null, c);
    for (const c of ["{WIN}", "{CMD}", "run notepad", "{F13}", "^{SLEEP}"]) assert(validateStep({ action: "key", combo: c }, screen), `allowed bad combo ${c}`);
  });
  await t("risk: observe vs act vs elevated", () => {
    assert.strictEqual(riskOf({ action: "screenshot" }), "observe");
    assert.strictEqual(riskOf({ action: "move", x: 1, y: 1 }), "observe");
    assert.strictEqual(riskOf({ action: "type", text: "hi" }), "act");
    assert.strictEqual(riskOf({ action: "key", combo: "^c" }), "act");
    assert.strictEqual(riskOf({ action: "key", combo: "%{F4}" }), "elevated");
    assert.strictEqual(riskOf({ action: "key", combo: "{DELETE}" }), "elevated");
  });
  await t("SendKeys escaping braces the operator characters", () => {
    assert.strictEqual(escapeSendKeys("a+b(c)"), "a{+}b{(}c{)}");
    assert.strictEqual(escapeSendKeys("50%"), "50{%}");
  });

  console.log("— high-level control —");
  await t("launch / openUrl / search / settings validate", () => {
    assert.strictEqual(validateStep({ action: "launch", app: "chrome" }, screen), null);
    assert.strictEqual(validateStep({ action: "launch", app: "chrome", url: "https://example.com" }, screen), null);
    assert(validateStep({ action: "launch", app: "C:\\evil.exe" }, screen), "a path is not a plain app name");
    assert(validateStep({ action: "launch", app: "chrome", url: "file:///c:/x" }, screen));
    assert.strictEqual(validateStep({ action: "openUrl", url: "https://news.ycombinator.com" }, screen), null);
    for (const u of ["ftp://x", "http://localhost/x", "file:///etc", "http://10.0.0.1/", "notaurl"]) assert(validateStep({ action: "openUrl", url: u }, screen), `allowed bad url ${u}`);
    assert.strictEqual(validateStep({ action: "search", query: "weather today", engine: "bing" }, screen), null);
    assert(validateStep({ action: "search", query: "x".repeat(201) }, screen));
    assert(validateStep({ action: "search", query: "q", engine: "yahoo" }, screen));
    assert.strictEqual(validateStep({ action: "settings", page: "bluetooth" }, screen), null);
    assert(validateStep({ action: "settings", page: "format-c-drive" }, screen), "unknown settings page rejected");
  });
  await t("high-level steps are 'act' risk and reach the driver with the right calls", async () => {
    assert.strictEqual(riskOf({ action: "launch", app: "chrome" }), "act");
    const driver = createFakeDriver(screen);
    const controller = createDesktopController({ driver, logPath, confirmPlan: async () => "all" });
    const r = await controller.run(
      [
        { action: "launch", app: "chrome" },
        { action: "search", query: "rtx 2050 specs" },
        { action: "openUrl", url: "https://example.com/" },
        { action: "settings", page: "display" },
      ],
      { goal: "x" }
    );
    assert(r.ok, JSON.stringify(r));
    const a = driver.actions;
    assert(a[0].type === "launch" && a[0].app === "chrome");
    assert(a[1].type === "openUrl" && a[1].url.includes("google.com/search?q=rtx%202050%20specs"));
    assert(a[2].type === "openUrl" && a[2].url === "https://example.com/");
    assert(a[3].type === "openSettings" && a[3].page === "display");
  });

  console.log("— the gate —");
  const mk = (over) => {
    const driver = createFakeDriver(screen);
    return { driver, controller: createDesktopController({ driver, logPath, ...over }) };
  };
  const PLAN = [{ action: "type", text: "hello" }, { action: "key", combo: "{ENTER}" }];

  await t("nothing runs if the plan is declined", async () => {
    const { driver, controller } = mk({ confirmPlan: async () => false });
    const r = await controller.run(PLAN, { goal: "x" });
    assert(!r.ok && r.reason === "declined" && driver.actions.length === 0);
  });
  await t("'all' runs every step, confirming only elevated ones", async () => {
    let stepConfirms = 0;
    const { driver, controller } = mk({ confirmPlan: async () => "all", confirmStep: async () => (stepConfirms++, true) });
    const r = await controller.run([...PLAN, { action: "key", combo: "%{F4}" }], { goal: "x" });
    assert(r.ok && driver.actions.map((a) => a.type).join(",") === "type,key,key");
    assert.strictEqual(stepConfirms, 1, "only the elevated %{F4} step should re-confirm");
  });
  await t("'step' mode confirms every acting step; a 'no' stops the run", async () => {
    const seen = [];
    const { driver, controller } = mk({ confirmPlan: async () => "step", confirmStep: async (s) => (seen.push(s.describe), s.action !== "key") });
    const r = await controller.run(PLAN, { goal: "x" });
    assert(!r.ok && r.reason === "step declined" && r.at === 1);
    assert(driver.actions.length === 1 && driver.actions[0].type === "type", "only the confirmed step ran");
  });
  await t("an invalid plan never reaches the driver", async () => {
    const { driver, controller } = mk({ confirmPlan: async () => "all" });
    const r = await controller.run([{ action: "move", x: 99999, y: 0 }], { goal: "x" });
    assert(!r.ok && r.reason === "invalid plan" && driver.actions.length === 0);
  });
  await t("abort stops before the next step", async () => {
    const { driver, controller } = mk({ confirmPlan: async () => "all" });
    const long = [{ action: "type", text: "a" }, { action: "wait", ms: 50 }, { action: "type", text: "b" }];
    controller.onEventAbort = true;
    const p = controller.run(long, { goal: "x" });
    controller.abort();
    const r = await p;
    assert(!r.ok && r.reason === "aborted", JSON.stringify(r));
    assert(driver.actions.length < long.length);
  });
  await t("plans over 50 steps and empty plans are refused", async () => {
    const { controller } = mk({ confirmPlan: async () => "all" });
    assert(!(await controller.run([], {})).ok);
    assert(!(await controller.run(Array(51).fill({ action: "wait", ms: 1 }), {})).ok);
  });
  await t("a driver failure stops the run and is reported, not thrown", async () => {
    const driver = createFakeDriver(screen);
    driver.type = async () => { throw new Error("input blocked"); };
    const controller = createDesktopController({ driver, logPath, confirmPlan: async () => "all" });
    const r = await controller.run([{ action: "type", text: "x" }], { goal: "x" });
    assert(!r.ok && r.reason === "step failed" && /input blocked/.test(r.error));
  });

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
