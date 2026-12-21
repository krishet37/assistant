// Both sides of a call → one transcript with speaker labels.
//
// The app records two streams (src: ui/audio-capture.*):
//   "me"   — your microphone
//   "them" — what the PC is playing (the Teams/Zoom/Meet call), via Windows loopback
// Each stream arrives as silence-aware chunks of 16 kHz mono PCM. This module:
//   • turns a chunk into a WAV file and transcribes it with whisper.cpp
//   • tells VOICES apart (src/desktop/voiceprint): in a room, the one microphone
//     hears everyone — only audio that sounds like YOUR enrolled voice is labelled
//     you; the others are "Speaker A/B/…", people on the call "Caller A/B/…".
//     An introduction ("I'm Dana") names that speaker only, never a whole channel.
//     At Stop every line is re-judged against the finished voice profiles.
//     (FRIDAY_DIARIZE=0 turns this off and restores "<your name>:" / "Them:".)
//   • drops your mic's copy of the call when you're on speakers (the mic hears
//     the call too — an echo line that matches what "them" said is removed)
//   • keeps everything in time order, one chunk at a time, so a slow PC queues
//     instead of losing audio
// Audio files are deleted after transcription unless FRIDAY_KEEP_AUDIO=1.

const fs = require("fs");
const path = require("path");

// 16-bit PCM mono -> WAV file bytes.
function wav(int16, sampleRate = 16000) {
  const data = Buffer.from(int16.buffer, int16.byteOffset, int16.byteLength);
  const h = Buffer.alloc(44);
  h.write("RIFF", 0); h.writeUInt32LE(36 + data.length, 4); h.write("WAVE", 8);
  h.write("fmt ", 12); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22);
  h.writeUInt32LE(sampleRate, 24); h.writeUInt32LE(sampleRate * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34);
  h.write("data", 36); h.writeUInt32LE(data.length, 40);
  return Buffer.concat([h, data]);
}

function rms(int16) {
  let s = 0;
  for (let i = 0; i < int16.length; i++) s += (int16[i] / 32768) ** 2;
  return Math.sqrt(s / Math.max(1, int16.length));
}

const words = (s) => new Set(String(s).toLowerCase().match(/[\p{L}\p{N}]+/gu) || []);
// How much of the shorter line is in the longer one. Lines under 4 words never
// count as an echo — "Yes", "Okay sure" are real replies, not the call leaking in.
function overlap(a, b) {
  const A = words(a), B = words(b);
  if (Math.min(A.size, B.size) < 4) return 0;
  let n = 0; for (const w of A) if (B.has(w)) n++;
  return n / Math.min(A.size, B.size);
}

// Merger: holds each transcribed line briefly so a mic line can be compared
// with the call audio from the same moment before it's committed.
function createMerger({ commit, holdMs = 12000, now = () => Date.now() }) {
  const pending = []; // { speaker, channel, text, start, end, ready }
  function add(line) {
    if (!line.text) return;
    if (line.channel === "me") {
      const echo = pending.concat(recent).some((x) => x.channel === "them" && Math.abs(x.start - line.start) < 35000 && overlap(x.text, line.text) >= 0.6);
      if (echo) return;
    } else {
      for (let i = pending.length - 1; i >= 0; i--) {
        const x = pending[i];
        if (x.channel === "me" && Math.abs(x.start - line.start) < 35000 && overlap(x.text, line.text) >= 0.6) pending.splice(i, 1);
      }
    }
    pending.push({ ...line, ready: now() + holdMs });
    pending.sort((a, b) => a.start - b.start);
    flush(false);
  }
  const recent = [];
  function flush(all) {
    while (pending.length && (all || pending[0].ready <= now())) {
      const x = pending.shift();
      recent.push(x); if (recent.length > 20) recent.shift();
      commit(x);
    }
  }
  return { add, flush: () => flush(true), tick: () => flush(false), size: () => pending.length };
}

// "Myself Alex", "I am Alex", "my name is Alex", "this is Morgan",
// "main Alex hoon", "mera naam Alex hai" -> "Alex". Labels follow the
// audio channel (this PC's mic vs the call), so when someone introduces
// themselves, that name is used for their channel from then on.
const NOT_NAMES = new Set(("going here back sure fine okay ok sorry not just also there calling speaking ready good done new the a on in at with from trying working friday " +
  "monday tuesday wednesday thursday saturday sunday january february march april may june july august september october november december today tomorrow").split(" "));
function selfIntro(text) {
  const t = String(text || "");
  const pats = [
    /\b(?:[Mm]yself|[Mm]y name is|[Mm]y name's|I am|I'm|[Tt]his is|[Tt]his side|[Hh]ere is)\s+([A-Z][a-z]{2,15})\b/,
    /\bmain\s+([A-Z][a-z]{2,15})\s+(?:hoon|hun|hu|bol raha|bol rahi)/i,
    /\bmera naam\s+([A-Za-z]{3,15})\s+(?:hai|he)/i,
  ];
  for (const re of pats) {
    const m = t.match(re);
    if (m && !NOT_NAMES.has(m[1].toLowerCase())) return m[1][0].toUpperCase() + m[1].slice(1);
  }
  return null;
}

