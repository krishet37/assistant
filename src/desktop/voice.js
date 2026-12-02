// Friday's voice — text-to-speech via Windows SAPI (System.Speech) through
// PowerShell: no dependency, no API, no cost. speak() plays aloud; speakToFile()
// renders to a WAV without making a sound (to verify, or to hand the user an
// audio file, without disturbing them). Speaking is benign OUTPUT — it produces
// audio and changes nothing — so it isn't gated, but the text is sanitised and
// length-capped, and passed as a single-quoted PowerShell literal (no shell, no
// interpolation break-out).
const { execFileSync } = require("child_process");

function sanitize(text) {
  return String(text || "").replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, " ").trim().slice(0, 1500);
}
// Single-quote a value for PowerShell (doubling internal quotes).
function psQuote(s) {
  return "'" + String(s).replace(/'/g, "''") + "'";
}

function defaultRun(script, { timeout = 30000 } = {}) {
  return execFileSync("powershell", ["-NoProfile", "-NonInteractive", "-Command", script], { timeout, windowsHide: true, maxBuffer: 1024 * 1024 }).toString("utf8");
}

// Best-practices distilled by REA from open-source TTS wrappers: CLAMP every
// parameter to its engine range, let the caller pick a VOICE (with a clean
// fallback to the default), and keep the text well-formed. SAPI handles long
// text, so no chunking is needed here, but clamping + voice selection are.
const clampRate = (r) => Math.max(-10, Math.min(10, parseInt(r, 10) || 0));
const clampVolume = (v) => Math.max(0, Math.min(100, v == null ? 100 : parseInt(v, 10) || 100));

// Build the SAPI preamble, optionally selecting a voice by name (falls back to
// the default voice if that name isn't installed — never throws on a bad name).
function preamble({ rate = 0, volume = 100, voice = null }) {
  let p = `Add-Type -AssemblyName System.Speech; $s=New-Object System.Speech.Synthesis.SpeechSynthesizer; $s.Rate=${clampRate(rate)}; $s.Volume=${clampVolume(volume)};`;
  if (voice) p += ` try { $s.SelectVoice(${psQuote(String(voice).slice(0, 80))}) } catch {};`;
  return p;
}

// Speak text aloud.
function speak(text, { rate = 0, volume = 100, voice = null, run = defaultRun } = {}) {
  const t = sanitize(text);
  if (!t) return { ok: false, error: "nothing to say" };
  const script = `${preamble({ rate, volume, voice })} $s.Speak(${psQuote(t)}); $s.Dispose()`;
  try {
    run(script);
    return { ok: true, spokenChars: t.length };
  } catch (e) {
    return { ok: false, error: String(e.message).slice(0, 140) };
  }
}

// Render speech to a WAV file (no sound) — proves TTS works, or produces audio
// the user can play later.
function speakToFile(text, file, { rate = 0, volume = 100, voice = null, run = defaultRun } = {}) {
  const t = sanitize(text);
  if (!t) return { ok: false, error: "nothing to say" };
  const script = `${preamble({ rate, volume, voice })} $s.SetOutputToWaveFile(${psQuote(file)}); $s.Speak(${psQuote(t)}); $s.Dispose()`;
  try {
    run(script);
    return { ok: true, file };
  } catch (e) {
    return { ok: false, error: String(e.message).slice(0, 140) };
  }
}

// The installed TTS voices (read-only).
function listVoices({ run = defaultRun } = {}) {
  try {
    const out = run("Add-Type -AssemblyName System.Speech; (New-Object System.Speech.Synthesis.SpeechSynthesizer).GetInstalledVoices() | ForEach-Object { $_.VoiceInfo.Name }");
    return out.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
  } catch {
    return [];
  }
}

module.exports = { speak, speakToFile, listVoices, sanitize, psQuote };
