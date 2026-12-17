// BUG 2 (transparency): when a meeting can't tell voices apart — because the call
// recorder + Whisper aren't in use (listenImpl.kind !== "call") — Friday should say
// so once, up front, and mark the meeting non-diarizing, instead of silently
// producing an unlabelled transcript and leaving the user wondering. Hermetic.
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "friday-diar-"));
process.env.FRIDAY_DATA_DIR = TMP;
process.env.FRIDAY_ME_NAME = "Madhav";
delete process.env.FRIDAY_DIARIZE;
const appApi = require("../src/friday/appApi");

const stub = (kind) => ({ kind, startContinuous(o) { setTimeout(() => o.onReady && o.onReady({ me: true }), 1); return { stop() {}, finish: async () => ({}), done: new Promise(() => {}) }; } });

let pass = 0, fail = 0;
async function t(name, fn) { try { await fn(); pass++; } catch (e) { fail++; console.log("FAIL ", name, "\n      ", String((e && e.message) || e).split("\n")[0]); } }

(async () => {
  await t("no call recorder (dictation only) → one clear 'can't tell voices apart' note + diarizing:false", async () => {
    const events = [];
    const api = appApi.createAppApi({ cap: {}, emit: (e, d) => events.push([e, d]), listenImpl: stub("sapi") });
    api.startMeeting({ title: "Standup", event: null });
    const start = events.find(([e, d]) => e === "listen" && d.state === "starting" && d.mode === "meeting");
    assert.ok(start, "a meeting start event was emitted");
    assert.strictEqual(start[1].diarizing, false);
    const notes = events.filter(([e, d]) => e === "meta" && /tell voices apart|speaker separation/i.test(d.text || ""));
    assert.strictEqual(notes.length, 1, "exactly one heads-up note");
    await api.stopListening({ analyse: false });
  });

  await t("call recorder present → no note, diarizing:true", async () => {
    const events = [];
    const api = appApi.createAppApi({ cap: {}, emit: (e, d) => events.push([e, d]), listenImpl: stub("call") });
    api.startMeeting({ title: "Review", event: null });
    const start = events.find(([e, d]) => e === "listen" && d.state === "starting" && d.mode === "meeting");
    assert.strictEqual(start[1].diarizing, true);
    assert.ok(!events.some(([e, d]) => e === "meta" && /tell voices apart/i.test(d.text || "")), "no heads-up note when voices can be told apart");
    await api.stopListening({ analyse: false });
  });

  await t("FRIDAY_DIARIZE=0 forces non-diarizing even with the call recorder", async () => {
    process.env.FRIDAY_DIARIZE = "0";
    const events = [];
    const api = appApi.createAppApi({ cap: {}, emit: (e, d) => events.push([e, d]), listenImpl: stub("call") });
    api.startMeeting({ title: "Sync", event: null });
    const start = events.find(([e, d]) => e === "listen" && d.state === "starting" && d.mode === "meeting");
    assert.strictEqual(start[1].diarizing, false);
    await api.stopListening({ analyse: false });
    delete process.env.FRIDAY_DIARIZE;
  });

  try { fs.rmSync(TMP, { recursive: true, force: true }); } catch {}
  console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