// The live pipeline used by the app while a meeting is recorded.
function createCallTranscriber({ dir, onText, onState = () => {}, meName = "Me", transcribe = null, transcribeSegments = null, cancel = () => require("./whisper").cancelAll(), keepAudio = process.env.FRIDAY_KEEP_AUDIO === "1", minRms = 0.006, diarize = process.env.FRIDAY_DIARIZE !== "0", owner = undefined }) {
  fs.mkdirSync(dir, { recursive: true });
  const queue = [];
  const names = { me: meName, them: "Them" };
  // a caller that supplies only transcribe() gets whole-chunk segments (voices still judged per turn)
  if (!transcribeSegments) transcribeSegments = transcribe ? async (f) => { const tx = await transcribe(f); return tx ? [{ t0: 0, t1: 1e9, text: tx }] : []; } : require("./whisper").transcribeSegments;
  if (!transcribe) transcribe = require("./whisper").transcribeWav;
  const VP = require("./voiceprint");
  const me = owner === undefined ? VP.loadOwner() : owner;
  // people Friday already knows by voice (named in earlier meetings) auto-label by name
  const roster = (() => { try { return require("./voiceRoster").known(); } catch { return []; } })();
  // the room (mic) and the call (loopback) are separate groups of people
  const dz = { me: VP.createDiarizer({ owner: me, meName, prefix: "Speaker", known: roster }), them: VP.createDiarizer({ owner: null, meName, prefix: "Caller", known: roster }) };
  const said = []; // every committed line with its voice, for the final re-label
  if (diarize && !me) setTimeout(() => onState({ voice: "not-enrolled", message: "Friday doesn't know your voice yet — everyone on the mic is labelled Speaker A, B… (say 'teach Friday my voice' once)" }), 0);
  let busy = false, stopped = false, cancelled = false, seq = 0, failures = 0, dropped = 0;
  const merger = createMerger({ commit: (x) => { said.push(x); onText(x.text, x.speaker, x); } });
  const ticker = setInterval(() => merger.tick(), 2000);

  async function work() {
    if (busy) return;
    busy = true;
    while (queue.length && !cancelled) {
      const job = queue.shift();
      onState({ queued: queue.length });
      try {
        if (diarize && job.turns && job.turns.length) {
          const segs = await transcribeSegments(job.file);
          failures = 0;
          for (const l of VP.attribute(segs, job.turns)) {
            const who = l.who || { key: job.channel, label: names[job.channel], isMe: job.channel === "me" && !!me };
            const intro = selfIntro(l.text);
            if (intro && !who.isMe) dz[job.channel].introduce(who.key, intro);
            const turn = job.turns.find((t) => t.who === l.who);
            merger.add({ channel: job.channel, key: who.key, isMe: !!who.isMe, speaker: who.isMe ? meName : dz[job.channel].labelOf(who.key), text: l.text, start: job.start + l.t0 * 1000, end: job.start + l.t1 * 1000, print: turn ? turn.print : null });
          }
          continue;
        }
        const text = await transcribe(job.file);
        failures = 0;
        if (text) {
          // fallback (voices off, or too little speech to judge): label by channel.
          // With voices on, an introduction never renames the whole mic — that's how
          // one "I'm Morgan" used to turn everyone in the room, you included, into Morgan.
          const intro = selfIntro(text);
          if (intro && !(diarize && job.channel === "me")) names[job.channel] = intro;
          // with voices on, the mic is never assumed to be you: no voiceprint → "Room"
          const label = diarize && job.channel === "me" ? "Room" : names[job.channel];
          merger.add({ channel: job.channel, speaker: label, isMe: !diarize && job.channel === "me", text, start: job.start, end: job.end });
        }
      } catch (e) {
        failures++;
        onState({ error: e.message });
      } finally {
        if (!keepAudio) { try { fs.unlinkSync(job.file); } catch {} }
      }
    }
    busy = false;
  }

  const api = {
    // chunk = { channel: "me"|"them", pcm: Int16Array, sampleRate, start, end }
    addChunk(chunk) {
      if (stopped) return false;
      const pcm = chunk.pcm instanceof Int16Array ? chunk.pcm : new Int16Array(chunk.pcm);
      if (pcm.length < (chunk.sampleRate || 16000) * 0.8 || rms(pcm) < minRms) return false; // silence: skip (whisper invents text on silence)
      const file = path.join(dir, `${String(++seq).padStart(5, "0")}-${chunk.channel}.wav`);
      fs.writeFileSync(file, wav(pcm, chunk.sampleRate || 16000));
      let turns = null;
      if (diarize) {
        try {
          const sr = chunk.sampleRate || 16000;
          let ts = VP.turns(pcm, sr);
          // a short chunk ("Yes.") may be too brief to split, but still has a voice
          if (!ts.length) { const p = VP.embed(VP.frames(pcm, sr)); if (p) ts = [{ startSec: 0, endSec: pcm.length / sr, print: p }]; }
          turns = ts.map((t) => ({ ...t, who: dz[chunk.channel === "them" ? "them" : "me"].assign(t.print) }));
        } catch { turns = null; }
      }
      queue.push({ file, channel: chunk.channel, start: chunk.start || Date.now(), end: chunk.end || Date.now(), turns });
      work();
      return true;
    },
    // Stop taking audio, finish what's queued (for at most maxWaitMs — a slow
    // PC must never leave Stop hanging), commit every line.
    async finish({ maxWaitMs = Number(process.env.FRIDAY_WHISPER_FINISH_MS) || 90000, onProgress = () => {} } = {}) {
      stopped = true;
      const until = Date.now() + maxWaitMs;
      while ((busy || queue.length) && Date.now() < until) { onProgress({ left: queue.length + (busy ? 1 : 0) }); await new Promise((r) => setTimeout(r, 250)); }
      if (busy || queue.length) api.cancel();
      while (busy) await new Promise((r) => setTimeout(r, 50));
      clearInterval(ticker);
      merger.flush();
      return { failures, dropped, ...api.final() };
    },
    // Stop at once: drop what's still waiting and kill a running transcription.
    cancel() {
      stopped = true; cancelled = true;
      for (const j of queue.splice(0)) { dropped++; if (!keepAudio) { try { fs.unlinkSync(j.file); } catch {} } }
      try { cancel(); } catch {}
    },
    pending: () => queue.length + merger.size(),
    // who was in the meeting: { room: [...], call: [...] } with labels and turn counts
    speakers: () => ({ room: dz.me.speakers(), call: dz.them.speakers(), knowsYourVoice: !!me }),
    // "Speaker B is Dana" — during or after the meeting; the same name twice joins them
    rename(from, to) { const a = dz.me.rename(from, to); if (!a.error) return a; const b = dz.them.rename(from, to); return b.error ? a : b; },
    // "Speaker B was me": the lines become yours and your voice is learned for next time
    claimAsMe(label) {
      for (const ch of ["me", "them"]) {
        const s = dz[ch].speakers().find((x) => x.label.toLowerCase() === String(label).toLowerCase());
        if (!s) continue;
        const print = dz[ch].printOf(s.key);
        for (const x of said) if (x.channel === ch && dz[ch].resolve(x.key) === s.key) { x.key = "me"; x.isMe = true; x.speaker = meName; x.print = null; }
        return { ok: true, label: s.label, learn: VP.saveOwnerPrint(print) };
      }
      return { ok: false, error: `no speaker called "${label}" in this meeting` };
    },
    // Remember a named speaker's voice, so later meetings recognise them by name.
    rememberSpeaker(label, name) {
      for (const ch of ["me", "them"]) {
        const s = dz[ch].speakers().find((x) => x.label.toLowerCase() === String(label).toLowerCase());
        if (!s) continue;
        // don't poison the roster from one short burst (or a shaky early print);
        // a reliable voiceprint needs a couple of real turns.
        if ((s.turns || 0) < 2) return { ok: false, error: "not enough from this speaker yet to recognise them reliably — name them again next time" };
        const r = require("./voiceRoster").remember(name, dz[ch].printOf(s.key));
        if (r.ok && s.label.toLowerCase() !== String(name).toLowerCase()) dz[ch].rename(s.key, name);
        return r;
      }
      return { ok: false, error: `no speaker called "${label}" in this meeting` };
    },
    // the transcript re-judged against the finished voice profiles, with current names
    final() {
      if (!diarize) return { lines: said.map((x) => ({ speaker: x.speaker, text: x.text, start: x.start })) };
      const out = said.map((x) => ({ ...x }));
      for (const ch of ["me", "them"]) {
        const idx = out.map((x, i) => [x, i]).filter(([x]) => x.channel === ch && x.print);
        const re = dz[ch].finalize(idx.map(([x]) => ({ print: x.print, who: { key: x.key, isMe: x.isMe } })));
        idx.forEach(([, i], k) => { const w = re[k].who; out[i].key = w.key; out[i].isMe = !!w.isMe; });
        for (const x of out) if (x.channel === ch && x.key) x.speaker = x.isMe ? meName : dz[ch].labelOf(x.key);
      }
      return { lines: out.map((x) => ({ speaker: x.speaker, text: x.text, start: x.start, isMe: !!x.isMe })), speakers: api.speakers() };
    },
  };
  return api;
}

module.exports = { wav, rms, overlap, createMerger, createCallTranscriber, selfIntro };
