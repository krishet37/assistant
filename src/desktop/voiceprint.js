// WHO IS SPEAKING — local speaker separation for meetings, no cloud, no model download.
//
// Friday used to treat everything the microphone heard as "me". In a room with
// five people on one mic that made every line yours, so "who owes what to whom"
// was lost. This module tells voices apart from the audio itself:
//   • a VOICEPRINT per stretch of speech: MFCCs (the shape of the voice), their
//     spread, spectral tilt and the speaker's pitch — computed in plain JS
//   • TURNS: a chunk is split at pauses and where the voice changes, so an
//     interruption inside one chunk becomes two speakers
//   • YOUR voice: "teach Friday my voice" (about 20 s of you talking) is stored
//     locally (data/voice/owner.json); only audio that matches it is labelled you
//   • everyone else is grouped as Speaker A, B, C… across the whole meeting; a
//     self-introduction names THAT speaker only ("I'm Dana" → Speaker B = Dana),
//     and you can rename afterwards ("Speaker B is Morgan")
//   • without an enrolled voice Friday says so and does NOT call anyone "me"
// Other people's voices are never saved: their voiceprints live only for one meeting.

const fs = require("fs");
const path = require("path");

// ---------- signal → features ----------
function fft(re, im) { // in-place radix-2
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) { let bit = n >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit; if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; } }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len, wr = Math.cos(ang), wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) { let cr = 1, ci = 0; for (let k = 0; k < len / 2; k++) { const a = i + k, b = a + len / 2; const tr = re[b] * cr - im[b] * ci, ti = re[b] * ci + im[b] * cr; re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti; const nr = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = nr; } }
  }
}
const mel = (f) => 2595 * Math.log10(1 + f / 700), imel = (m) => 700 * (10 ** (m / 2595) - 1);
const BANKS = new Map();
function melBank(sr, nfft, nb = 26, lo = 80, hi = 7600) {
  const key = `${sr}|${nfft}|${nb}`; if (BANKS.has(key)) return BANKS.get(key);
  const pts = Array.from({ length: nb + 2 }, (_, i) => imel(mel(lo) + (i * (mel(Math.min(hi, sr / 2)) - mel(lo))) / (nb + 1))).map((f) => Math.floor(((nfft + 1) * f) / sr));
  const bank = []; for (let b = 1; b <= nb; b++) { const w = new Float32Array(nfft / 2 + 1); for (let k = pts[b - 1]; k < pts[b]; k++) w[k] = (k - pts[b - 1]) / Math.max(1, pts[b] - pts[b - 1]); for (let k = pts[b]; k <= pts[b + 1]; k++) w[k] = (pts[b + 1] - k) / Math.max(1, pts[b + 1] - pts[b]); bank.push(w); }
  BANKS.set(key, bank); return bank;
}
const NC = 13;
// frames: [{ e (energy), mfcc[1..12], pitch (Hz or 0), tilt }]
function frames(pcm, sr = 16000) {
  const x = pcm instanceof Float32Array ? pcm : Float32Array.from(pcm, (v) => v / 32768);
  const win = Math.round(sr * 0.025), hop = Math.round(sr * 0.01), nfft = 512;
  const bank = melBank(sr, nfft), ham = Float32Array.from({ length: win }, (_, i) => 0.54 - 0.46 * Math.cos((2 * Math.PI * i) / (win - 1)));
  const out = [];
  for (let s = 0; s + win <= x.length; s += hop) {
    const re = new Float64Array(nfft), im = new Float64Array(nfft); let e = 0;
    for (let i = 0; i < win; i++) { const v = x[s + i] - (i ? 0.97 * x[s + i - 1] : 0); re[i] = v * ham[i]; e += x[s + i] * x[s + i]; }
    fft(re, im);
    const pw = new Float64Array(nfft / 2 + 1); for (let k = 0; k <= nfft / 2; k++) pw[k] = (re[k] * re[k] + im[k] * im[k]) / nfft;
    const lm = bank.map((w) => { let a = 0; for (let k = 0; k < w.length; k++) a += w[k] * pw[k]; return Math.log(a + 1e-10); });
    const c = []; for (let n = 1; n < NC; n++) { let a = 0; for (let m = 0; m < lm.length; m++) a += lm[m] * Math.cos((Math.PI * n * (m + 0.5)) / lm.length); c.push(a); }
    let lo = 0, hi = 0; for (let k = 1; k <= nfft / 2; k++) (k < (1000 * nfft) / sr ? (lo += pw[k]) : (hi += pw[k]));
    out.push({ e: Math.sqrt(e / win), mfcc: c, tilt: Math.log((hi + 1e-10) / (lo + 1e-10)), pitch: 0, start: s });
  }
  // pitch on voiced frames: autocorrelation 70–400 Hz over a 40 ms window
  const pw = Math.round(sr * 0.04), minL = Math.floor(sr / 400), maxL = Math.ceil(sr / 70);
  const thr = speechThreshold(out);
  for (const f of out) {
    if (f.e < thr || f.start + pw + maxL > x.length) continue;
    let e0 = 0; for (let i = 0; i < pw; i++) e0 += x[f.start + i] * x[f.start + i];
    const rs = new Float32Array(maxL + 1); let best = 0;
    for (let l = minL; l <= maxL; l++) { let a = 0, el = 0; for (let i = 0; i < pw; i++) { a += x[f.start + i] * x[f.start + i + l]; el += x[f.start + i + l] * x[f.start + i + l]; } rs[l] = a / Math.sqrt(e0 * el + 1e-12); if (rs[l] > best) best = rs[l]; }
    // octave errors: a voice at 200 Hz also correlates at 100 Hz (every 2nd period). Take
    // the SHORTEST lag that is a local peak nearly as strong as the best one.
    let bl = 0; for (let l = minL + 1; l < maxL; l++) if (rs[l] >= 0.85 * best && rs[l] >= rs[l - 1] && rs[l] >= rs[l + 1]) { bl = l; break; }
    if (best > 0.5 && bl) f.pitch = sr / bl;
  }
  return out;
}
function speechThreshold(fr) { if (!fr.length) return 1; const es = fr.map((f) => f.e).sort((a, b) => a - b); const floor = es[Math.floor(es.length * 0.1)], peak = es[Math.floor(es.length * 0.95)]; return Math.max(0.004, floor + (peak - floor) * 0.15); }

