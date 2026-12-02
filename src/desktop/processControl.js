// Process control — free the machine's RAM like a body clears fatigue: see which
// processes are eating memory, and (on an approved order) close the hogs. This is
// the "reduce RAM" power, built the SAFE way:
//   - Friday REPORTS the top consumers and SUGGESTS what's safe to close. It never
//     decides on its own that something is "useless" and kills it — that's how you
//     lose unsaved work or crash a machine.
//   - A hard PROTECT-LIST can never be killed: OS-critical processes, the desktop
//     shell, this Claude session, and the Node process running Friday itself.
//   - Killing is GATED (loggedGate) and names exactly what will be closed.
//
// Free + deterministic (Get-Process / Stop-Process via PowerShell). Runner injected
// so the parsing, protect-list and gating are all testable with no OS.

const { execFileSync } = require("child_process");
const { loggedGate } = require("../safety/gateLog");

function runPwsh(script, timeoutMs) {
  return execFileSync("powershell", ["-NoProfile", "-NonInteractive", "-Command", script], {
    timeout: timeoutMs, windowsHide: true, maxBuffer: 8 * 1024 * 1024,
  }).toString();
}

const lit = (s) => String(s == null ? "" : s).replace(/[\u0000-\u001f]/g, " ").replace(/'/g, "''").slice(0, 120);

// Never-kill set (lowercase process names, no .exe). Killing any of these loses
// the session, the desktop, or the OS. Friday's own host (node) + this app
// (claude) + the shell it runs through are protected so it can't suicide.
const PROTECTED = new Set([
  "system", "idle", "registry", "memcompression", "secure system",
  "smss", "csrss", "wininit", "winlogon", "services", "lsass", "fontdrvhost",
  "dwm", "explorer", "svchost", "taskhostw", "sihost", "ctfmon", "runtimebroker",
  "shellexperiencehost", "startmenuexperiencehost", "searchhost", "textinputhost",
  "applicationframehost", "powershell", "pwsh", "conhost", "windowsterminal",
  "node", "claude", "electron", "code", "cmd",
]);

const isProtected = (name) => PROTECTED.has(String(name || "").toLowerCase().replace(/\.exe$/, ""));

// --- see memory use ---------------------------------------------------------
function topMemoryScript(limit) {
  return `Get-Process | Where-Object { $_.WorkingSet64 -gt 0 } | Sort-Object WorkingSet64 -Descending |
Select-Object -First ${Math.max(1, Math.min(60, limit | 0 || 15))} @{n='name';e={$_.ProcessName}}, @{n='pid';e={$_.Id}},
 @{n='ramMB';e={[math]::Round($_.WorkingSet64/1MB)}}, @{n='hasWindow';e={[bool]$_.MainWindowHandle -and $_.MainWindowHandle -ne 0}} |
ConvertTo-Json -Compress`;
}

// topMemory({ run, limit }) -> { total, processes:[{name,pid,ramMB,hasWindow,protected}] }
function topMemory({ run = runPwsh, limit = 15, timeoutMs = 15000 } = {}) {
  let out;
  try { out = run(topMemoryScript(limit), timeoutMs); }
  catch (e) { return { error: `process list failed: ${e.message}` }; }
  let data;
  try { data = JSON.parse(String(out).trim() || "[]"); } catch { return { error: "process list unparseable" }; }
  const raw = Array.isArray(data) ? data : [data];
  const processes = raw.filter(Boolean).map((p) => ({
    name: p.name, pid: p.pid, ramMB: p.ramMB | 0, hasWindow: !!p.hasWindow, protected: isProtected(p.name),
  }));
  return { total: processes.length, processes };
}

// --- see CPU use (what's pegging the processor right now) --------------------
function topCpuScript(limit) {
  return `$cores=(Get-CimInstance Win32_ComputerSystem).NumberOfLogicalProcessors
(Get-Counter '\\Process(*)\\% Processor Time' -ErrorAction SilentlyContinue).CounterSamples |
 Where-Object { $_.InstanceName -ne '_total' -and $_.InstanceName -ne 'idle' -and $_.CookedValue -gt 0 } |
 Sort-Object CookedValue -Descending | Select-Object -First ${Math.max(1, Math.min(40, limit | 0 || 10))} @{n='name';e={$_.InstanceName}}, @{n='cpu';e={[math]::Round($_.CookedValue/[Math]::Max(1,$cores),1)}} |
 ConvertTo-Json -Compress`;
}
// topCpu({ run, limit }) -> { processes:[{name,cpuPct,protected}] } — instantaneous
// per-process CPU %, normalized by logical core count.
function topCpu({ run = runPwsh, limit = 10, timeoutMs = 15000 } = {}) {
  let out;
  try { out = run(topCpuScript(limit), timeoutMs); }
  catch (e) { return { error: `cpu list failed: ${e.message}` }; }
  let data; try { data = JSON.parse(String(out).trim() || "[]"); } catch { return { error: "cpu list unparseable" }; }
  const raw = Array.isArray(data) ? data : [data];
  const processes = raw.filter(Boolean).map((p) => ({ name: p.name, cpuPct: p.cpu | 0 || p.cpu || 0, protected: isProtected(p.name) }));
  return { processes, total: processes.length };
}

// Aggregate RAM by process NAME (several svchost etc. collapse into one line) —
// the honest answer to "what's using my memory".
function byName(processes) {
  const m = {};
  for (const p of processes) { const k = p.name; (m[k] || (m[k] = { name: k, ramMB: 0, count: 0, protected: p.protected, hasWindow: false })); m[k].ramMB += p.ramMB; m[k].count++; m[k].hasWindow = m[k].hasWindow || p.hasWindow; }
  return Object.values(m).sort((a, b) => b.ramMB - a.ramMB);
}

// What is SAFE to suggest closing: not protected, has a visible window (a real
// app the user opened), over a RAM floor. Aggregated BY NAME first — a multi-
// process app like Chrome spreads 1.3GB across dozens of small processes, so a
// per-process floor would never flag it; the honest unit is the whole app's
// total. Friday proposes; the user decides.
function suggestClosable({ run = runPwsh, limit = 60, minMB = 150 } = {}) {
  const r = topMemory({ run, limit });
  if (r.error) return r;
  const closable = byName(r.processes).filter((p) => !p.protected && p.hasWindow && p.ramMB >= minMB);
  return { suggestions: closable, note: closable.length ? `${closable.length} user app(s) using >= ${minMB}MB total — you choose what to close` : "nothing obvious to close safely" };
}

// --- close a hog (gated, protected) -----------------------------------------
function killScript(name, pid) {
  const target = pid ? `-Id ${pid | 0}` : `-Name '${lit(String(name).replace(/\.exe$/, ""))}'`;
  return `try { Stop-Process ${target} -ErrorAction Stop; Write-Output '{"ok":true}' } catch { Write-Output ('{"ok":false,"error":"' + ($_.Exception.Message -replace '"','' -replace '\\\\','/') + '"}') }`;
}

// kill({ name, pid, approve, run }) -> { ok } | { error }. Refuses protected names;
// gated; names exactly what closes. This force-closes an app (unsaved work may be
// lost) so it is deliberately high-friction.
async function kill({ name = "", pid = null, approve = async () => false, run = runPwsh, timeoutMs = 15000 } = {}) {
  if (!name && !pid) return { ok: false, error: "a process name or pid is required" };
  if (name && isProtected(name)) return { ok: false, refused: true, error: `"${name}" is protected (system/shell/Friday) and will never be killed` };
  const gate = loggedGate("process_kill", approve);
  if (!(await gate({ action: `force-close ${pid ? "pid " + pid : '"' + name + '"'} (unsaved work may be lost)` }))) {
    return { ok: false, declined: true, error: `closing ${name || "pid " + pid} wasn't approved` };
  }
  let out;
  try { out = run(killScript(name, pid), timeoutMs); }
  catch (e) { return { ok: false, error: `kill failed: ${e.message}` }; }
  try { return JSON.parse(String(out).trim() || '{"ok":false,"error":"no output"}'); }
  catch { return { ok: false, error: "kill returned unparseable output" }; }
}

module.exports = { topMemory, topCpu, byName, suggestClosable, kill, isProtected, PROTECTED, topMemoryScript, topCpuScript, killScript };
