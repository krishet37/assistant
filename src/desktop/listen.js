// Speech input — Friday's EARS. Captures speech from the laptop's built-in
// microphone and returns text, using Windows' built-in System.Speech recognizer
// (.NET) driven through PowerShell. No install, no cloud, no API cost — the same
// engine family as the TTS Friday already speaks with. This is the foundation for
// voice conversation and the meeting companion.
//
// Accuracy note (honest): the built-in Windows recognizer is good for commands
// and clear dictation, not studio-grade transcription of fast multi-speaker
// meetings. For that a local Whisper model would be better; this is the
// zero-setup version that works today.
//
// The PowerShell runner is INJECTED, so the module is testable with no mic.

const { execFileSync, spawn } = require("child_process");

// A single dictation capture: listen until the speaker pauses or `timeoutSec`
// elapses, then return the recognized text ("" on silence).
const SCRIPT = (seconds) => `
Add-Type -AssemblyName System.Speech
$rec = New-Object System.Speech.Recognition.SpeechRecognitionEngine
try {
  $rec.SetInputToDefaultAudioDevice()
  $rec.LoadGrammar((New-Object System.Speech.Recognition.DictationGrammar))
  $r = $rec.Recognize([TimeSpan]::FromSeconds(${seconds}))
  if ($r) { [Console]::Out.Write($r.Text) }
} finally { $rec.Dispose() }
`;

function defaultRun(seconds) {
  return execFileSync("powershell", ["-NoProfile", "-NonInteractive", "-Command", SCRIPT(seconds)], {
    timeout: (seconds + 15) * 1000,
    windowsHide: true,
    maxBuffer: 1024 * 1024,
  }).toString();
}

// listen({ timeoutSec, run }) -> { ok, text } | { ok:false, reason }.
function listen({ timeoutSec = 12, run } = {}) {
  const exec = run || defaultRun;
  try {
    const text = String(exec(timeoutSec) || "").trim();
    return { ok: true, text };
  } catch (e) {
    return { ok: false, reason: e.message, text: "" };
  }
}

// Capture several dictation turns in a row (for a meeting/long dictation), until
// `maxSeconds` of wall-clock elapses or `maxTurns` is hit. Each recognized chunk
// is appended; onChunk is called live so a UI can stream it. Returns the full
// transcript string. The clock and listen fn are injectable for tests.
async function transcribe({ maxSeconds = 300, maxTurns = 200, turnTimeoutSec = 12, onChunk = () => {}, listenFn = listen, now = () => Date.now() } = {}) {
  const start = now();
  const chunks = [];
  for (let i = 0; i < maxTurns; i++) {
    if ((now() - start) / 1000 >= maxSeconds) break;
    const r = await listenFn({ timeoutSec: turnTimeoutSec });
    if (r.ok && r.text) { chunks.push(r.text); onChunk(r.text); }
    else if (!r.ok) break; // mic/engine failure — stop cleanly
  }
  return chunks.join(" ");
}

// ---- continuous listening (meetings) ---------------------------------------
// ONE PowerShell process and ONE recognizer for the whole meeting, writing each
// recognized phrase as a line. The old loop started a new process + engine
// after every pause (1-2 s each), so words spoken in those gaps were lost.
// Culture: FRIDAY_SPEECH_CULTURE (e.g. en-IN) if that Windows speech pack is
// installed, else the default recognizer. Windows' built-in recognizer has no
// Hindi — for Hindi/Hinglish meetings, import the meeting app's transcript file.
const CONT_SCRIPT = (culture) => `
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -AssemblyName System.Speech
$rec = $null
${culture ? `try { $rec = New-Object System.Speech.Recognition.SpeechRecognitionEngine([System.Globalization.CultureInfo]::new('${String(culture).replace(/[^A-Za-z-]/g, "")}')) } catch { $rec = $null }` : ""}
if (-not $rec) { $rec = New-Object System.Speech.Recognition.SpeechRecognitionEngine }
try {
  $rec.SetInputToDefaultAudioDevice()
  $rec.LoadGrammar((New-Object System.Speech.Recognition.DictationGrammar))
  [Console]::Out.WriteLine("__READY__"); [Console]::Out.Flush()
  while ($true) {
    $r = $rec.Recognize([TimeSpan]::FromSeconds(30))
    if ($r -and $r.Text) { [Console]::Out.WriteLine($r.Text); [Console]::Out.Flush() }
  }
} finally { $rec.Dispose() }
`;

// startContinuous({ onText, onReady }) -> { stop(), done: Promise<{ok, error?}> }
function startContinuous({ onText = () => {}, onReady = () => {}, culture = process.env.FRIDAY_SPEECH_CULTURE || "", spawnFn = spawn } = {}) {
  let child, buf = "", err = "", stopped = false;
  const done = new Promise((resolve) => {
    try {
      child = spawnFn("powershell", ["-NoProfile", "-NonInteractive", "-Command", CONT_SCRIPT(culture)], { windowsHide: true });
    } catch (e) { resolve({ ok: false, error: e.message }); return; }
    child.stdout.on("data", (d) => {
      buf += d.toString("utf8");
      let i;
      while ((i = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, i).trim();
        buf = buf.slice(i + 1);
        if (line === "__READY__") onReady();
        else if (line) onText(line);
      }
    });
    child.stderr && child.stderr.on("data", (d) => { err += d.toString(); });
    child.on("error", (e) => resolve({ ok: false, error: e.message }));
    child.on("close", () => resolve(stopped ? { ok: true } : { ok: false, error: (err.trim().split("\n").pop() || "the speech engine stopped").slice(0, 200) }));
  });
  return { stop() { stopped = true; try { child && child.kill(); } catch {} }, done };
}

// One spoken command, without blocking: starts the engine, returns the first
// phrase heard (or "" after timeoutSec), then stops. Used by the app's
// "Speak" button — the mic is only on between the click and the answer.
function listenOnce({ timeoutSec = 12, spawnFn, onReady } = {}) {
  return new Promise((resolve) => {
    let done = false;
    const finish = (text) => { if (done) return; done = true; clearTimeout(timer); h.stop(); resolve(text); };
    const h = startContinuous({ spawnFn, onReady, onText: (t) => finish(t) });
    const timer = setTimeout(() => finish(""), timeoutSec * 1000);
    h.done.then((r) => { if (!r.ok) finish(""); });
  });
}

module.exports = { listen, listenOnce, transcribe, startContinuous, SCRIPT, CONT_SCRIPT };