// a voiceprint from frames: mean + spread of MFCCs, tilt, log-pitch
function embed(fr) {
  const thr = speechThreshold(fr); const sp = fr.filter((f) => f.e >= thr);
  if (sp.length < 30) return null; // < ~0.3 s of speech: too little to judge
  const D = NC - 1, mu = new Array(D).fill(0), sd = new Array(D).fill(0);
  for (const f of sp) for (let i = 0; i < D; i++) mu[i] += f.mfcc[i] / sp.length;
  for (const f of sp) for (let i = 0; i < D; i++) sd[i] += (f.mfcc[i] - mu[i]) ** 2 / sp.length;
  const pv = sp.filter((f) => f.pitch).map((f) => Math.log(f.pitch)).sort((a, b) => a - b);
  const pitch = pv.length >= 5 ? pv[Math.floor(pv.length / 2)] : null;
  const tilt = sp.reduce((a, f) => a + f.tilt, 0) / sp.length;
  return { mu, sd: sd.map(Math.sqrt), tilt, pitch, n: sp.length };
}
// distance between two voiceprints (0 = same voice).
function distance(a, b) {
  if (!a || !b) return Infinity;
  let d = 0; for (let i = 0; i < a.mu.length; i++) { const s = 0.5 * (a.sd[i] + b.sd[i]) + 1; d += ((a.mu[i] - b.mu[i]) / s) ** 2; }
  d = Math.sqrt(d / a.mu.length);
  const t = Math.abs(a.tilt - b.tilt) / 2;
  // intonation moves a speaker's pitch 10-20% within one sentence; only beyond that is it a different voice
  const p = a.pitch != null && b.pitch != null ? Math.max(0, Math.abs(a.pitch - b.pitch) - 0.05) / 0.10 : 0;
  return d + 0.4 * t + 0.6 * p;
}
function merge(a, b) { // running average voiceprint
  const w = a.n / (a.n + b.n), v = 1 - w;
  return { mu: a.mu.map((x, i) => x * w + b.mu[i] * v), sd: a.sd.map((x, i) => x * w + b.sd[i] * v), tilt: a.tilt * w + b.tilt * v, pitch: a.pitch == null ? b.pitch : b.pitch == null ? a.pitch : a.pitch * w + b.pitch * v, n: a.n + b.n };
}

