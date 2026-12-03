#!/usr/bin/env node
// Hermetic tests for live captioning/translation — the loop logic over injected
// listen/translate/emit. No mic, no model, no overlay.
require("dotenv").config({ quiet: true });
const assert = require("assert");

let pass = 0, fail = 0;
const t = async (name, fn) => { try { await fn(); pass++; console.log(`PASS  ${name}`); } catch (e) { fail++; console.log(`FAIL  ${name}\n      ${e.message}`); } };

const { createLiveCaption } = require("../src/desktop/liveCaption");

function scriptedListen(seq) {
  let i = 0;
  return async () => seq[i++] || { ok: false, reason: "end" };
}

(async () => {
  await t("emits a caption line per heard phrase", async () => {
    const out = [];
    const lc = createLiveCaption({ listen: scriptedListen([{ ok: true, text: "hello world" }, { ok: true, text: "second line" }, { ok: false }]), emit: (line) => out.push(line) });
    await lc.run({ maxSeconds: 100 });
    assert.ok(out.length === 2 && out[0].text === "hello world" && !out[0].translated);
  });

  await t("translates when a target language is set", async () => {
    const out = [];
    const lc = createLiveCaption({
      to: "English",
      listen: scriptedListen([{ ok: true, text: "hola mundo" }, { ok: false }]),
      translate: async (txt, to) => `[${to}] ${txt.toUpperCase()}`,
      emit: (line) => out.push(line),
    });
    await lc.run({ maxSeconds: 100 });
    assert.ok(out[0].translated && out[0].to === "English" && /HOLA MUNDO/.test(out[0].text) && out[0].original === "hola mundo");
  });

  await t("silence is skipped (no caption), loop keeps going", async () => {
    const out = [];
    const lc = createLiveCaption({ listen: scriptedListen([{ ok: true, text: "" }, { ok: true, text: "after silence" }, { ok: false }]), emit: (line) => out.push(line) });
    await lc.run({ maxSeconds: 100 });
    assert.ok(out.length === 1 && out[0].text === "after silence");
  });

  await t("keeps only the last N lines (rolling subtitle window)", async () => {
    const lc = createLiveCaption({ maxLines: 2, listen: scriptedListen([{ ok: true, text: "a" }, { ok: true, text: "b" }, { ok: true, text: "c" }, { ok: false }]) });
    const r = await lc.run({ maxSeconds: 100 });
    assert.deepStrictEqual(r.lines.map((l) => l.text), ["b", "c"]);
  });

  await t("a failed translate falls back to the original text", async () => {
    const out = [];
    const lc = createLiveCaption({ to: "English", listen: scriptedListen([{ ok: true, text: "bonjour" }, { ok: false }]), translate: async () => { throw new Error("no model"); }, emit: (l) => out.push(l) });
    await lc.run({ maxSeconds: 100 });
    assert.ok(out[0].text === "bonjour" && !out[0].translated);
  });

  await t("a listen failure stops the loop cleanly", async () => {
    let n = 0;
    const lc = createLiveCaption({ listen: async () => { n++; return { ok: false, reason: "mic gone" }; } });
    const r = await lc.run({ maxSeconds: 100 });
    assert.ok(n === 1 && r.stopped);
  });

  await t("stop() ends the loop", async () => {
    let ticks = 0;
    const lc = createLiveCaption({ listen: async () => ({ ok: true, text: "x" }), emit: () => { if (++ticks >= 3) lc.stop(); } });
    const r = await lc.run({ maxSeconds: 100 });
    assert.ok(!lc.isRunning() && r.lines.length >= 1 && ticks === 3);
  });

  console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
