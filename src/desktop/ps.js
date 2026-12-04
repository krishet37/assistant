// Run a PowerShell script reliably on Windows: the script is written to a temp
// .ps1 file and run with -File. Passing a long multi-line script through
// -Command breaks on Windows PowerShell 5.1 when the script contains double
// quotes (they're stripped or mis-split on the command line), so anything
// longer than a one-liner goes through here.

const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFile, spawn } = require("child_process");

function tempScript(script) {
  const file = path.join(os.tmpdir(), `friday-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}.ps1`);
  // UTF-8 with BOM: Windows PowerShell 5.1 reads BOM-less files as ANSI
  fs.writeFileSync(file, "﻿" + script, { encoding: "utf8", mode: 0o600 });
  return file;
}
const ARGS = (file) => ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", file];

// Promise<stdout>. Rejects with PowerShell's own error text.
function runPsFile(script, { env = process.env, timeoutMs = 120000, maxBuffer = 64 * 1024 * 1024 } = {}) {
  const file = tempScript(script);
  return new Promise((resolve, reject) => {
    execFile("powershell", ARGS(file), { env, timeout: timeoutMs, windowsHide: true, maxBuffer, encoding: "utf8" }, (err, stdout, stderr) => {
      try { fs.unlinkSync(file); } catch {}
      if (err) { const e = new Error(String(stderr || err.message || err).trim()); e.stdout = stdout; e.code = err.code; e.killed = err.killed; return reject(e); }
      resolve(String(stdout).replace(/^﻿/, ""));
    });
  });
}

// A long-running script (e.g. the speech engine). Returns the child process;
// the temp file is removed when it exits.
function spawnPsFile(script, opts = {}, spawnFn = spawn) {
  const file = tempScript(script);
  const child = spawnFn("powershell", ARGS(file), { windowsHide: true, ...opts });
  const clean = () => { try { fs.unlinkSync(file); } catch {} };
  if (child && child.on) { child.on("close", clean); child.on("error", clean); }
  return child;
}

module.exports = { runPsFile, spawnPsFile, tempScript };
