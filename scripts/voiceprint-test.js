// Speaker separation (src/desktop/voiceprint + callAudio): who said what in a
// meeting where everyone shares one microphone. Hermetic: voices are synthesised
// (pulse train at a speaking pitch, with intonation, through vowel formants scaled
// by vocal-tract length) — no Whisper, no model, no network.
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "friday-voice-"));
process.env.FRIDAY_DATA_DIR = TMP;
process.env.FRIDAY_VOICE_FILE = path.join(TMP, "voice", "owner.json");
const VP = require("../src/desktop/voiceprint");
const CA = require("../src/desktop/callAudio");

let pass = 0, fail = 0;
async function t(name, fn) { try { await fn(); pass++; console.log("PASS ", name); } catch (e) { fail++; console.log("FAIL ", name, "\n     ", String(e && e.stack || e).split("\n").slice(0, 3).join("\n      ")); } }

// ---- a tiny voice synthesiser ----
const SR = 16000;
const VOWELS = [[730, 1090, 2440], [270, 2290, 3010], [530, 1840, 2480], [570, 840, 2410], [300, 870, 2240], [660, 1720, 2410]];
function rng(seed) { let s = seed >>> 0 || 1; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }
// voice = { f0 (Hz), tract (formant scale: <1 longer/deeper, >1 shorter), breath (0..1), seed }
function speak(voice, seconds, seed = 1) {
  const r = rng(seed * 7919 + voice.seed);
  const n = Math.round(seconds * SR), out = new Float32Array(n);
  let phase = 0, i = 0;
  while (i < n) {
    const syl = Math.round(SR * (0.16 + r() * 0.14)); // one syllable
    const v = VOWELS[Math.floor(r() * VOWELS.length)].map((f) => f * voice.tract);
    const bw = [80, 110, 160];
    // 2-pole resonators per formant
    const st = v.map(() => [0, 0]);
    const coef = v.map((f, k) => { const rr = Math.exp(-Math.PI * bw[k] / SR); return [2 * rr * Math.cos(2 * Math.PI * f / SR), -rr * rr, 1 - rr]; });
    for (let j = 0; j < syl && i < n; j++, i++) {
      const tt = i / SR;
      const f0 = voice.f0 * (1 + 0.08 * Math.sin(2 * Math.PI * 0.7 * tt + voice.seed) + 0.02 * (r() - 0.5));
      phase += f0 / SR;
      let src = 0; if (phase >= 1) { phase -= 1; src = 1; }
      src += voice.breath * (r() - 0.5) * 0.3;
      let y = 0;
      for (let k = 0; k < 3; k++) { const [a1, a2, g] = coef[k]; const o = g * src + a1 * st[k][0] + a2 * st[k][1]; st[k][1] = st[k][0]; st[k][0] = o; y += o / (k + 1); }
      const env = Math.sin(Math.PI * j / syl); // syllable envelope
      out[i] = y * env;
    }
    i += Math.round(SR * r() * 0.03); // tiny gap between syllables
  }
  let peak = 0; for (const x of out) peak = Math.max(peak, Math.abs(x));
  const pcm = new Int16Array(n); for (let k = 0; k < n; k++) pcm[k] = Math.round((out[k] / (peak || 1)) * 9000);
  return pcm;
}
const silence = (s) => new Int16Array(Math.round(SR * s));
const cat = (...a) => { const o = new Int16Array(a.reduce((s, x) => s + x.length, 0)); let p = 0; for (const x of a) { o.set(x, p); p += x.length; } return o; };

const V = {
  madhav: { f0: 115, tract: 1.0, breath: 0.2, seed: 1 },
  priya: { f0: 215, tract: 1.17, breath: 0.35, seed: 2 },
  rahul: { f0: 140, tract: 0.9, breath: 0.1, seed: 3 },
  neha: { f0: 180, tract: 1.3, breath: 0.25, seed: 4 },
};
// a meeting: [speaker, seconds] with pauses between turns
function meeting(script, seed = 1) {
  const parts = []; const truth = []; let at = 0;
  script.forEach(([who, sec], k) => {
    const a = speak(V[who], sec, seed * 31 + k); parts.push(a); truth.push({ who, a: at, b: at + sec }); at += sec;
    const g = k % 2 ? 0.6 : 0.4; parts.push(silence(g)); at += g;
  });
  return { pcm: cat(...parts), truth };
}
const truthAt = (truth, mid) => (truth.find((q) => mid >= q.a - 0.2 && mid <= q.b + 0.3) || {}).who;

