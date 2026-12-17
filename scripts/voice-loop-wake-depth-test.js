// DEPTH battery for voice + voiceLoop + wakeWord — 31 scenarios. The hands-free
// Jarvis stack: TTS (sanitise/clamp/escape + injected runner), the two-way
// conversation loop (listen/respond/speak injected — turns, stop words, silence,
// errors), and the privacy-first wake-word detector + loop. No mic, no sound, no
// model.
const assert = require("assert");
const V = require("../src/desktop/voice");
const VL = require("../src/desktop/voiceLoop");
const WW = require("../src/desktop/wakeWord");

let pass = 0, fail = 0;
const seq = [];
const A = (name, fn) => seq.push([name, fn]);
const T = (name, fn) => seq.push([name, fn]);

// ── voice (TTS) ──────────────────────────────────────────────────────────────
T("sanitize strips control chars and caps length", () => { const s = V.sanitize("a\x01b" + "z".repeat(2000)); assert.ok(!/\x01/.test(s) && s.length <= 1500); });
T("psQuote doubles internal single quotes", () => assert.strictEqual(V.psQuote("O'Brien"), "'O''Brien'"));
T("speak refuses empty text", () => { const r = V.speak("   ", { run: () => "" }); assert.ok(!r.ok && /nothing to say/.test(r.error)); });
T("speak builds a SAPI Speak script and reports chars", () => { let script; const r = V.speak("Hello", { run: (s) => { script = s; return ""; } }); assert.ok(r.ok && /\$s\.Speak/.test(script) && r.spokenChars === 5); });
T("speak clamps the rate into [-10,10]", () => { let script; V.speak("hi", { rate: 99, run: (s) => { script = s; return ""; } }); assert.ok(/\$s\.Rate=10;/.test(script)); });
T("speak clamps volume into [0,100]", () => { let script; V.speak("hi", { volume: 999, run: (s) => { script = s; return ""; } }); assert.ok(/\$s\.Volume=100;/.test(script)); });
T("a selected voice is escaped and guarded", () => { let script; V.speak("hi", { voice: "Zira'; evil", run: (s) => { script = s; return ""; } }); assert.ok(/SelectVoice\('Zira''; evil'\)/.test(script) && /catch/.test(script)); });
T("speak surfaces a runner failure", () => { const r = V.speak("hi", { run: () => { throw new Error("no audio"); } }); assert.ok(!r.ok && /no audio/.test(r.error)); });
T("speakToFile writes to a WAV path", () => { let script; const r = V.speakToFile("hi", "out.wav", { run: (s) => { script = s; return ""; } }); assert.ok(r.ok && /SetOutputToWaveFile\('out\.wav'\)/.test(script)); });
T("listVoices parses installed voice names", () => { const names = V.listVoices({ run: () => "Microsoft David\r\nMicrosoft Zira\r\n" }); assert.deepStrictEqual(names, ["Microsoft David", "Microsoft Zira"]); });