// ---------- turns: split at pauses and at voice changes ----------
// returns [{ startSec, endSec, print }] for one chunk of audio
function turns(pcm, sr = 16000, { minPause = 0.5, window = 1.6, change = 2.6, minTurn = 1.0, joinPause = 0.7, sameVoice = 1.0 } = {}) {
  const fr = frames(pcm, sr); if (!fr.length) return [];
  const thr = speechThreshold(fr), hop = 0.01;
  // 1) runs of speech separated by pauses
  const runs = []; let cur = null, quiet = 0;
  fr.forEach((f, i) => { if (f.e >= thr) { if (!cur) cur = { a: i, b: i }; cur.b = i; quiet = 0; } else if (cur && ++quiet * hop >= minPause) { runs.push(cur); cur = null; quiet = 0; } });
  if (cur) runs.push(cur);
  // 2) inside a long run, cut where two neighbouring windows sound like different people
  const W = Math.round(window / hop), out = [];
  for (const r of runs) {
    const cuts = [r.a];
    if ((r.b - r.a) > 2 * W) {
      let best = null;
      for (let m = r.a + W; m <= r.b - W; m += 10) { const d = distance(embed(fr.slice(m - W, m)), embed(fr.slice(m, m + W))); if (d > change && (!best || d > best.d)) best = { m, d }; else if (best && m - best.m > W) { cuts.push(best.m); best = null; } }
      if (best) cuts.push(best.m);
    }
    cuts.push(r.b + 1);
    // no fragment shorter than minTurn: a half-second piece has too little voice to judge
    for (let k = 1; k < cuts.length - 1; k++) if ((cuts[k] - cuts[k - 1]) * hop < minTurn || (cuts[k + 1] - cuts[k]) * hop < minTurn) { cuts.splice(k, 1); k--; }
    for (let k = 0; k + 1 < cuts.length; k++) { const seg = fr.slice(cuts[k], cuts[k + 1]); const p = embed(seg.length < 30 ? fr.slice(Math.max(0, cuts[k] - 15), cuts[k + 1] + 15) : seg); if (p) out.push({ startSec: cuts[k] * hop, endSec: cuts[k + 1] * hop, print: p }); }
  }
  // 3) a pause at a comma is not a new speaker: neighbours split by a short pause that
  //    sound like the same voice are one turn again (a longer stretch = a steadier print)
  const joined = [];
  for (const t of out) {
    const prev = joined[joined.length - 1];
    if (prev && t.startSec - prev.endSec < joinPause && distance(prev.print, t.print) < sameVoice) {
      const a0 = Math.round(prev.startSec / hop), b0 = Math.round(t.endSec / hop);
      const p2 = embed(fr.slice(a0, b0)); if (p2) { prev.endSec = t.endSec; prev.print = p2; continue; }
    }
    joined.push({ ...t });
  }
  return joined;
}

