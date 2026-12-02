// Wake word — so Friday is NOT always listening to everything. The always-on part
// uses a CONSTRAINED grammar that can only recognise the wake phrase itself ("Hey
// Friday" / "Friday" / "OK Friday") — it is literally incapable of transcribing
// anything else, so nothing you say is turned into text until you call Friday by
// name. Only then does it switch to full dictation for the actual conversation.
// That's privacy-friendly by design and far cheaper than always transcribing.
//
// Built on Windows System.Speech (no install), the same engine as listen.js. The
// PowerShell runner is injected, so the detector and the wake loop are testable
// with no microphone.

const { execFileSync } = require("child_process");

const DEFAULT_PHRASES = ["hey friday", "friday", "ok friday", "okay friday"];

// Sanitise phrases into a safe grammar list (letters/digits/spaces only).
function safePhrases(phrases) {
  return (phrases && phrases.length ? phrases : DEFAULT_PHRASES)
    .map((p) => String(p).toLowerCase().replace(/[^a-z0-9 ]/g, "").trim().slice(0, 30))
    .filter(Boolean);
}

function wakeScript(phrases, seconds, minConfidence) {
  const list = safePhrases(phrases).map((p) => `"${p}"`).join(",");
  return `
Add-Type -AssemblyName System.Speech
$rec = New-Object System.Speech.Recognition.SpeechRecognitionEngine
try {
  $rec.SetInputToDefaultAudioDevice()
  $c = New-Object System.Speech.Recognition.Choices(@(${list}))
  $gb = New-Object System.Speech.Recognition.GrammarBuilder
  $gb.Append($c)
  $rec.LoadGrammar((New-Object System.Speech.Recognition.Grammar($gb)))
  $r = $rec.Recognize([TimeSpan]::FromSeconds(${seconds}))
  if ($r -and $r.Confidence -ge ${minConfidence}) { [Console]::Out.Write($r.Text) }
} finally { $rec.Dispose() }
`;
}

function defaultRun(phrases, seconds, minConfidence) {
  return execFileSync("powershell", ["-NoProfile", "-NonInteractive", "-Command", wakeScript(phrases, seconds, minConfidence)], {
    timeout: (seconds + 15) * 1000, windowsHide: true, maxBuffer: 256 * 1024,
  }).toString();
}

// waitForWake({ phrases, timeoutSec, minConfidence, run }) -> { ok, heard, phrase }.
// Listens (for the wake word ONLY) up to timeoutSec; a caller polls this in a loop.
function waitForWake({ phrases = DEFAULT_PHRASES, timeoutSec = 20, minConfidence = 0.6, run } = {}) {
  const exec = run || defaultRun;
  try {
    const phrase = String(exec(phrases, timeoutSec, minConfidence) || "").trim();
    return { ok: true, heard: !!phrase, phrase };
  } catch (e) {
    return { ok: false, heard: false, reason: e.message };
  }
}

// createWakeLoop({ waitForWake, runSession, speak, onEvent, ack, wakeTimeoutSec })
// Sleeps until the wake word, acknowledges, runs ONE conversation session
// (runSession), then goes back to sleep — repeating until a session asks to stop
// or the mic fails. runSession() returns the session result (optionally { stop:true }).
function createWakeLoop({ waitForWake: wake, runSession, speak = async () => {}, onEvent = () => {}, ack = "Yes?", wakeTimeoutSec = 20 } = {}) {
  if (typeof wake !== "function" || typeof runSession !== "function") throw new Error("wake loop needs waitForWake() and runSession()");
  async function run({ maxSessions = Infinity } = {}) {
    const sessions = [];
    onEvent({ type: "sleeping" });
    for (let i = 0; i < maxSessions; i++) {
      let w;
      try { w = await wake({ timeoutSec: wakeTimeoutSec }); }
      catch (e) { onEvent({ type: "error", where: "wake", message: e.message }); break; }
      if (!w || w.ok === false) { onEvent({ type: "error", where: "wake", message: w && w.reason }); break; }
      if (!w.heard) { onEvent({ type: "still_sleeping" }); continue; } // timed out — keep waiting
      onEvent({ type: "wake", phrase: w.phrase });
      try { await speak(ack); } catch {}
      let r;
      try { r = await runSession(); } catch (e) { onEvent({ type: "error", where: "session", message: e.message }); r = { exchange: [] }; }
      sessions.push(r);
      onEvent({ type: "sleeping" });
      if (r && r.stop) break; // a hard "shut down" said in the session
    }
    return { sessions, count: sessions.length };
  }
  return { run };
}

module.exports = { waitForWake, createWakeLoop, safePhrases, DEFAULT_PHRASES, wakeScript };
