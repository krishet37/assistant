#!/usr/bin/env node
// Hermetic tests for direct mouse control (src/desktop/mouse.js). Injected runner,
// so we prove the Win32 script-building and — critically — the SAFETY split:
// move/position/scroll are free; click and drag are GATED and name where they act.
require("dotenv").config({ quiet: true });
const assert = require("assert");
const m = require("../src/desktop/mouse");

let pass = 0, fail = 0;
const t = async (name, fn) => { try { await fn(); pass++; console.log(`PASS  ${name}`); } catch (e) { fail++; console.log(`FAIL  ${name}\n      ${e.message}`); } };

(async () => {
  await t("move: builds SetCursorPos at the integer coords, runs free", async () => {
    let script = "";
    const r = move_run((s) => (script = s, '{"ok":true}'));
    assert.ok((await r({ x: 100.7, y: 250.2 })).ok);
    assert.ok(/SetCursorPos\(100, 250\)/.test(script), script.slice(0, 80));
  });

  await t("move: requires numeric coords", () => {
    assert.ok(/required/.test(m.move({ x: "a", y: 1, run: () => "{}" }).error));
  });

  await t("position: parses the cursor coords back", () => {
    const r = m.position({ run: () => '{"x":42,"y":99}' });
    assert.deepStrictEqual([r.x, r.y], [42, 99]);
    assert.ok(/GetCursorPos/.test(m.positionScript()));
  });

  await t("scroll: down is negative wheel delta, up is positive, runs free", () => {
    assert.ok(/-360/.test(m.scrollScript(-3)));       // 3 notches down
    assert.ok(/[^-]360/.test(m.scrollScript(3)));     // 3 notches up
    assert.ok(m.scroll({ direction: "down", run: () => '{"ok":true}' }).ok);
  });

  await t("clickScript: single vs double, targets coords, picks the right button", () => {
    const left = m.clickScript("left", 10, 20, false);
    assert.ok(/SetCursorPos\(10, 20\)/.test(left) && /mouse_event\(2,/.test(left) && /mouse_event\(4,/.test(left));
    const dbl = m.clickScript("left", 10, 20, true);
    assert.strictEqual((dbl.match(/mouse_event\(2,/g) || []).length, 2, "double = two press cycles");
    assert.ok(/mouse_event\(8,/.test(m.clickScript("right")), "right button down flag");
  });

  await t("SAFETY: click is GATED — a declined approval does nothing", async () => {
    let ran = false;
    const r = await m.click({ x: 5, y: 5, run: () => (ran = true, '{"ok":true}'), approve: async () => false });
    assert.ok(r.declined && !ran);
  });

  await t("click proceeds on approval and reports where", async () => {
    let seen = null;
    const r = await m.click({ x: 5, y: 5, run: () => '{"ok":true}', approve: async (info) => (seen = info.action, true) });
    assert.ok(r.ok && /left-click at \(5, 5\)/.test(seen));
  });

  await t("SAFETY: drag is GATED and needs from+to", async () => {
    assert.ok(/required/.test((await m.drag({ from: { x: 1, y: 1 } })).error));
    let ran = false;
    const r = await m.drag({ from: { x: 0, y: 0 }, to: { x: 9, y: 9 }, run: () => (ran = true, '{"ok":true}'), approve: async () => false });
    assert.ok(r.declined && !ran);
  });

  await t("dragScript: presses at the start, moves, releases at the end", () => {
    const s = m.dragScript(0, 0, 100, 100);
    assert.ok(/SetCursorPos\(0, 0\)/.test(s) && /mouse_event\(2,/.test(s) && /SetCursorPos\(100, 100\)/.test(s) && /mouse_event\(4,/.test(s));
    assert.ok(s.indexOf("SetCursorPos(0, 0)") < s.indexOf("SetCursorPos(100, 100)"), "start before end");
  });

  await t("click rejects an unknown button", async () => {
    assert.ok(/button must be/.test((await m.click({ button: "sideways" })).error));
  });

  function move_run(run) { return (opts) => m.move({ ...opts, run }); }

  console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