// ---------- the owner's voice ----------
function dataDir() { try { return require("../friday/paths").dataPath("voice"); } catch { return path.join(process.cwd(), "data", "voice"); } }
const ownerFile = () => process.env.FRIDAY_VOICE_FILE || path.join(dataDir(), "owner.json");
// enrol from one or more recordings of you talking (≥ ~15 s of speech in total)
function enroll(pcms, { sr = 16000, file = ownerFile() } = {}) {
  const list = Array.isArray(pcms) ? pcms : [pcms];
  const ts = list.flatMap((p) => turns(p, sr)); if (!ts.length) return { ok: false, error: "I couldn't hear speech in that recording" };
  const speech = ts.reduce((s, t) => s + (t.endSec - t.startSec), 0);
  if (speech < 12) return { ok: false, error: `only ${speech.toFixed(0)} s of speech — talk for about 20 seconds` };
  const all = ts.map((t) => t.print).reduce((a, b) => merge(a, b));
  // how much YOUR voice varies turn to turn: sets how strict "is this you?" is
  const spread = ts.map((t) => distance(t.print, all)).sort((a, b) => a - b);
  const typical = spread[Math.floor(spread.length * 0.8)] || 1;
  // strict on purpose: calling someone else "you" hands YOUR commitments to them (or theirs to you)
  const profile = { v: 1, print: all, accept: Math.min(1.0, Math.max(0.7, typical * 1.25)), speechSec: Math.round(speech), at: new Date().toISOString() };
  fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify(profile));
  return { ok: true, profile, message: `learned your voice from ${Math.round(speech)} s of speech — I'll only label you when it sounds like you` };
}
// "Speaker B was me": learn your voice from what you said in a meeting (no separate recording)
function saveOwnerPrint(print, { file = ownerFile(), minSec = 12 } = {}) {
  if (!print || !print.n) return { ok: false, error: "no voice to learn from" };
  const sec = print.n / 100; // 10 ms frames
  if (sec < minSec) return { ok: false, error: `that speaker talked for only ${sec.toFixed(0)} s — I need about ${minSec} s of your voice` };
  const profile = { v: 1, print, accept: 1.0, speechSec: Math.round(sec), at: new Date().toISOString(), from: "meeting" };
  fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify(profile));
  return { ok: true, profile, message: `learned your voice from ${Math.round(sec)} s of this meeting — next time you'll be labelled by name` };
}
function loadOwner(file = ownerFile()) { try { const p = JSON.parse(fs.readFileSync(file, "utf8")); return p && p.print ? p : null; } catch { return null; } }
function forgetOwner(file = ownerFile()) { try { fs.unlinkSync(file); return true; } catch { return false; } }

