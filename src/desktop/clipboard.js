// Clipboard awareness — read what the user just copied so Friday can act on it
// (summarise it, answer about it, reformat it), and optionally set it. Reading is
// read-only; writing replaces the clipboard (benign, but a change). Windows
// Get-Clipboard / Set-Clipboard via PowerShell. Runner injected for tests.
const { execFileSync } = require("child_process");

function defaultRun(script, { timeout = 8000, input } = {}) {
  return execFileSync("powershell", ["-NoProfile", "-NonInteractive", "-Command", script], { timeout, windowsHide: true, maxBuffer: 8 * 1024 * 1024, input }).toString("utf8");
}

// What's on the clipboard right now (text).
function read({ run = defaultRun } = {}) {
  try {
    const text = run("Get-Clipboard -Raw").replace(/\r\n/g, "\n");
    return { ok: true, text, chars: text.length };
  } catch (e) {
    return { ok: false, error: String(e.message).slice(0, 100) };
  }
}

// Put text on the clipboard. Text is piped in via stdin so it is never
// interpolated into the command (no escaping pitfalls, no length limits).
function write(text, { run = defaultRun } = {}) {
  const t = String(text == null ? "" : text);
  try {
    run("$in=[Console]::In.ReadToEnd(); Set-Clipboard -Value $in", { input: t });
    return { ok: true, chars: t.length };
  } catch (e) {
    return { ok: false, error: String(e.message).slice(0, 100) };
  }
}

module.exports = { read, write };
