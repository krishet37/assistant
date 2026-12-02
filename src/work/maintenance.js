// System maintenance & optimization engine (#17) — keep the machine fast and
// clean, precisely and safely. Friday AUDITS what's reclaimable (temp/cache size,
// big/old files, duplicates, the RAM hogs, startup apps) and, on an approved
// order, cleans the safe stuff. A human doesn't know what's safe to clear; Friday
// does, with a hard protect-list. Free/deterministic; the composer is injectable
// so the logic is testable with no disk.

const fs = require("fs");
const os = require("os");
const path = require("path");
const { loggedGate } = require("../safety/gateLog");

// Folders that are always safe to clean (OS/browser temp). Never touches anything
// outside these for the "clean temp" action.
function tempDirs() {
  const home = os.homedir();
  return [os.tmpdir(), process.env.TEMP, process.env.TMP,
    path.join(home, "AppData", "Local", "Temp"),
  ].filter(Boolean).filter((d, i, a) => a.indexOf(d) === i);
}

// Compose an audit report from gathered data (injectable -> testable).
// gathered: { system, processes, tempBytes, duplicatesMB, bigFiles, oldFiles }
function audit(gathered = {}) {
  const g = gathered;
  const reclaimable = (g.tempBytes ? Math.round(g.tempBytes / 1048576) : 0) + (g.duplicatesMB || 0);
  const recs = [];
  if (g.tempBytes && g.tempBytes > 100 * 1048576) recs.push(`Clear temp files (~${Math.round(g.tempBytes / 1048576)}MB).`);
  if (g.duplicatesMB) recs.push(`Remove duplicate files (~${g.duplicatesMB}MB).`);
  if (g.bigFiles && g.bigFiles.length) recs.push(`Review ${g.bigFiles.length} big file(s) (largest ${g.bigFiles[0] && g.bigFiles[0].mb}MB).`);
  const topHog = (g.processes || [])[0];
  if (topHog && !topHog.protected && (topHog.ramMB || 0) > 800) recs.push(`${topHog.name} is using ${topHog.ramMB}MB — close it to free RAM.`);
  const ram = g.system && g.system.ramUsedPct;
  if (ram >= 85) recs.push(`RAM is at ${ram}% — free some memory.`);
  return {
    reclaimableMB: reclaimable,
    tempMB: g.tempBytes ? Math.round(g.tempBytes / 1048576) : 0,
    duplicatesMB: g.duplicatesMB || 0,
    bigFiles: (g.bigFiles || []).slice(0, 5),
    recommendations: recs,
    summary: recs.length ? `~${reclaimable}MB reclaimable. ${recs.length} recommendation(s).` : "Machine looks tidy — nothing major to clean.",
  };
}

// Measure the total size of the temp dirs (read-only).
function tempBytes({ dirs, statSync = fs.statSync, readdir = fs.readdirSync } = {}) {
  let total = 0, files = 0;
  for (const d of dirs || tempDirs()) {
    let entries; try { entries = readdir(d); } catch { continue; }
    for (const name of entries) { try { const st = statSync(path.join(d, name)); if (st.isFile()) { total += st.size; files++; } } catch {} }
  }
  return { bytes: total, files };
}

// cleanTemp({ olderDays, approve, apply }) -> gated delete of temp files older than
// olderDays (default 2). Only ever touches the temp dirs above. Skips locked files.
async function cleanTemp({ olderDays = 2, approve = async () => false, dirs, apply, readdir = fs.readdirSync, statSync = fs.statSync } = {}) {
  const targets = [];
  const cutoff = Date.now() - olderDays * 86400000;
  for (const d of dirs || tempDirs()) {
    let entries; try { entries = readdir(d); } catch { continue; }
    for (const name of entries) { const full = path.join(d, name); try { const st = statSync(full); if (st.isFile() && st.mtimeMs < cutoff) targets.push({ file: full, size: st.size }); } catch {} }
  }
  if (!targets.length) return { ok: true, removed: 0, freedMB: 0, message: "no old temp files to clear" };
  const freed = targets.reduce((n, t) => n + t.size, 0);
  const gate = loggedGate("clean_temp", approve);
  if (!(await gate({ action: `delete ${targets.length} temp file(s) older than ${olderDays}d, freeing ~${Math.round(freed / 1048576)}MB` }))) return { ok: false, declined: true, wouldFreeMB: Math.round(freed / 1048576), message: "temp cleanup wasn't approved" };
  const del = apply || ((f) => fs.unlinkSync(f));
  let removed = 0; let freedReal = 0;
  for (const t of targets) { try { del(t.file); removed++; freedReal += t.size; } catch {} } // locked files just skip
  return { ok: true, removed, freedMB: Math.round(freedReal / 1048576), attempted: targets.length };
}

// startupApps({ run }) -> list of programs that launch at login (read-only).
function startupApps({ run } = {}) {
  const runPwsh = run || ((s) => require("child_process").execFileSync("powershell", ["-NoProfile", "-NonInteractive", "-Command", s], { windowsHide: true, timeout: 15000 }).toString());
  let out; try { out = runPwsh("Get-CimInstance Win32_StartupCommand | Select-Object Name,Command,Location,User | ConvertTo-Json -Compress"); }
  catch (e) { return { error: `couldn't read startup apps: ${e.message}` }; }
  let data; try { data = JSON.parse(String(out).trim() || "[]"); } catch { return { error: "startup list unparseable" }; }
  const list = (Array.isArray(data) ? data : [data]).filter(Boolean).map((s) => ({ name: s.Name, command: s.Command, location: s.Location }));
  return { apps: list, count: list.length };
}

module.exports = { audit, tempBytes, cleanTemp, startupApps, tempDirs };