// ---------- the meeting's speakers ----------
// One diarizer per meeting. assign(print) → { key, label, isMe }
//   key   stable id ("me", "s1", "s2", …) — labels can change, keys don't
//   label "Alex" / "Speaker A" / "Dana"
// Splitting one person into two is a cheap mistake (you can say "Speaker C is also
// Dana"); merging two people is an expensive one (their commitments get mixed up).
// So joining is strict, and "you" must be clearly closer to YOUR voice than to anyone else.
function createDiarizer({ owner = undefined, meName = "Me", join = 1.0, known = [], prefix = "Speaker", maxSpeakers = 12 } = {}) {
  const me = owner === undefined ? loadOwner() : owner;
  const speakers = []; // { key, label, print, named, turns }
  let next = 0;
  const letter = (i) => String.fromCharCode(65 + (i % 26)) + (i >= 26 ? String(Math.floor(i / 26)) : "");
  function assign(print) {
    if (!print) return null;
    let best = null; for (const s of speakers) { const d = distance(print, s.print); if (!best || d < best.d) best = { s, d }; }
    if (me) { const dm = distance(print, me.print); if (dm <= me.accept && (!best || dm < best.d - 0.15)) return { key: "me", label: meName, isMe: true }; }
    // a noisy room can spawn many tiny "speakers": past the cap, the nearest voice takes it
    if (best && (best.d <= join || speakers.length >= maxSpeakers)) { best.s.print = merge(best.s.print, print); best.s.turns++; return { key: best.s.key, label: best.s.label, isMe: false }; }
    // a voice you saved earlier ("remember Dana's voice")
    const k = known.map((x) => ({ x, d: distance(print, x.print) })).sort((a, b) => a.d - b.d)[0];
    const s = { key: `s${++next}`, label: k && k.d <= join ? k.x.name : `${prefix} ${letter(speakers.length)}`, named: !!(k && k.d <= join), print, turns: 1 };
    speakers.push(s);
    return { key: s.key, label: s.label, isMe: false };
  }
  function rename(from, to) {
    const name = String(to || "").trim(); if (!name) return { error: "what should I call them?" };
    const s = speakers.find((x) => x.key === from || x.label.toLowerCase() === String(from).toLowerCase());
    if (!s) return { error: `no speaker called "${from}" in this meeting (${speakers.map((x) => x.label).join(", ") || "none yet"})` };
    // the same name on two groups = one person who was split: join them
    const twin = speakers.find((x) => x !== s && x.label.toLowerCase() === name.toLowerCase());
    if (twin) { twin.print = merge(twin.print, s.print); twin.turns += s.turns; alias[s.key] = twin.key; speakers.splice(speakers.indexOf(s), 1); return { ok: true, from: s.label, to: name, key: twin.key, joined: true }; }
    const old = s.label; s.label = name; s.named = true; return { ok: true, from: old, to: name, key: s.key };
  }
  // end of meeting: groups that are near-identical were one person — join them (unnamed into named)
  function consolidate({ same = 0.6 } = {}) {
    let n = 0;
    for (let i = 0; i < speakers.length; i++) for (let j = speakers.length - 1; j > i; j--) {
      const a = speakers[i], b = speakers[j];
      if (a.named && b.named) continue;
      if (distance(a.print, b.print) <= same) { const keep = b.named && !a.named ? b : a, drop = keep === a ? b : a; keep.print = merge(keep.print, drop.print); keep.turns += drop.turns; alias[drop.key] = keep.key; speakers.splice(speakers.indexOf(drop), 1); n++; if (drop === a) { i--; break; } }
    }
    return n;
  }
  const alias = {};
  const resolve = (key) => { let k = key; while (alias[k]) k = alias[k]; return k; };
  // a self-introduction names the speaker who said it — never a whole channel, never you
  function introduce(key, name) { if (!key || key === "me" || !name) return { error: "your own label never changes from an introduction" }; const s = speakers.find((x) => x.key === resolve(key)); if (!s) return { error: "no such speaker" }; if (s.named) return { error: `already named ${s.label}` }; return rename(s.key, name); }
  // end of meeting: every turn is judged again against the finished voice profiles
  // (early turns were labelled against thin profiles); the "you" rule is the same.
  function finalize(items) {
    consolidate();
    return items.map((it) => {
      if (!it.print) return it;
      let best = null; for (const s of speakers) { const d = distance(it.print, s.print); if (!best || d < best.d) best = { s, d }; }
      if (me) { const dm = distance(it.print, me.print); if (dm <= me.accept && (!best || dm < best.d - 0.15)) return { ...it, who: { key: "me", label: meName, isMe: true } }; }
      if (it.who && it.who.isMe && best && best.d > join) return it; // nobody else fits: keep
      return best ? { ...it, who: { key: best.s.key, label: best.s.label, isMe: false } } : it;
    });
  }
  const labelOf = (key) => (key === "me" ? meName : (speakers.find((x) => x.key === resolve(key)) || {}).label || key);
  const printOf = (key) => (speakers.find((x) => x.key === resolve(key)) || {}).print || null;
  return { assign, rename, introduce, labelOf, consolidate, resolve, finalize, printOf, speakers: () => speakers.map(({ key, label, named, turns: n }) => ({ key, label, named, turns: n })), hasOwner: !!me };
}

// whisper's "[00:00:01.240 --> 00:00:03.900]  text" lines → [{ t0, t1, text }] (seconds)
function parseSegments(stdout) {
  const sec = (h, m, s) => Number(h) * 3600 + Number(m) * 60 + Number(s);
  const out = [];
  for (const l of String(stdout || "").split(/\r?\n/)) { const m = l.match(/^\s*\[(\d+):(\d{2}):(\d{2}(?:[.,]\d+)?)\s*-->\s*(\d+):(\d{2}):(\d{2}(?:[.,]\d+)?)\]\s*(.*)$/); if (m) out.push({ t0: sec(m[1], m[2], m[3].replace(",", ".")), t1: sec(m[4], m[5], m[6].replace(",", ".")), text: m[7].trim() }); }
  return out;
}
// give each transcript segment the speaker whose turn overlaps it most; join neighbours
function attribute(segments, labelledTurns) {
  const lines = [];
  for (const s of segments) {
    if (!s.text) continue;
    let best = null; for (const t of labelledTurns) { const ov = Math.min(s.t1, t.endSec) - Math.max(s.t0, t.startSec); if (ov > 0 && (!best || ov > best.ov)) best = { t, ov }; }
    if (!best) { const mid = (s.t0 + s.t1) / 2; best = { t: labelledTurns.slice().sort((a, b) => Math.abs((a.startSec + a.endSec) / 2 - mid) - Math.abs((b.startSec + b.endSec) / 2 - mid))[0] }; }
    const who = best && best.t ? best.t.who : null;
    const last = lines[lines.length - 1];
    if (last && who && last.who && last.who.key === who.key) { last.text += " " + s.text; last.t1 = s.t1; } else lines.push({ who, text: s.text, t0: s.t0, t1: s.t1 });
  }
  return lines;
}

