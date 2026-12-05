// Audio intelligence — a new SENSE. Classify a short audio sample into speech /
// music / noise / silence from cheap features, spot keywords in transcribed audio
// (your name, "fire alarm", a brand), and detect sound events (sound started /
// stopped / changed). Transcription goes through an injected listen() source —
// the mic today; capturing SYSTEM audio (loopback) is the Electron/OS layer. All
// the classification/spotting/event logic here is pure and unit-testable.

// classify(sample) from features: rms (loudness 0..1), zcr (zero-cross rate 0..1),
// text (if a speech recognizer produced any), voiced (bool, optional).
function classify({ rms = 0, zcr = 0, text = "", voiced = null } = {}) {
  if (rms < 0.01) return "silence";
  if ((text && String(text).trim()) || voiced === true) return "speech";
  if (zcr > 0.3) return "noise";       // hiss / clatter: many zero-crossings
  return "music";                       // sustained energy, moderate zcr
}

// spot(text, keywords) -> the keywords present (case-insensitive).
function spot(text, keywords = []) {
  const t = String(text || "").toLowerCase();
  return (keywords || []).filter((k) => k && t.includes(String(k).toLowerCase()));
}

// detectEvents(prevKind, currKind) -> transitions between classified states.
function detectEvents(prev, curr) {
  if (prev === curr) return [];
  // First-ever sample (no prior state): only a non-silent start is an event —
  // starting in silence must not emit a spurious "sound_stopped".
  if (prev == null) return curr === "silence" ? [] : [{ type: "sound_started", kind: curr }];
  if (curr === "silence") return [{ type: "sound_stopped", from: prev }];
  if (prev === "silence") return [{ type: "sound_started", kind: curr }];
  return [{ type: "sound_changed", from: prev, to: curr }];
}

// Transcribe any audio via an injected source (mic = src/desktop/listen.js).
async function transcribe({ listen, maxSeconds } = {}) {
  if (typeof listen !== "function") return { error: "audio transcription needs a listen() source" };
  return listen({ maxSeconds });
}

// A small stateful monitor: feed samples (+ optional transcript), get back any
// events and keyword hits. Useful for "tell me if you hear my name / an alarm".
function createAudioMonitor({ keywords = [], onEvent = () => {} } = {}) {
  let prev = null;
  function feed(sample = {}) {
    const kind = classify(sample);
    const events = detectEvents(prev, kind);
    const hits = spot(sample.text, keywords);
    if (hits.length) events.push({ type: "keyword", words: hits });
    prev = kind;
    for (const e of events) onEvent(e);
    return { kind, events, hits };
  }
  return { feed, reset: () => { prev = null; } };
}

module.exports = { classify, spot, detectEvents, transcribe, createAudioMonitor };
