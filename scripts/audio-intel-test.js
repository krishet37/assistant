#!/usr/bin/env node
// Hermetic tests for audio intelligence. Pure classify/spot/events + injected listen.
require("dotenv").config({ quiet: true });
const assert = require("assert");

let pass = 0, fail = 0;
const t = async (name, fn) => { try { await fn(); pass++; console.log(`PASS  ${name}`); } catch (e) { fail++; console.log(`FAIL  ${name}\n      ${e.message}`); } };

const ai = require("../src/desktop/audioIntel");

(async () => {
  await t("classify: silence / speech / music / noise", () => {
    assert.strictEqual(ai.classify({ rms: 0.001 }), "silence");
    assert.strictEqual(ai.classify({ rms: 0.2, text: "hello there" }), "speech");
    assert.strictEqual(ai.classify({ rms: 0.2, voiced: true }), "speech");
    assert.strictEqual(ai.classify({ rms: 0.2, zcr: 0.5 }), "noise");
    assert.strictEqual(ai.classify({ rms: 0.3, zcr: 0.1 }), "music");
  });

  await t("spot: finds keywords case-insensitively", () => {
    assert.deepStrictEqual(ai.spot("Hey FRIDAY, the Fire alarm is going", ["friday", "fire alarm", "flood"]).sort(), ["fire alarm", "friday"]);
    assert.strictEqual(ai.spot("nothing here", ["friday"]).length, 0);
  });

  await t("detectEvents: start / stop / change transitions", () => {
    assert.deepStrictEqual(ai.detectEvents("silence", "music"), [{ type: "sound_started", kind: "music" }]);
    assert.deepStrictEqual(ai.detectEvents("music", "silence"), [{ type: "sound_stopped", from: "music" }]);
    assert.deepStrictEqual(ai.detectEvents("music", "speech"), [{ type: "sound_changed", from: "music", to: "speech" }]);
    assert.deepStrictEqual(ai.detectEvents("music", "music"), []);
  });

  await t("transcribe: uses injected listen; errors without one", async () => {
    const r = await ai.transcribe({ listen: async () => ({ ok: true, text: "captured audio" }) });
    assert.ok(r.text === "captured audio");
    assert.ok((await ai.transcribe({})).error);
  });

  await t("createAudioMonitor: emits events + keyword hits across samples", () => {
    const seen = [];
    const m = ai.createAudioMonitor({ keywords: ["alarm"], onEvent: (e) => seen.push(e.type) });
    m.feed({ rms: 0.001 });                               // silence (first -> no event)
    const r = m.feed({ rms: 0.3, text: "the alarm is on" }); // speech + keyword
    assert.ok(r.kind === "speech" && r.hits.includes("alarm"));
    assert.ok(seen.includes("sound_started") && seen.includes("keyword"));
  });

  await t("REGRESSION: starting in silence emits no spurious sound_stopped", () => {
    assert.deepStrictEqual(ai.detectEvents(null, "silence"), [], "first-ever silence is not a 'stop'");
    const seen = [];
    const m = ai.createAudioMonitor({ onEvent: (e) => seen.push(e.type) });
    m.feed({ rms: 0.0 }); // first sample: silence
    assert.ok(!seen.includes("sound_stopped"), "no spurious event on the very first (silent) sample");
  });

  console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