// A whole recorded meeting at once: PCM + timestamped transcript segments →
// [{ speaker, text, isMe, t0, t1 }] plus the speakers found. Used for recordings
// (a file, or a call recorded elsewhere) instead of the live chunked path.
function labelRecording(pcm, segments, { sr = 16000, owner = loadOwner(), meName = "Me", known = undefined } = {}) {
  const roster = known !== undefined ? known : (() => { try { return require("./voiceRoster").known(); } catch { return []; } })();
  const dz = createDiarizer({ owner, meName, known: roster });
  const live = turns(pcm, sr).map((t) => ({ ...t, who: dz.assign(t.print) }));
  const fin = dz.finalize(live.map((t) => ({ ...t })));
  for (const t of fin) if (t.who && !t.who.isMe) t.who = { ...t.who, label: dz.labelOf(t.who.key) };
  const lines = attribute(segments, fin).map((l) => ({ speaker: l.who ? (l.who.isMe ? meName : dz.labelOf(l.who.key)) : "Speaker", text: l.text, isMe: !!(l.who && l.who.isMe), t0: l.t0, t1: l.t1 }));
  return { lines, speakers: dz.speakers(), knowsYourVoice: !!owner };
}

// A WAV file → 16 kHz mono Int16 (16-bit PCM only; stereo is averaged; other
// rates are resampled). For "learn my voice from this recording".
function readWav(file) {
  const b = fs.readFileSync(file);
  if (b.toString("ascii", 0, 4) !== "RIFF" || b.toString("ascii", 8, 12) !== "WAVE") throw new Error("not a WAV file");
  let o = 12, fmt = null, data = null;
  while (o + 8 <= b.length) {
    const id = b.toString("ascii", o, o + 4), n = b.readUInt32LE(o + 4);
    if (id === "fmt ") fmt = { format: b.readUInt16LE(o + 8), ch: b.readUInt16LE(o + 10), sr: b.readUInt32LE(o + 12), bits: b.readUInt16LE(o + 22) };
    if (id === "data") { data = b.subarray(o + 8, Math.min(b.length, o + 8 + n)); break; }
    o += 8 + n + (n % 2);
  }
  if (!fmt || !data) throw new Error("WAV has no audio");
  if (fmt.format !== 1 || fmt.bits !== 16) throw new Error("only 16-bit PCM WAV is supported");
  const frames = Math.floor(data.length / (2 * fmt.ch)); const mono = new Float32Array(frames);
  for (let i = 0; i < frames; i++) { let v = 0; for (let c = 0; c < fmt.ch; c++) v += data.readInt16LE((i * fmt.ch + c) * 2); mono[i] = v / fmt.ch; }
  if (fmt.sr === 16000) return Int16Array.from(mono, (x) => Math.round(x));
  const ratio = fmt.sr / 16000, n = Math.floor(frames / ratio), out = new Int16Array(n);
  for (let i = 0; i < n; i++) { const p = i * ratio, k = Math.floor(p), f = p - k; out[i] = Math.round(mono[k] * (1 - f) + (mono[k + 1] || 0) * f); }
  return out;
}
const enrollFile = (file, opts) => enroll([readWav(file)], opts);

module.exports = { readWav, enrollFile, labelRecording, frames, embed, distance, merge, turns, enroll, saveOwnerPrint, loadOwner, forgetOwner, ownerFile, createDiarizer, parseSegments, attribute, speechThreshold };
