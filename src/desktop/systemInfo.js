// Read-only system & power awareness — the live "how is the machine right now"
// sense, complementing deviceInfo (static specs) and networkInfo (connectivity):
// battery, RAM pressure, free disk, uptime, and the heaviest running apps. Never
// changes anything. Command runner injected for tests.
const os = require("os");
const { execFileSync } = require("child_process");

function defaultRun(bin, args, { timeout = 8000 } = {}) {
  return execFileSync(bin, args, { timeout, windowsHide: true, maxBuffer: 4 * 1024 * 1024 }).toString("utf8");
}
const ps = (run, cmd) => run("powershell", ["-NoProfile", "-NonInteractive", "-Command", cmd]);
const parseJson = (s) => { const j = JSON.parse(s); return Array.isArray(j) ? j : [j]; };

function battery({ run = defaultRun, platform = process.platform } = {}) {
  try {
    if (platform !== "win32") return { present: null };
    const out = ps(run, "Get-CimInstance Win32_Battery | Select-Object -First 1 EstimatedChargeRemaining,BatteryStatus | ConvertTo-Json");
    if (!out.trim()) return { present: false };
    const j = JSON.parse(out);
    return { present: true, percent: j.EstimatedChargeRemaining, charging: j.BatteryStatus === 2 };
  } catch (e) {
    return { present: null, note: String(e.message).slice(0, 60) };
  }
}

function disks({ run = defaultRun, platform = process.platform } = {}) {
  try {
    if (platform !== "win32") return [];
    const out = ps(run, "Get-CimInstance Win32_LogicalDisk -Filter 'DriveType=3' | Select-Object DeviceID,Size,FreeSpace | ConvertTo-Json");
    return parseJson(out).filter((d) => d && d.Size).map((d) => ({ drive: d.DeviceID, totalGb: Math.round(d.Size / 1e9), freeGb: Math.round(d.FreeSpace / 1e9), freePct: Math.round((100 * d.FreeSpace) / d.Size) }));
  } catch {
    return [];
  }
}

function topProcesses({ run = defaultRun, platform = process.platform, n = 5 } = {}) {
  try {
    if (platform !== "win32") return [];
    const out = ps(run, `Get-Process | Sort-Object WS -Descending | Select-Object -First ${n} Name,@{N='MB';E={[int]($_.WS/1MB)}} | ConvertTo-Json`);
    return parseJson(out).filter(Boolean).map((p) => ({ name: p.Name, memMb: p.MB }));
  } catch {
    return [];
  }
}

function snapshot(opts = {}) {
  return {
    uptimeHours: Math.round(os.uptime() / 360) / 10,
    ramUsedPct: Math.round(100 * (1 - os.freemem() / os.totalmem())),
    ramTotalGb: Math.round(os.totalmem() / 1e9),
    cpuCount: os.cpus().length,
    battery: battery(opts),
    disks: disks(opts),
    topProcesses: topProcesses(opts),
  };
}

function summarize(s) {
  const p = [];
  if (s.battery && s.battery.present) p.push(`battery ${s.battery.percent}%${s.battery.charging ? " charging" : ""}`);
  p.push(`RAM ${s.ramUsedPct}% of ${s.ramTotalGb}GB used`);
  if (s.disks && s.disks.length) p.push(`disk ${s.disks.map((d) => `${d.drive} ${d.freeGb}GB free`).join(", ")}`);
  p.push(`up ${s.uptimeHours}h`);
  if (s.topProcesses && s.topProcesses.length) p.push(`top app: ${s.topProcesses[0].name} (${s.topProcesses[0].memMb}MB)`);
  return p.join("; ");
}

module.exports = { snapshot, summarize, battery, disks, topProcesses };
