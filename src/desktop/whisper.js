// Local speech-to-text with whisper.cpp — runs on this PC, understands Hindi,
// English and Hinglish, no internet. Used for meeting audio (both the call and
// your mic).
//
// Setup (once):
//   1. Download whisper.cpp for Windows (whisper-bin-x64.zip from
//      github.com/ggml-org/whisper.cpp/releases) and unzip it, e.g. to C:\whisper
//   2. Download a model, e.g. ggml-large-v3-turbo-q5_0.bin (multilingual, ~550 MB)
//      or ggml-small.bin (faster, weaker) from huggingface.co/ggerganov/whisper.cpp
//   3. In .env:
//        FRIDAY_WHISPER_BIN=C:\whisper\whisper-cli.exe
//        FRIDAY_WHISPER_MODEL=C:\whisper\ggml-large-v3-turbo-q5_0.bin
//        FRIDAY_WHISPER_LANG=auto     (or hi / en)
//
// transcribeWav(file) -> text. The runner is injectable for tests.

const fs = require("fs");
const os = require("os");
const { execFile } = require("child_process");

// Also finds a Whisper installed by "Setup Whisper.bat" in Friday's own
// whisper\ folder, even if .env wasn't updated.
function findLocal() {
  const path = require("path");
  const dir = path.join(__dirname, "..", "..", "whisper");
  if (!fs.existsSync(dir)) return {};
  const walk = (d, depth = 0) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isFile() && /^whisper-cli(\.exe)?$/i.test(e.name)) return p; if (e.isDirectory() && depth < 3) { const r = walk(p, depth + 1); if (r) return r; } } return null; };
  const model = fs.readdirSync(dir).filter((f) => /^ggml-.*\.bin$/i.test(f)).map((f) => path.join(dir, f)).sort((a, b) => fs.statSync(b).size - fs.statSync(a).size)[0];
  return { bin: walk(dir) || "", model: model || "" };
}
function config(env = process.env) {
  const local = env.FRIDAY_WHISPER_BIN && env.FRIDAY_WHISPER_MODEL ? {} : findLocal();
  const bin = env.FRIDAY_WHISPER_BIN || local.bin || "";
  const model = env.FRIDAY_WHISPER_MODEL || local.model || "";
  const ok = !!(bin && model && fs.existsSync(bin) && fs.existsSync(model));
  return { bin, model, lang: env.FRIDAY_WHISPER_LANG || "auto", threads: Number(env.FRIDAY_WHISPER_THREADS) || Math.max(2, Math.min(8, os.cpus().length - 1)), ok,
    problem: ok ? null : !bin || !model ? "Whisper isn't set up (FRIDAY_WHISPER_BIN and FRIDAY_WHISPER_MODEL in .env)" : !fs.existsSync(bin) ? `can't find ${bin}` : `can't find ${model}` };
}

// A short hint helps names and Hinglish come out right. Kept tiny on purpose.
function prompt(env = process.env) {
  const p = env.FRIDAY_WHISPER_PROMPT;
  if (p) return p;
  let name = "", topics = "";
  try { name = require("../friday/profile").me().name || ""; } catch {}
  try { topics = require("../friday/workspaces").list().map((w) => w.name).join(", "); } catch {}
  return `Work meeting${topics ? ` (${topics})` : ""}.${name ? ` ${name} is speaking.` : ""} Haan, main kal tak bhej dunga.`;
}

// Lines whisper produces for silence/noise — never real speech.
const NOISE = /^\s*(\[[^\]]*\]|\([^)]*\)|\*[^*]*\*|♪+|thank you\.?|thanks for watching!?|you|\.+|-)\s*$/i;

function clean(stdout) {
  return String(stdout || "")
    .split(/\r?\n/)
    .map((l) => l.replace(/^\s*\[\d{2}:\d{2}[^\]]*\]\s*/, "").trim())
    .filter((l) => l && !NOISE.test(l))
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
}

// Every whisper-cli we start, so Stop / Quit can kill them instead of waiting.
const running = new Set();
function defaultRun(bin, args, timeoutMs) {
  return new Promise((resolve, reject) => {
    const child = execFile(bin, args, { timeout: timeoutMs, windowsHide: true, maxBuffer: 16 * 1024 * 1024, encoding: "utf8" }, (err, stdout, stderr) => {
      running.delete(child);
      if (err) return reject(new Error(child.cancelled ? "cancelled" : String(stderr || err.message).split(/\r?\n/).filter(Boolean).slice(-1)[0] || "whisper failed"));
      resolve(stdout);
    });
    running.add(child);
  });
}
function cancelAll() {
  for (const c of running) { c.cancelled = true; try { c.kill(); } catch {} }
  running.clear();
}

async function transcribeWav(file, { env = process.env, run = defaultRun, lang } = {}) {
  const c = config(env);
  if (!c.ok && run === defaultRun) throw new Error(c.problem);
  // Beam size 1 (greedy) is several times faster on a laptop CPU, which keeps
  // live transcription from falling behind; FRIDAY_WHISPER_BEAM=5 for max accuracy.
  const beam = String(Math.max(1, Number(env.FRIDAY_WHISPER_BEAM) || 1));
  const args = ["-m", c.model, "-f", file, "-l", lang || c.lang, "-t", String(c.threads), "-bs", beam, "-bo", beam, "-nt", "-np", "--prompt", prompt(env)];
  return clean(await run(c.bin, args, Number(env.FRIDAY_WHISPER_TIMEOUT_MS) || 180000));
}

// Same, but keeps whisper's timestamps: [{ t0, t1, text }] in seconds from the
// start of the file — so each piece of text can be matched to who was speaking.
async function transcribeSegments(file, { env = process.env, run = defaultRun, lang } = {}) {
  const c = config(env);
  if (!c.ok && run === defaultRun) throw new Error(c.problem);
  const beam = String(Math.max(1, Number(env.FRIDAY_WHISPER_BEAM) || 1));
  const args = ["-m", c.model, "-f", file, "-l", lang || c.lang, "-t", String(c.threads), "-bs", beam, "-bo", beam, "-np", "--prompt", prompt(env)];
  const out = await run(c.bin, args, Number(env.FRIDAY_WHISPER_TIMEOUT_MS) || 180000);
  return require("./voiceprint").parseSegments(out).map((s) => ({ ...s, text: s.text.trim() })).filter((s) => s.text && !NOISE.test(s.text));
}

module.exports = { config, transcribeWav, transcribeSegments, cancelAll, clean, prompt, NOISE };
