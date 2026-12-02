// Command / script execution (#18) — the ultimate device power, built safety-
// FIRST. Friday can run commands to install, configure, and automate anything the
// OS allows — but every command is CLASSIFIED and GATED, and a hard blocklist of
// catastrophic operations is REFUSED outright (never run, even if "approved",
// because an injected instruction must not be able to wipe a disk). This is the
// one capability where the gate is the whole point.
//
// Levels:
//   blocked  — disk format/wipe, mass recursive delete of a drive root, fork
//              bombs, disabling security, firmware/boot edits. Refused, period.
//   caution  — anything that deletes, moves, installs, changes system state, or
//              touches the registry/network. Allowed only on an explicit approval.
//   safe     — read-only / informational (dir, echo, get-*, ping). Still gated by
//              default, but flagged low-risk.
// The executor is injected so classification + gating are tested with no shell.

const { loggedGate } = require("../safety/gateLog");

// Catastrophic patterns — REFUSED no matter what. Deliberately broad.
const BLOCKED = [
  /\bformat\b.*[a-z]:/i, /\bformat-volume\b/i, /\bclear-disk\b/i, /\bdiskpart\b/i, /\bmkfs\b/i, /\bfdisk\b/i,
  /\brm\s+-rf\s+(\/|~|\$home|\*)/i, /\bdel\s+\/[sf].*\b[a-z]:\\?(\s|$|\*)/i, /\brmdir\s+\/s.*\b[a-z]:\\?/i,
  /remove-item\s+.*-recurse.*-force.*\b[a-z]:\\?(\s|'|"|$)/i, /remove-item\s+.*\b[a-z]:\\\*/i,
  /\bshutdown\b|\brestart-computer\b|\bstop-computer\b/i,
  /\bcipher\s+\/w/i, /\bsdelete\b/i, /\bbcdedit\b/i, /\bbootrec\b/i,
  /:\(\)\s*\{.*\|.*&\s*\}\s*;/, // fork bomb
  /reg\s+delete\s+hk(lm|ey_local)/i, /remove-item\s+.*hklm:/i,
  /netsh\s+advfirewall\s+set\s+.*state\s+off/i, /set-mppreference.*-disablerealtimemonitoring\s+\$?true/i,
  /\bwmic\b.*\bos\b.*\bdelete\b/i, /\bvssadmin\s+delete\b/i,
];

// Caution patterns — state-changing; allowed only with explicit approval.
const CAUTION = [
  /\b(rm|del|rmdir|remove-item|unlink)\b/i, /\b(move|mv|rename|ren|move-item)\b/i, /\bcopy\b|\bcp\b|\bcopy-item\b/i,
  /\b(install|uninstall|choco|winget|npm\s+i|pip\s+install|apt|msiexec)\b/i, /\breg\s+(add|delete)\b|\bset-itemproperty\b/i,
  /\b(net\s+(user|localgroup)|new-localuser)\b/i, /\b(curl|wget|invoke-webrequest|iwr)\b/i, /[>]{1,2}\s*\S/,
  /\bstop-process\b|\btaskkill\b|\bkill\b/i, /\bschtasks\b|\bregister-scheduledtask\b/i, /\bgit\s+push\b/i,
];

const SAFE = [/^(dir|ls|echo|cat|type|get-\w+|where|which|ping|ipconfig|systeminfo|whoami|pwd|cd|hostname|date|tree)\b/i];

// classify(command) -> { level, reason }
function classify(command) {
  const c = String(command || "").trim();
  if (!c) return { level: "blocked", reason: "empty command" };
  for (const re of BLOCKED) if (re.test(c)) return { level: "blocked", reason: "matches a catastrophic/irreversible operation (disk wipe, mass delete, security-off, shutdown, boot/firmware) — refused" };
  for (const re of CAUTION) if (re.test(c)) return { level: "caution", reason: "changes system state (delete/move/install/registry/network/process) — needs your explicit OK" };
  if (SAFE.some((re) => re.test(c))) return { level: "safe", reason: "read-only / informational" };
  return { level: "caution", reason: "unrecognized — treated as state-changing to be safe" };
}

// preview(command) -> { command, level, reason, affects:[{kind,items?}] } — what
// a command would touch (files/registry/software/processes/network), parsed
// heuristically, so a human can see the blast radius BEFORE approving.
function preview(command) {
  const c = String(command || "").trim();
  const { level, reason } = classify(c);
  const affects = [];
  const paths = c.match(/[A-Za-z]:\\[^\s"']+|\.{1,2}[\/\\][^\s"']+|~[^\s"']*/g);
  if (paths) affects.push({ kind: "files/paths", items: [...new Set(paths)].slice(0, 10) });
  if (/\breg(istry)?\b|HK(LM|CU|EY)/i.test(c)) affects.push({ kind: "registry" });
  if (/\b(install|uninstall|choco|winget|npm\s+(i|install|un)|pip\s+install|msiexec|apt)\b/i.test(c)) affects.push({ kind: "software (install/remove)" });
  if (/\b(stop-process|taskkill|kill|start-process|start-service|stop-service)\b/i.test(c)) affects.push({ kind: "running processes/services" });
  if (/\b(net|netsh|invoke-webrequest|iwr|curl|wget|new-netfirewallrule)\b/i.test(c)) affects.push({ kind: "network" });
  if (/\b(schtasks|register-scheduledtask)\b/i.test(c)) affects.push({ kind: "scheduled tasks" });
  return { command: c, level, reason, affects, reversible: level === "safe" };
}

// run({ command, approve, cwd, timeoutMs, shell, exec, dryRun, allow }) -> { ok,
//   stdout, stderr, code, level } | { ok:false, blocked|declined, ... }.
// `allow` (array of regex strings) locks a run down to only matching commands —
// for scripted/automation contexts; blocked commands are still refused regardless.
async function run({ command, approve = async () => false, cwd, timeoutMs = 60000, shell = "powershell", exec, dryRun = false, allow } = {}) {
  const c = String(command || "").trim();
  if (!c) return { ok: false, error: "a command is required" };
  const { level, reason } = classify(c);
  if (level === "blocked") return { ok: false, blocked: true, level, reason, message: `REFUSED: ${reason}. If you really need this, run it yourself.` };
  if (allow && allow.length) {
    const ok = allow.some((p) => { try { return new RegExp(p, "i").test(c); } catch { return false; } });
    if (!ok) return { ok: false, blocked: true, level: "blocked", reason: "not on the allowlist", message: `REFUSED: "${c.slice(0, 60)}" isn't on the allowlist for this task.` };
  }
  const gate = loggedGate("run_command", approve);
  if (!(await gate({ action: `run (${level}): ${c.slice(0, 120)}`, cwd: cwd || process.cwd(), level }))) return { ok: false, declined: true, level, message: "the command wasn't approved" };
  if (dryRun) return { ok: true, dryRun: true, level, wouldRun: c };
  const run2 = exec || ((cmd, opts) => {
    const { execFileSync } = require("child_process");
    const args = shell === "powershell" ? ["-NoProfile", "-NonInteractive", "-Command", cmd] : ["/c", cmd];
    const bin = shell === "powershell" ? "powershell" : "cmd";
    try { const out = execFileSync(bin, args, { cwd: opts.cwd, timeout: opts.timeoutMs, windowsHide: true, maxBuffer: 8 * 1024 * 1024 }).toString(); return { stdout: out, code: 0 }; }
    catch (e) { return { stdout: (e.stdout || "").toString(), stderr: (e.stderr || e.message || "").toString(), code: e.status || 1 }; }
  });
  const r = run2(c, { cwd, timeoutMs });
  return { ok: (r.code || 0) === 0, level, code: r.code || 0, stdout: (r.stdout || "").slice(0, 20000), stderr: (r.stderr || "").slice(0, 4000) };
}

module.exports = { classify, preview, run, BLOCKED, CAUTION, SAFE };