(async () => {
  await t("voiceprints: the same voice is close, different voices are far", () => {
    const p = (who, s) => VP.embed(VP.frames(speak(V[who], 4, s)));
    const same = VP.distance(p("priya", 1), p("priya", 2));
    const near = Math.min(VP.distance(p("madhav", 1), p("rahul", 1)), VP.distance(p("priya", 1), p("neha", 1)));
    assert.ok(same < 0.8, `same voice ${same.toFixed(2)}`);
    assert.ok(near > same * 1.6, `closest pair of different voices ${near.toFixed(2)} vs same ${same.toFixed(2)}`);
    assert.strictEqual(VP.embed(VP.frames(silence(3))), null, "silence has no voiceprint");
  });

  await t("turns: a 4-person conversation is cut where the speaker changes", () => {
    const { pcm, truth } = meeting([["priya", 3], ["madhav", 3.5], ["rahul", 3], ["neha", 3], ["priya", 2.5]]);
    const ts = VP.turns(pcm, SR);
    assert.ok(ts.length >= 5 && ts.length <= 7, `turns ${ts.length}`);
    // no turn straddles two people
    for (const x of ts) {
      const inside = truth.filter((q) => x.startSec < q.b - 0.3 && x.endSec > q.a + 0.3);
      assert.ok(inside.length <= 1, `turn ${x.startSec.toFixed(1)}-${x.endSec.toFixed(1)} spans ${inside.map((q) => q.who)}`);
    }
  });

  let owner;
  await t("enrolment: 15 s of your voice is learned; 5 s is refused", () => {
    const short = VP.enroll([speak(V.madhav, 5, 9)]);
    assert.ok(!short.ok && /talk for about 20 seconds/.test(short.error));
    const r = VP.enroll([cat(speak(V.madhav, 8, 10), silence(0.5), speak(V.madhav, 8, 11))]);
    assert.ok(r.ok, r.error); owner = r.profile;
    assert.ok(fs.existsSync(process.env.FRIDAY_VOICE_FILE) && VP.loadOwner().print);
  });

  await t("diarizer: only YOUR voice is you; each other person gets one stable label", () => {
    const script = [["priya", 3], ["madhav", 3], ["rahul", 3], ["neha", 3], ["priya", 3], ["rahul", 2.5], ["madhav", 3], ["neha", 3]];
    const { pcm, truth } = meeting(script, 3);
    const dz = VP.createDiarizer({ owner, meName: "Madhav" });
    const items = VP.turns(pcm, SR).map((x) => ({ x, print: x.print, who: dz.assign(x.print) }));
    const done = dz.finalize(items);
    const byWho = {};
    for (const it of done) { const w = truthAt(truth, (it.x.startSec + it.x.endSec) / 2); if (!w) continue; (byWho[w] = byWho[w] || new Set()).add(it.who.isMe ? "ME" : dz.resolve(it.who.key)); }
    assert.deepStrictEqual([...byWho.madhav], ["ME"], "Madhav = me, every time");
    for (const w of ["priya", "rahul", "neha"]) { assert.strictEqual(byWho[w].size, 1, `${w} got ${[...byWho[w]]}`); assert.ok(!byWho[w].has("ME"), `${w} labelled as me`); }
    const keys = ["priya", "rahul", "neha"].map((w) => [...byWho[w]][0]);
    assert.strictEqual(new Set(keys).size, 3, "three different people, three labels");
  });

  await t("diarizer: with no enrolled voice nobody is 'you' (the old bug: everyone was you)", () => {
    const { pcm } = meeting([["madhav", 3], ["priya", 3], ["rahul", 3]], 5);
    const dz = VP.createDiarizer({ owner: null, meName: "Madhav" });
    const out = VP.turns(pcm, SR).map((x) => dz.assign(x.print));
    assert.ok(out.every((w) => !w.isMe), JSON.stringify(out));
    assert.ok(new Set(out.map((w) => w.key)).size >= 3);
  });

  await t("introductions name that one voice; a name used twice joins two groups; 'me' can't be taken", () => {
    const dz = VP.createDiarizer({ owner: null, meName: "Madhav" });
    const a = dz.assign(VP.embed(VP.frames(speak(V.priya, 4, 1))));
    const b = dz.assign(VP.embed(VP.frames(speak(V.rahul, 4, 1))));
    assert.ok(dz.introduce(a.key, "Priya").ok);
    assert.strictEqual(dz.labelOf(a.key), "Priya"); assert.strictEqual(dz.labelOf(b.key), "Speaker B");
    assert.ok(dz.introduce(a.key, "Someone").error, "a named speaker keeps the name");
    assert.ok(dz.introduce("me", "Rahul").error, "you can't be renamed by someone's introduction");
    // the same voice later still gets the name
    assert.strictEqual(dz.assign(VP.embed(VP.frames(speak(V.priya, 4, 7)))).label, "Priya");
    // one person split into two groups (a very strict diarizer): naming both the same joins them
    const strict = VP.createDiarizer({ owner: null, join: 0.05 });
    const p1 = strict.assign(VP.embed(VP.frames(speak(V.priya, 4, 1)))), p2 = strict.assign(VP.embed(VP.frames(speak(V.priya, 4, 2))));
    assert.notStrictEqual(p1.key, p2.key, "split on purpose");
    strict.rename(p1.label, "Priya");
    const j = strict.rename(p2.label, "Priya");
    assert.ok(j.joined, JSON.stringify(j));
    assert.strictEqual(strict.speakers().length, 1);
    assert.strictEqual(strict.labelOf(p2.key), "Priya", "old key still resolves");
  });

  await t("a WAV recording: 16-bit PCM read at any rate (stereo averaged, resampled to 16 kHz); learn your voice from it", () => {
    const writeWav = (file, pcm, sr, ch) => {
      const n = Math.floor(pcm.length * sr / SR), b = Buffer.alloc(44 + n * 2 * ch);
      b.write("RIFF", 0); b.writeUInt32LE(36 + n * 2 * ch, 4); b.write("WAVE", 8); b.write("fmt ", 12); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(ch, 22);
      b.writeUInt32LE(sr, 24); b.writeUInt32LE(sr * 2 * ch, 28); b.writeUInt16LE(2 * ch, 32); b.writeUInt16LE(16, 34); b.write("data", 36); b.writeUInt32LE(n * 2 * ch, 40);
      for (let i = 0; i < n; i++) { const v = pcm[Math.min(pcm.length - 1, Math.floor(i * SR / sr))]; for (let c = 0; c < ch; c++) b.writeInt16LE(v, 44 + (i * ch + c) * 2); }
      fs.writeFileSync(file, b);
    };
    const voice = cat(speak(V.madhav, 8, 21), silence(0.5), speak(V.madhav, 8, 22));
    const f1 = path.join(TMP, "me-44k-stereo.wav"); writeWav(f1, voice, 44100, 2);
    const back = VP.readWav(f1);
    assert.ok(Math.abs(back.length - voice.length) < 20, `length ${back.length} vs ${voice.length}`);
    const vf = path.join(TMP, "voice2.json");
    const r = VP.enrollFile(f1, { file: vf });
    assert.ok(r.ok, r.error);
    assert.ok(VP.distance(VP.embed(VP.frames(speak(V.madhav, 4, 23))), r.profile.print) < r.profile.accept, "the resampled recording still sounds like you");
    fs.writeFileSync(path.join(TMP, "x.wav"), "not a wav");
    assert.throws(() => VP.readWav(path.join(TMP, "x.wav")), /not a WAV/);
  });

  await t("long meetings: a noisy room can't spawn endless speakers (cap); a minute of audio is fast", () => {
    const dz = VP.createDiarizer({ owner: null, maxSpeakers: 3 });
    const vs = [V.madhav, V.priya, V.rahul, V.neha, { f0: 260, tract: 1.4, breath: 0.4, seed: 9 }];
    for (const v of vs) dz.assign(VP.embed(VP.frames(speak(v, 3, 1))));
    assert.ok(dz.speakers().length <= 3, `${dz.speakers().length} speakers`);
    const minute = cat(...Array.from({ length: 12 }, (_, k) => cat(speak(vs[k % 4], 4.5, k), silence(0.5))));
    const t0 = Date.now(); const ts = VP.turns(minute, SR); const ms = Date.now() - t0;
    assert.ok(ts.length >= 8, `turns ${ts.length}`);
    assert.ok(ms < 8000, `60 s of audio took ${ms} ms`); // ~1.5 s on a laptop; generous for slow CI
  });

  await t("callAudio: a chunk too short to fingerprint is 'Room', never you; a short reply still gets its voice", async () => {
    const lines = [];
    const tx = CA.createCallTranscriber({ dir: path.join(TMP, "short"), meName: "Madhav", owner, onText: (text, spk) => lines.push(spk),
      transcribe: async () => "uh huh", transcribeSegments: async () => [{ t0: 0, t1: 1.2, text: "Yes, I can do that." }] });
    // a 1 s chunk with only 0.25 s of sound: long enough to transcribe, too little to fingerprint
    const blip = new Int16Array(SR); for (let i = 0; i < SR * 0.25; i++) blip[i] = i % 40 < 20 ? 7000 : -7000;
    const t0 = Date.now();
    assert.ok(tx.addChunk({ channel: "me", pcm: blip, sampleRate: SR, start: t0, end: t0 + 1000 }) !== false, "not skipped as silence");
    tx.addChunk({ channel: "me", pcm: cat(speak(V.priya, 1.2, 4), silence(0.2)), sampleRate: SR, start: t0 + 2000, end: t0 + 3400 });
    await tx.finish({ maxWaitMs: 20000 });
    assert.strictEqual(lines[0], "Room", JSON.stringify(lines));
    assert.ok(lines[1] && lines[1] !== "Madhav" && lines[1] !== "Room", JSON.stringify(lines));
  });

  await t("whisper segments are matched to who was speaking", () => {
    const segs = VP.parseSegments("[00:00:00.000 --> 00:00:02.500]   I'll send the deck by Friday.\n[00:00:03.000 --> 00:00:05.000]  Can you share the contract?\n[00:00:05.000 --> 00:00:06.000]  Before Monday.\n");
    assert.strictEqual(segs.length, 3); assert.strictEqual(segs[1].t0, 3);
    const lines = VP.attribute(segs, [{ startSec: 0, endSec: 2.7, who: { key: "me", label: "Madhav", isMe: true } }, { startSec: 2.9, endSec: 6.2, who: { key: "s1", label: "Priya" } }]);
    assert.deepStrictEqual(lines.map((l) => [l.who.label, l.text]), [["Madhav", "I'll send the deck by Friday."], ["Priya", "Can you share the contract? Before Monday."]]);
  });

  await t("callAudio end to end: one room mic, three people → three names in the transcript, only you as you", async () => {
    const { pcm, truth } = meeting([["madhav", 3], ["priya", 3], ["rahul", 3], ["priya", 2.5]], 11);
    const lines = [];
    // fake whisper: one segment per true turn, with timestamps — like whisper without -nt
    const say = { madhav: "I will send the pricing deck by Friday.", priya: "Hi, I'm Priya. Can you share the vendor contract?", rahul: "I'll book the venue next week." };
    const tx = CA.createCallTranscriber({
      dir: path.join(TMP, "call"), meName: "Madhav", owner, onText: (text, spk) => lines.push([spk, text]),
      transcribe: async () => { throw new Error("not used"); },
      transcribeSegments: async () => truth.map((q) => ({ t0: q.a, t1: q.b, text: say[q.who] })),
    });
    tx.addChunk({ channel: "me", pcm, sampleRate: SR, start: 0, end: pcm.length / SR * 1000 });
    const r = await tx.finish({ maxWaitMs: 20000 });
    const fin = r.lines.map((l) => l.speaker);
    assert.strictEqual(fin.length, 4, JSON.stringify(r.lines));
    assert.strictEqual(fin[0], "Madhav");
    assert.strictEqual(fin[1], "Priya", "Priya's introduction named her voice");
    assert.ok(/^Speaker [A-Z]$/.test(fin[2]), `Rahul is an unnamed other speaker, got ${fin[2]}`);
    assert.strictEqual(fin[3], "Priya", "Priya again, recognised by voice");
    assert.ok(!r.lines.slice(1).some((l) => l.isMe), "nobody else is you");
    assert.strictEqual(r.speakers.knowsYourVoice, true);
  });

  await t("callAudio: no enrolled voice → room lines are never labelled as you; 'Speaker A was me' learns your voice", async () => {
    try { fs.unlinkSync(process.env.FRIDAY_VOICE_FILE); } catch {}
    const { pcm, truth } = meeting([["madhav", 9], ["priya", 3], ["madhav", 9]], 13);
    const states = [];
    const tx = CA.createCallTranscriber({ dir: path.join(TMP, "call2"), meName: "Madhav", owner: null, onText: () => {}, onState: (s) => states.push(s), transcribeSegments: async () => truth.map((q) => ({ t0: q.a, t1: q.b, text: q.who + " talking" })) });
    tx.addChunk({ channel: "me", pcm, sampleRate: SR, start: 0, end: 1 });
    const r = await tx.finish({ maxWaitMs: 20000 });
    assert.ok(r.lines.every((l) => !l.isMe && l.speaker !== "Madhav"), JSON.stringify(r.lines));
    assert.ok(states.some((s) => s.voice === "not-enrolled"), "the user is told to teach Friday their voice");
    const mine = r.lines[0].speaker;
    const c = tx.claimAsMe(mine);
    assert.ok(c.ok && c.learn.ok, JSON.stringify(c));
    assert.ok(VP.loadOwner(), "owner voice saved for the next meeting");
    const after = tx.final().lines;
    assert.deepStrictEqual(after.map((l) => l.speaker === "Madhav"), [true, false, true], JSON.stringify(after));
  });

  await t("app: 'Speaker B is Priya' relabels the saved transcript (line prefixes only)", async () => {
    process.env.FRIDAY_ME_NAME = "Madhav";
    const appApi = require("../src/friday/appApi");
    let o; const listen = { kind: "call", startContinuous(x) { o = x; setTimeout(() => x.onReady({ me: true }), 1); return { stop() {}, finish: async () => ({ lines: [{ speaker: "Speaker B", text: "Speaker B here, I'll send it." }, { speaker: "Madhav", text: "Thanks." }], speakers: { room: [], call: [] } }), done: new Promise(() => {}), rename: () => ({ ok: true, from: "Speaker B", to: "Priya" }) }; } };
    const api = appApi.createAppApi({ cap: {}, emit: () => {}, listenImpl: listen });
    const { file } = api.startMeeting({ title: "Speakers" });
    o.onText("placeholder", "Speaker B", { channel: "me" });
    await api.stopListening({ analyse: false });
    assert.strictEqual(fs.readFileSync(file, "utf8"), "Speaker B: Speaker B here, I'll send it.\nMadhav: Thanks.\n", "final labels written");
    const out = await api.command("Speaker B is Priya");
    assert.ok(/Priya/.test(out.lines[0].text), JSON.stringify(out));
    assert.strictEqual(fs.readFileSync(file, "utf8"), "Priya: Speaker B here, I'll send it.\nMadhav: Thanks.\n");
  });

  try { fs.rmSync(TMP, { recursive: true, force: true }); } catch {}
  console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
