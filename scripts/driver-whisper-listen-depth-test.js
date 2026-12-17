// DEPTH battery for driver + winDriver + whisper + listen — 26 scenarios. The fake
// desktop driver (records actions), SendKeys escaping (injection-relevant), whisper
// output cleaning / config, and the dictation turn loop. All pure or injected
// (runner / listenFn / clock) -> no real desktop, no mic, no whisper binary.
const assert = require("assert");
const DR = require("../src/desktop/driver");
const WD = require("../src/desktop/winDriver");
const WH = require("../src/desktop/whisper");
const LI = require("../src/desktop/listen");

let pass = 0, fail = 0;
const seq = [];
const A = (name, fn) => seq.push([name, fn]);
const T = (name, fn) => seq.push([name, fn]);

// ── driver (fake records; createDriver routing) ──────────────────────────────
A("the fake driver records a move + click", async () => { const d = DR.createFakeDriver(); await d.moveMouse(10, 20); await d.click("left"); assert.ok(d.actions[0].type === "moveMouse" && d.actions[1].type === "click" && d.actions[1].x === 10); });
A("the fake driver reports a screen size and cursor", async () => { const d = DR.createFakeDriver({ width: 800, height: 600 }); assert.deepStrictEqual(await d.screenSize(), { width: 800, height: 600 }); assert.deepStrictEqual(await d.cursor(), { x: 0, y: 0 }); });
A("the fake driver's screenshot returns the out path", async () => { const d = DR.createFakeDriver(); assert.strictEqual(await d.screenshot("x.png"), "x.png"); });
A("type/key/launch/openUrl are recorded", async () => { const d = DR.createFakeDriver(); await d.type("hi"); await d.key("^s"); await d.launch("notepad"); await d.openUrl("https://x.com"); assert.deepStrictEqual(d.actions.map((a) => a.type), ["type", "key", "launch", "openUrl"]); });
T("createDriver with fake:true returns a fake driver", () => assert.strictEqual(DR.createDriver({ fake: true }).platform, "fake"));
T("createDriver on a non-Windows platform throws (use dry run)", () => { let threw = false; try { DR.createDriver({ platform: "linux" }); } catch { threw = true; } assert.ok(threw); });

// ── winDriver.escapeSendKeys (injection-relevant) ────────────────────────────
T("escapeSendKeys wraps a '+' modifier", () => assert.ok(/\{\+\}/.test(WD.escapeSendKeys("a+b"))));
T("escapeSendKeys wraps a '%' so it isn't Alt", () => assert.ok(/\{%\}/.test(WD.escapeSendKeys("50%"))));
T("escapeSendKeys wraps braces", () => { const s = WD.escapeSendKeys("{x}"); assert.ok(/\{\{\}/.test(s) && /\{\}\}/.test(s)); });
T("escapeSendKeys wraps parens and carets", () => { const s = WD.escapeSendKeys("(a)^b"); assert.ok(/\{\(\}/.test(s) && /\{\^\}/.test(s) && /\{\)\}/.test(s)); });
T("plain text passes through unescaped", () => assert.strictEqual(WD.escapeSendKeys("hello world"), "hello world"));

// ── whisper.clean (strip timestamps + noise lines) ───────────────────────────
T("clean strips [hh:mm] timestamps", () => assert.strictEqual(WH.clean("[00:01.000] hello there"), "hello there"));
T("clean drops [silence]/(music) noise lines", () => assert.strictEqual(WH.clean("[silence]\n(music)\nreal words here"), "real words here"));
T("clean drops 'thanks for watching' artifacts", () => assert.strictEqual(WH.clean("Thanks for watching!\nactual content"), "actual content"));
T("clean joins multiple real lines with a space", () => assert.strictEqual(WH.clean("line one\nline two"), "line one line two"));
T("clean collapses whitespace", () => assert.strictEqual(WH.clean("  a    b  "), "a b"));
T("clean of pure noise is empty", () => assert.strictEqual(WH.clean("[silence]\n♪♪\nyou\n..."), ""));

// ── whisper.config / prompt (env-driven) ─────────────────────────────────────
T("config reports not-ok when the binary path is missing", () => { const c = WH.config({ FRIDAY_WHISPER_BIN: "C:/nope/whisper.exe", FRIDAY_WHISPER_MODEL: "C:/nope/model.bin" }); assert.ok(!c.ok && /can't find/.test(c.problem)); });
T("config flags unconfigured whisper", () => { const c = WH.config({ FRIDAY_WHISPER_BIN: "", FRIDAY_WHISPER_MODEL: "" }); assert.ok(!c.ok && c.problem); });
T("config auto-picks a thread count in a sane range", () => { const c = WH.config({}); assert.ok(c.threads >= 2 && c.threads <= 8); });
T("config honours an explicit thread count", () => { const c = WH.config({ FRIDAY_WHISPER_THREADS: "6" }); assert.strictEqual(c.threads, 6); });
T("prompt honours an explicit FRIDAY_WHISPER_PROMPT", () => assert.strictEqual(WH.prompt({ FRIDAY_WHISPER_PROMPT: "custom hint" }), "custom hint"));

// ── listen.transcribe (dictation turn loop, injected) ────────────────────────
A("transcribe joins heard chunks across turns", async () => { let i = 0; const chunks = ["hello", "there", "world"]; const text = await LI.transcribe({ maxTurns: 3, listenFn: async () => ({ ok: true, text: chunks[i++] }) }); assert.strictEqual(text, "hello there world"); });
A("transcribe stops cleanly on a mic failure", async () => { let i = 0; const text = await LI.transcribe({ maxTurns: 10, listenFn: async () => (i++ === 0 ? { ok: true, text: "hi" } : { ok: false }) }); assert.strictEqual(text, "hi"); });
A("transcribe respects the maxSeconds budget via the injected clock", async () => { let t = 0; const text = await LI.transcribe({ maxSeconds: 1, maxTurns: 100, now: () => (t += 2000), listenFn: async () => ({ ok: true, text: "x" }) }); assert.strictEqual(text, ""); });
A("transcribe reports each chunk via onChunk", async () => { let i = 0; const seen = []; await LI.transcribe({ maxTurns: 2, listenFn: async () => ({ ok: true, text: ["a", "b"][i++] }), onChunk: (c) => seen.push(c) }); assert.deepStrictEqual(seen, ["a", "b"]); });
A("transcribe skips empty turns without stopping", async () => { let i = 0; const seq2 = [{ ok: true, text: "" }, { ok: true, text: "finally" }, { ok: false }]; const text = await LI.transcribe({ maxTurns: 5, listenFn: async () => seq2[i++] }); assert.strictEqual(text, "finally"); });

(async () => { for (const [n, fn] of seq) { try { await fn(); pass++; } catch (e) { fail++; console.log("FAIL ", n, "\n      ", String((e && e.message) || e).split("\n")[0]); } } console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0); })();
