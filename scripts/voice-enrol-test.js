// Meetings R8: "teach Friday my voice" — the mic is recorded ~20 s (nothing is
// transcribed or kept except the voiceprint); "forget my voice"; status.
// Hermetic: a fake recorder feeds synthetic speech; temp data dir.
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "friday-enrol-"));
process.env.FRIDAY_DATA_DIR = TMP;
process.env.FRIDAY_VOICE_FILE = path.join(TMP, "voice", "owner.json");
process.env.FRIDAY_ME_NAME = "Madhav";
const VP = require("../src/desktop/voiceprint");
const appApi = require("../src/friday/appApi");

// the synthetic voice from voiceprint-test (one source of truth)
const src = fs.readFileSync(path.join(__dirname, "voiceprint-test.js"), "utf8");
const { speak, V } = new Function("VP", src.slice(src.indexOf("const SR"), src.indexOf("// a meeting")) + ";return { speak, V };")(VP);

let pass = 0, fail = 0;
async function t(name, fn) { try { await fn(); pass++; console.log("PASS ", name); } catch (e) { fail++; console.log("FAIL ", name, "\n     ", String(e && e.stack || e).split("\n").slice(0, 3).join("\n      ")); } }

// a recorder that "hears" the given chunks
function recorder(chunks, seen = {}) {
  return (o) => {
    seen.opts = o;
    setTimeout(() => { o.onReady({ me: true }); for (const c of chunks) o.onPcm(c); }, 1);
    return { stop() {}, finish: async () => { seen.finished = true; return {}; }, done: new Promise(() => {}) };
  };
}
const quiet = { kind: "sapi", startContinuous() { throw new Error("not for enrolment"); } };

(async () => {
  await t("teach: ~16 s of your voice → learned; only raw mic audio is asked for, call audio is off", async () => {
    const seen = {};
    const events = [];
    const api = appApi.createAppApi({ cap: {}, emit: (e, d) => events.push([e, d]), listenImpl: { ...quiet, rawCapture: recorder([{ channel: "me", pcm: speak(V.madhav, 8, 1) }, { channel: "them", pcm: speak(V.priya, 8, 1) }, { channel: "me", pcm: speak(V.madhav, 8, 2) }], seen) } });
    const r = await api.enrollVoice({ seconds: 0.05 });
    assert.ok(r.ok, r.error);
    assert.strictEqual(seen.opts.callAudio, false); assert.ok(typeof seen.opts.onPcm === "function"); assert.ok(seen.finished);
    assert.ok(events.some(([e, d]) => e === "enrol-script" && /normal speaking voice/.test(d.text)), "a passage to read is shown");
    const states = events.filter(([e, d]) => e === "listen" && d.mode === "enrol").map(([, d]) => d.state);
    assert.strictEqual(states[0], "starting"); assert.strictEqual(states[states.length - 1], "stopped", states.join(","));
    assert.strictEqual(api.state().listening, null, "the mic is released");
    // the call side (Priya) was ignored: her voice is not 'you'
    const me = VP.loadOwner();
    assert.ok(VP.distance(VP.embed(VP.frames(speak(V.madhav, 4, 9))), me.print) < me.accept);
    assert.ok(VP.distance(VP.embed(VP.frames(speak(V.priya, 4, 9))), me.print) > me.accept);
  });

  await t("status and forget, by command", async () => {
    const api = appApi.createAppApi({ cap: {}, emit: () => {}, listenImpl: quiet });
    assert.ok(/^Yes — learned from \d+ s/.test((await api.command("do you know my voice?")).lines[0].text));
    assert.ok(/^Forgotten/.test((await api.command("forget my voice")).lines[0].text));
    assert.strictEqual(api.voiceStatus().enrolled, false);
    assert.ok(/^Not yet/.test((await api.command("voice status")).lines[0].text));
    assert.ok(/didn't have/.test((await api.command("forget my voice")).lines[0].text));
  });

  await t("too little speech is refused plainly; nothing saved", async () => {
    const api = appApi.createAppApi({ cap: {}, emit: () => {}, listenImpl: { ...quiet, rawCapture: recorder([{ channel: "me", pcm: speak(V.madhav, 4, 3) }]) } });
    const out = await api.command("teach Friday my voice");
    assert.ok(/Couldn't learn your voice: only \d+ s of speech/.test(out.lines[0].text), out.lines[0].text);
    assert.strictEqual(api.voiceStatus().enrolled, false);
  });

  await t("no recorder (web/CLI) → says so; busy recording a meeting → refuses", async () => {
    const api = appApi.createAppApi({ cap: {}, emit: () => {}, listenImpl: quiet });
    assert.ok(/needs the desktop app/.test((await api.enrollVoice({ seconds: 0 })).error));
    const busy = appApi.createAppApi({ cap: {}, emit: () => {}, listenImpl: { kind: "call", startContinuous(o) { setTimeout(() => o.onReady({ me: true }), 1); return { stop() {}, finish: async () => ({}), done: new Promise(() => {}) }; } } });
    busy.startMeeting({ title: "Busy", event: null });
    await assert.rejects(() => busy.enrollVoice({ seconds: 0 }), /already listening/);
    await busy.stopListening({ analyse: false });
  });

  try { fs.rmSync(TMP, { recursive: true, force: true }); } catch {}
  console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
