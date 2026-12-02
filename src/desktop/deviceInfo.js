// What machine is Friday running on? OS, CPU, RAM, GPU, disks, battery, and the
// Docker/GPU facts Friday already knows. Read-only — it only reports; it never
// changes anything. Node's `os` gives most of it cross-platform; a little
// PowerShell fills in GPU/disk/battery on Windows. Results are cached for a few
// minutes so repeated questions don't re-shell.

const os = require("os");
const { execFile } = require("child_process");

let cache = null;
let cachedAt = 0;
const TTL_MS = 5 * 60 * 1000;

function ps(cmd, timeout = 10000) {
  return new Promise((resolve) =>
    execFile("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", cmd], { timeout, windowsHide: true, maxBuffer: 2 * 1024 * 1024 }, (e, out) => resolve(e ? null : String(out).trim()))
  );
}

const gib = (bytes) => Math.round((bytes / 1024 ** 3) * 10) / 10;

async function windowsExtras() {
  const extras = {};
  // GPUs
  const gpu = await ps("Get-CimInstance Win32_VideoController | ForEach-Object { \"$($_.Name)|$([math]::Round($_.AdapterRAM/1GB,1))\" }");
  if (gpu) {
    extras.gpus = gpu.split(/\r?\n/).filter(Boolean).map((l) => {
      const [name, vramGib] = l.split("|");
      return { name: name.trim(), vramGib: Number(vramGib) || null };
    });
  }
  // Fixed disks
  const disks = await ps("Get-CimInstance Win32_LogicalDisk -Filter 'DriveType=3' | ForEach-Object { \"$($_.DeviceID)|$([math]::Round($_.Size/1GB,0))|$([math]::Round($_.FreeSpace/1GB,0))\" }");
  if (disks) {
    extras.disks = disks.split(/\r?\n/).filter(Boolean).map((l) => {
      const [drive, sizeGib, freeGib] = l.split("|");
      return { drive, sizeGib: Number(sizeGib), freeGib: Number(freeGib) };
    });
  }
  // Battery (laptops)
  const batt = await ps("(Get-CimInstance Win32_Battery | Select-Object -First 1).EstimatedChargeRemaining");
  if (batt && /^\d+$/.test(batt.trim())) extras.batteryPct = Number(batt.trim());
  // Windows edition/version
  const osv = await ps("$o=Get-CimInstance Win32_OperatingSystem; \"$($o.Caption)|$($o.Version)\"");
  if (osv) {
    const [caption, version] = osv.split("|");
    extras.osName = caption.trim();
    extras.osVersion = version.trim();
  }
  return extras;
}

async function nvidiaGpu() {
  return new Promise((resolve) =>
    execFile("nvidia-smi", ["--query-gpu=name,memory.total,driver_version", "--format=csv,noheader,nounits"], { timeout: 10000, windowsHide: true }, (e, out) => {
      if (e) return resolve(null);
      const rows = String(out).trim().split(/\r?\n/).filter(Boolean).map((l) => {
        const [name, vramMib, driver] = l.split(",").map((s) => s.trim());
        return { name, vramGib: Math.round((Number(vramMib) / 1024) * 10) / 10, driver };
      });
      resolve(rows.length ? rows : null);
    })
  );
}

// Returns a plain facts object. force=true bypasses the cache.
async function deviceInfo({ force = false } = {}) {
  if (!force && cache && Date.now() - cachedAt < TTL_MS) return cache;
  const cpus = os.cpus() || [];
  const info = {
    hostname: os.hostname(),
    platform: os.platform(),
    arch: os.arch(),
    osRelease: os.release(),
    cpu: { model: (cpus[0] && cpus[0].model || "unknown").trim(), cores: cpus.length },
    ram: { totalGib: gib(os.totalmem()), freeGib: gib(os.freemem()) },
    uptimeHours: Math.round((os.uptime() / 3600) * 10) / 10,
    node: process.version,
    gpus: [],
  };
  const nv = await nvidiaGpu();
  if (nv) info.gpus = nv.map((g) => ({ ...g, vendor: "nvidia" }));
  if (os.platform() === "win32") {
    const extras = await windowsExtras();
    Object.assign(info, { osName: extras.osName, osVersion: extras.osVersion, disks: extras.disks, batteryPct: extras.batteryPct });
    if (!info.gpus.length && extras.gpus) info.gpus = extras.gpus;
  }
  cache = info;
  cachedAt = Date.now();
  return info;
}

// A short human-readable line, e.g. for Friday's self-description.
function summarize(info) {
  const parts = [
    `${info.osName || info.platform} (${info.arch})`,
    `${info.cpu.cores}-core ${info.cpu.model}`,
    `${info.ram.totalGib} GiB RAM`,
  ];
  if (info.gpus && info.gpus.length) parts.push(`GPU: ${info.gpus.map((g) => `${g.name}${g.vramGib ? ` ${g.vramGib}GiB` : ""}`).join(", ")}`);
  if (info.disks && info.disks.length) parts.push(`disks: ${info.disks.map((d) => `${d.drive} ${d.freeGib}/${d.sizeGib}GiB free`).join(", ")}`);
  if (typeof info.batteryPct === "number") parts.push(`battery ${info.batteryPct}%`);
  return parts.join("; ");
}

module.exports = { deviceInfo, summarize };
