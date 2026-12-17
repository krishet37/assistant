// DEPTH battery for desktop/callAudio (pure parts) — 20 scenarios. Audio helpers +
// the echo-suppressing merger + self-introduction name detection used by the call
// transcriber. All pure / injected (now, commit) -> no audio, no whisper. The
// echo/overlap heuristic and the merger's hold-and-commit are the subtle bits.
const assert = require("assert");
const CA = require("../src/desktop/callAudio");

let pass = 0, fail = 0;
const T = (name, fn) => { try { fn(); pass++; } catch (e) { fail++; console.log("FAIL ", name, "\n      ", String((e && e.message) || e).split("\n")[0]); } };

// ── wav ──────────────────────────────────────────────────────────────────────
T("wav writes a 44-byte RIFF/WAVE header", () => { const b = CA.wav(new Int16Array([0, 1, 2, 3])); assert.ok(b.slice(0, 4).toString() === "RIFF" && b.slice(8, 12).toString() === "WAVE" && b.length === 44 + 8); });
T("wav embeds the sample rate", () => { const b = CA.wav(new Int16Array([0]), 16000); assert.strictEqual(b.readUInt32LE(24), 16000); });

// ── rms ──────────────────────────────────────────────────────────────────────
T("rms of silence is 0", () => assert.strictEqual(CA.rms(new Int16Array([0, 0, 0])), 0));
T("rms of a loud signal is higher than a quiet one", () => { const loud = CA.rms(new Int16Array([20000, -20000, 20000])); const quiet = CA.rms(new Int16Array([200, -200, 200])); assert.ok(loud > quiet); });
T("rms of an empty buffer is 0 (no divide-by-zero)", () => assert.strictEqual(CA.rms(new Int16Array([])), 0));

// ── overlap (echo heuristic) ─────────────────────────────────────────────────
T("short lines never count as an echo", () => assert.strictEqual(CA.overlap("Yes okay", "Yes okay sure"), 0));
T("a repeated long line scores a high overlap", () => { const line = "the budget review is scheduled for next tuesday afternoon"; assert.ok(CA.overlap(line, line) >= 0.6); });
T("two unrelated long lines barely overlap", () => assert.ok(CA.overlap("the budget review is next tuesday afternoon here", "please send the signed contract to accounting today instead") < 0.6));

// ── createMerger (hold + commit + echo dedup) ────────────────────────────────
T("the merger holds a line until its ready time", () => { let t = 1000; const out = []; const m = CA.createMerger({ commit: (x) => out.push(x.text), holdMs: 5000, now: () => t }); m.add({ channel: "them", text: "hello there everyone", start: 0 }); assert.strictEqual(out.length, 0); t = 7000; m.tick(); assert.deepStrictEqual(out, ["hello there everyone"]); });
T("flush(all) commits everything pending immediately", () => { let t = 0; const out = []; const m = CA.createMerger({ commit: (x) => out.push(x.text), holdMs: 9999, now: () => t }); m.add({ channel: "them", text: "line one here now", start: 0 }); m.flush(); assert.deepStrictEqual(out, ["line one here now"]); });
T("a 'me' echo of recent call audio is dropped", () => { let t = 0; const out = []; const m = CA.createMerger({ commit: (x) => out.push(x), holdMs: 1, now: () => t }); const line = "the quarterly report is due at the end of this month"; m.add({ channel: "them", text: line, start: 1000 }); t = 10; m.tick(); m.add({ channel: "me", text: line, start: 1200 }); t = 20; m.tick(); assert.strictEqual(out.length, 1); });
T("a genuine short 'me' reply is kept", () => { let t = 0; const out = []; const m = CA.createMerger({ commit: (x) => out.push(x), holdMs: 1, now: () => t }); m.add({ channel: "them", text: "will you be able to join the call tomorrow morning", start: 0 }); t = 10; m.tick(); m.add({ channel: "me", text: "yes sure", start: 500 }); t = 20; m.tick(); assert.strictEqual(out.length, 2); });
T("size reports pending count", () => { const m = CA.createMerger({ commit: () => {}, holdMs: 99999, now: () => 0 }); m.add({ channel: "them", text: "a held line here now", start: 0 }); assert.strictEqual(m.size(), 1); });
T("an empty-text line is ignored", () => { let out = 0; const m = CA.createMerger({ commit: () => out++, now: () => 0 }); m.add({ channel: "them", text: "", start: 0 }); assert.strictEqual(out, 0); });

// ── selfIntro (name detection) ───────────────────────────────────────────────
T("'I am Madhav' -> Madhav", () => assert.strictEqual(CA.selfIntro("Hi, I am Madhav from the team"), "Madhav"));
T("'this is Rahul' -> Rahul", () => assert.strictEqual(CA.selfIntro("Hello, this is Rahul speaking"), "Rahul"));
T("'my name is Priya' -> Priya", () => assert.strictEqual(CA.selfIntro("my name is Priya"), "Priya"));
T("Hindi 'mera naam Anita hai' -> Anita", () => assert.strictEqual(CA.selfIntro("mera naam Anita hai"), "Anita"));
T("a non-name filler word is not taken as a name", () => assert.strictEqual(CA.selfIntro("I am going home now"), null));
T("no introduction -> null", () => assert.strictEqual(CA.selfIntro("the meeting starts at noon"), null));

console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
