#!/usr/bin/env node
// Hermetic tests for keyboard control (src/desktop/keyboard.js). Injected runner,
// so we prove SendKeys escaping, chord translation (and rejection of the Win key),
// and the SAFETY: both type and press are gated.
require("dotenv").config({ quiet: true });
const assert = require("assert");
const kb = require("../src/desktop/keyboard");

let pass = 0, fail = 0;
const t = async (name, fn) => { try { await fn(); pass++; console.log(`PASS  ${name}`); } catch (e) { fail++; console.log(`FAIL  ${name}\n      ${e.message}`); } };

(async () => {
  await t("escapeText wraps SendKeys operator chars in braces", () => {
    assert.strictEqual(kb.escapeText("a+b"), "a{+}b");
    assert.strictEqual(kb.escapeText("50% (x)"), "50{%} {(}x{)}");
    assert.strictEqual(kb.escapeText("hello"), "hello");
  });

  await t("toSendKeys translates common chords", () => {
    assert.strictEqual(kb.toSendKeys("ctrl+s").sendkeys, "^s");
    assert.strictEqual(kb.toSendKeys("alt+tab").sendkeys, "%{TAB}");
    assert.strictEqual(kb.toSendKeys("ctrl+shift+t").sendkeys, "^+t");
    assert.strictEqual(kb.toSendKeys("enter").sendkeys, "{ENTER}");
    assert.strictEqual(kb.toSendKeys("f5").sendkeys, "{F5}");
  });

  await t("toSendKeys rejects the Windows key and unknown keys", () => {
    assert.ok(/Windows key isn't supported/.test(kb.toSendKeys("win+d").error));
    assert.ok(/unknown key/.test(kb.toSendKeys("ctrl+splat").error));
    assert.ok(/unknown modifier/.test(kb.toSendKeys("hyper+s").error));
  });

  await t("SAFETY: type is gated — a declined approval types nothing", async () => {
    let ran = false;
    const r = await kb.type({ text: "hello", run: () => (ran = true, '{"ok":true}'), approve: async () => false });
    assert.ok(r.declined && !ran);
  });

  await t("type proceeds on approval, escaping the text", async () => {
    let script = "";
    const r = await kb.type({ text: "a+b", run: (s) => (script = s, '{"ok":true}'), approve: async () => true });
    assert.ok(r.ok && /a\{\+\}b/.test(script));
  });

  await t("type requires non-empty text", async () => {
    assert.ok(/required/.test((await kb.type({ text: "" })).error));
  });

  await t("SAFETY: press is gated and names the chord", async () => {
    let seen = null, ran = false;
    const no = await kb.press({ combo: "ctrl+s", run: () => (ran = true, "{}"), approve: async () => false });
    assert.ok(no.declined && !ran);
    const yes = await kb.press({ combo: "ctrl+s", run: () => '{"ok":true}', approve: async (i) => (seen = i.action, true) });
    assert.ok(yes.ok && /press ctrl\+s/.test(seen));
  });

  await t("press surfaces a bad chord without running", async () => {
    let ran = false;
    const r = await kb.press({ combo: "win+l", run: () => (ran = true, "{}"), approve: async () => true });
    assert.ok(!r.ok && !ran && /Windows key/.test(r.error));
  });

  console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