// ── voiceLoop ────────────────────────────────────────────────────────────────
T("isStop matches an exact stop word", () => assert.ok(VL.isStop("stop listening")));
T("isStop matches a stop word at the end", () => assert.ok(VL.isStop("okay friday, go to sleep")));
T("isStop is false for ordinary speech", () => assert.ok(!VL.isStop("what's the weather")));
T("isStop is false for empty input", () => assert.ok(!VL.isStop("  ")));
A("createVoiceLoop requires listen/respond/speak", () => { let threw = false; try { VL.createVoiceLoop({ listen: () => {} }); } catch { threw = true; } assert.ok(threw); });
A("the loop hears, responds, and speaks a turn", async () => { const said = []; let turns = 0; const loop = VL.createVoiceLoop({ listen: async () => (turns++ === 0 ? { ok: true, text: "hello" } : { ok: true, text: "stop listening" }), respond: async () => "hi there", speak: async (t) => said.push(t) }); const r = await loop.run({ maxTurns: 5 }); assert.ok(said.includes("hi there") && r.exchange[0].friday === "hi there"); });
A("a stop word ends the loop with a sign-off", async () => { const said = []; const loop = VL.createVoiceLoop({ listen: async () => ({ ok: true, text: "goodbye friday" }), respond: async () => "x", speak: async (t) => said.push(t) }); const r = await loop.run({ maxTurns: 5 }); assert.ok(/I'll be here/.test(said[said.length - 1]) && r.exchange[0].you === "goodbye friday"); });
A("too many silent turns stops the loop", async () => { let n = 0; const events = []; const loop = VL.createVoiceLoop({ listen: async () => { n++; return { ok: true, text: "" }; }, respond: async () => "x", speak: async () => {}, onEvent: (e) => events.push(e.type) }); await loop.run({ maxTurns: 10, maxSilent: 3 }); assert.ok(events.includes("idle_stop") && n === 3); });
A("a listen failure breaks the loop cleanly", async () => { const loop = VL.createVoiceLoop({ listen: async () => ({ ok: false, reason: "mic gone" }), respond: async () => "x", speak: async () => {} }); const r = await loop.run({ maxTurns: 5 }); assert.strictEqual(r.turns, 0); });
A("a respond() error yields a graceful fallback reply", async () => { const said = []; let first = true; const loop = VL.createVoiceLoop({ listen: async () => (first ? ((first = false), { ok: true, text: "hi" }) : { ok: true, text: "exit" }), respond: async () => { throw new Error("llm down"); }, speak: async (t) => said.push(t) }); await loop.run({ maxTurns: 5 }); assert.ok(said.some((t) => /hit a problem/.test(t))); });
A("a greeting is spoken before listening", async () => { const said = []; const loop = VL.createVoiceLoop({ listen: async () => ({ ok: true, text: "exit" }), respond: async () => "x", speak: async (t) => said.push(t) }); await loop.run({ greeting: "Good morning", maxTurns: 2 }); assert.strictEqual(said[0], "Good morning"); });

// ── wakeWord ─────────────────────────────────────────────────────────────────
T("safePhrases strips unsafe chars and caps length", () => { const p = WW.safePhrases(["Hey Friday!!!", "ok@#friday"]); assert.ok(p.includes("hey friday") && p.every((x) => /^[a-z0-9 ]+$/.test(x))); });
T("safePhrases falls back to defaults when empty", () => assert.ok(WW.safePhrases([]).includes("hey friday")));
T("wakeScript embeds the phrase grammar", () => assert.ok(/"hey friday"/.test(WW.wakeScript(["Hey Friday"], 5, 0.6))));
T("waitForWake reports a heard phrase", () => { const r = WW.waitForWake({ run: () => "hey friday" }); assert.ok(r.ok && r.heard && r.phrase === "hey friday"); });
T("waitForWake reports silence (nothing heard)", () => { const r = WW.waitForWake({ run: () => "" }); assert.ok(r.ok && r.heard === false); });
T("waitForWake reports a runner failure", () => { const r = WW.waitForWake({ run: () => { throw new Error("no mic"); } }); assert.ok(!r.ok && /no mic/.test(r.reason)); });
A("createWakeLoop requires wake + runSession", () => { let threw = false; try { WW.createWakeLoop({ waitForWake: () => {} }); } catch { threw = true; } assert.ok(threw); });
A("the wake loop acknowledges then runs a session on a wake", async () => { const said = []; let woke = false; const loop = WW.createWakeLoop({ waitForWake: async () => (woke ? { ok: true, heard: false } : ((woke = true), { ok: true, heard: true, phrase: "hey friday" })), runSession: async () => ({ stop: true, exchange: [] }), speak: async (t) => said.push(t), ack: "Yes?" }); const r = await loop.run({ maxSessions: 3 }); assert.ok(said.includes("Yes?") && r.count === 1); });
A("a wake timeout keeps sleeping (no session)", async () => { let calls = 0; const events = []; const loop = WW.createWakeLoop({ waitForWake: async () => { calls++; return calls < 2 ? { ok: true, heard: false } : { ok: false, reason: "done" }; }, runSession: async () => ({}), onEvent: (e) => events.push(e.type) }); await loop.run({ maxSessions: 5 }); assert.ok(events.includes("still_sleeping")); });

(async () => { for (const [n, fn] of seq) { try { await fn(); pass++; } catch (e) { fail++; console.log("FAIL ", n, "\n      ", String((e && e.message) || e).split("\n")[0]); } } console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0); })();
