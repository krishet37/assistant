// Records two streams while a meeting is being recorded, and only then:
//   "me"   — the microphone
//   "them" — what the PC is playing (the call), via Windows loopback
// Each stream is cut into chunks at a pause (after 15 s) or at 30 s, as 16 kHz
// mono 16-bit PCM, and handed to Friday for local transcription.
"use strict";
const C = window.capture;
let ctx = null, tracks = [], flushers = [];

function hook(stream, channel, { minSec, maxSec }) {
  const src = ctx.createMediaStreamSource(stream);
  const proc = ctx.createScriptProcessor(4096, 1, 1);
  const mute = ctx.createGain(); mute.gain.value = 0; // run the processor without playing anything back
  src.connect(proc); proc.connect(mute); mute.connect(ctx.destination);
  let parts = [], len = 0, start = Date.now(), quietMs = 0;
  const rate = ctx.sampleRate;
  const flush = () => {
    if (!len) return;
    const pcm = new Int16Array(len);
    let o = 0;
    for (const p of parts) for (let i = 0; i < p.length; i++) { const v = Math.max(-1, Math.min(1, p[i])); pcm[o++] = v < 0 ? v * 32768 : v * 32767; }
    C.chunk({ channel, pcm: pcm.buffer, sampleRate: rate, start, end: Date.now() });
    parts = []; len = 0; start = Date.now(); quietMs = 0;
  };
  proc.onaudioprocess = (e) => {
    const d = e.inputBuffer.getChannelData(0);
    parts.push(new Float32Array(d)); len += d.length;
    let s = 0; for (let i = 0; i < d.length; i++) s += d[i] * d[i];
    quietMs = Math.sqrt(s / d.length) < 0.01 ? quietMs + (d.length / rate) * 1000 : 0;
    const sec = len / rate;
    if ((sec >= minSec && quietMs >= 600) || sec >= maxSec) flush();
  };
  flushers.push(flush);
}

C.onStart(async (o) => {
  const opt = { minSec: o.minSec || 15, maxSec: o.maxSec || 30 };
  const status = { me: false, them: false };
  try {
    ctx = new AudioContext({ sampleRate: 16000 });
    const mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } });
    tracks.push(...mic.getTracks()); hook(mic, "me", opt); status.me = true;
  } catch (e) { status.micError = String(e.message || e); }
  if (o.callAudio !== false) {
    try {
      const sys = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
      sys.getVideoTracks().forEach((t) => t.stop());
      if (sys.getAudioTracks().length) { tracks.push(...sys.getAudioTracks()); hook(new MediaStream(sys.getAudioTracks()), "them", opt); status.them = true; }
    } catch (e) { status.callError = String(e.message || e); }
  }
  C.status(status);
});

C.onStop(async () => {
  for (const f of flushers) { try { f(); } catch {} }
  for (const t of tracks) { try { t.stop(); } catch {} }
  try { if (ctx) await ctx.close(); } catch {}
  ctx = null; tracks = []; flushers = [];
  C.stopped();
});
