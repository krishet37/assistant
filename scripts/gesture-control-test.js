#!/usr/bin/env node
// Hermetic tests for gesture control — mapping, debounce, gating. Injected
// execute/clock/approve; no webcam, no real input.
require("dotenv").config({ quiet: true });
const assert = require("assert");

let pass = 0, fail = 0;
const t = async (name, fn) => { try { await fn(); pass++; console.log(`PASS  ${name}`); } catch (e) { fail++; console.log(`FAIL  ${name}\n      ${e.message}`); } };

const gc = require("../src/desktop/gestureControl");

(async () => {
  await t("mapGesture: known gestures map, unknown -> null", () => {
    assert.ok(gc.mapGesture("swipe_right").action === "shortcut");
    assert.ok(gc.mapGesture("PINCH").action === "click"); // case-insensitive
    assert.strictEqual(gc.mapGesture("moonwalk"), null);
  });

  await t("handle: performs the mapped action via execute", async () => {
    const done = [];
    const c = gc.createGestureController({ execute: async (a) => (done.push(a.action), { ok: true }) });
    const r = await c.handle("swipe_down");
    assert.ok(r.ok && r.action.desc === "show desktop" && done[0] === "shortcut");
  });

  await t("handle: unknown gesture is ignored, not an error", async () => {
    const c = gc.createGestureController({ execute: async () => ({ ok: true }) });
    const r = await c.handle("wiggle");
    assert.ok(r.ignored && !r.ok);
  });

  await t("handle: debounces a held/repeated gesture", async () => {
    let clock = 1000, calls = 0;
    const c = gc.createGestureController({ debounceMs: 600, now: () => clock, execute: async () => (calls++, { ok: true }) });
    await c.handle("pinch");            // fires
    clock = 1200; const r2 = await c.handle("pinch"); // 200ms later -> debounced
    clock = 2000; await c.handle("pinch");            // 800ms later -> fires again
    assert.ok(calls === 2 && r2.debounced);
  });

  await t("handle: a destructive gesture (fist=close) is gated", async () => {
    let executed = false;
    const denied = gc.createGestureController({ approve: async () => false, execute: async () => (executed = true, { ok: true }) });
    const r = await denied.handle("fist");
    assert.ok(r.declined && !executed);
    const ok = gc.createGestureController({ approve: async () => true, execute: async () => ({ ok: true }) });
    assert.ok((await ok.handle("fist")).ok);
  });

  await t("handle: a throwing execute is caught", async () => {
    const c = gc.createGestureController({ execute: async () => { throw new Error("no input device"); } });
    const r = await c.handle("swipe_up");
    assert.ok(!r.ok && /no input device/.test(r.result.error));
  });

  console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
