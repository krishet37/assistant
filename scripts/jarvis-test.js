#!/usr/bin/env node
// Hermetic tests for Living Jarvis — the see/act/narrate decision logic. Every
// sense/actuator is a fake: no mic, no model, no window, no sound.
require("dotenv").config({ quiet: true });
const assert = require("assert");

let pass = 0, fail = 0;
const t = async (name, fn) => { try { await fn(); pass++; console.log(`PASS  ${name}`); } catch (e) { fail++; console.log(`FAIL  ${name}\n      ${e.message}`); } };

const { createJarvis, classifyUtterance } = require("../src/desktop/jarvis");

function harness(overrides = {}) {
  const log = { said: [], narrated: [], acted: [], saw: 0, chatted: [] };
  const j = createJarvis({
    listen: overrides.listen || (async () => ({ ok: true, text: "" })),
    speak: async (t) => log.said.push(t),
    chat: overrides.chat || (async (t) => (log.chatted.push(t), "a friendly chat reply")),
    desktopDo: overrides.desktopDo || (async (t) => ({ fallback: true })),
    seeScreen: overrides.seeScreen || (async () => (log.saw++, { texts: ["File", "Edit", "Save"] })),
    narrate: (s) => log.narrated.push(s),
    onEvent: (e) => { if (e.type === "acted") log.acted.push(e); },
  });
  return { j, log };
}

(async () => {
  await t("classifyUtterance: screen queries vs commands vs chat", () => {
    assert.strictEqual(classifyUtterance("what's on my screen?"), "screen");
    assert.strictEqual(classifyUtterance("read the screen"), "screen");
    assert.strictEqual(classifyUtterance("arrange my windows"), "command");
    assert.strictEqual(classifyUtterance(""), "chat");
  });

  await t("respond: a screen query reads the screen (not chat/act)", async () => {
    const { j, log } = harness();
    const out = await j.respond("what's on screen?");
    assert.ok(log.saw === 1 && /File/.test(out) && log.chatted.length === 0);
  });

  await t("respond: a machine command is acted on and reported", async () => {
    const { j, log } = harness({ desktopDo: async (text) => ({ ok: true, message: "snapped two windows" }) });
    const out = await j.respond("arrange my windows side by side");
    assert.ok(/snapped two windows/.test(out) && log.acted.length === 1 && log.acted[0].ok);
  });

  await t("respond: a failed command is reported honestly", async () => {
    const { j } = harness({ desktopDo: async () => ({ ok: false, message: "no two windows open" }) });
    const out = await j.respond("arrange my windows");
    assert.ok(/couldn't/i.test(out) && /no two windows/.test(out));
  });

  await t("respond: a non-command falls back to a spoken chat reply", async () => {
    const { j, log } = harness({ desktopDo: async () => ({ fallback: true }) });
    const out = await j.respond("tell me a joke");
    assert.ok(log.chatted.length === 1 && /chat reply/.test(out));
  });

  await t("respond: narrates thinking -> speaking on the island", async () => {
    const { j, log } = harness();
    await j.respond("hello there");
    const states = log.narrated.map((n) => n.state);
    assert.ok(states.includes("thinking") && states.includes("speaking"));
  });

  await t("run: loops over heard phrases and stops on a stop word", async () => {
    const phrases = [{ ok: true, text: "arrange my windows" }, { ok: true, text: "stop listening" }];
    let i = 0;
    const { j, log } = harness({ listen: async () => phrases[i++] || { ok: true, text: "" }, desktopDo: async () => ({ ok: true, message: "done" }) });
    const r = await j.run({ maxTurns: 5 });
    assert.ok(r.turns >= 1);
    assert.ok(log.narrated.some((n) => n.state === "listening") && log.narrated.some((n) => n.state === "idle"));
  });

  await t("respond: a throwing seeScreen is caught, not fatal", async () => {
    const { j } = harness({ seeScreen: async () => { throw new Error("no display"); } });
    const out = await j.respond("read the screen");
    assert.ok(/couldn't read the screen/.test(out));
  });

  console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
