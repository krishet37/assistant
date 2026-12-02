// Ambient awareness — the quiet Jarvis trait: notice when the machine needs
// attention and say so, without being asked. Pure read over systemInfo (free, no
// model): RAM pressure, a low unplugged battery, a nearly-full disk, a machine
// that's been up for days. Returns a small list of alerts the REPL can surface
// proactively (throttled, so it mentions each thing once, not every turn).
//
// It only OBSERVES and SUGGESTS — it never acts. Deterministic; snapshot is
// injected so thresholds are testable with no OS.

const DEFAULTS = { ramPct: 85, diskPct: 10, batteryPct: 20, uptimeHours: 72 };

// Aggregate systemInfo.topProcesses by name (multi-process apps like Chrome or
// Claude show up several times) to name the real memory hog honestly.
function topHog(topProcesses) {
  const m = {};
  for (const p of topProcesses || []) m[p.name] = (m[p.name] || 0) + (p.memMb || 0);
  const sorted = Object.entries(m).sort((a, b) => b[1] - a[1]);
  return sorted.length ? { name: sorted[0][0], memMb: sorted[0][1] } : null;
}

// check({ snapshot, thresholds }) -> [{ kind, level, message }]
function check({ snapshot, thresholds = {} } = {}) {
  const si = snapshot || require("./systemInfo").snapshot();
  const th = { ...DEFAULTS, ...thresholds };
  const out = [];

  if (typeof si.ramUsedPct === "number" && si.ramUsedPct >= th.ramPct) {
    const hog = topHog(si.topProcesses);
    out.push({ kind: "ram", level: "warn", message: `RAM is high — ${si.ramUsedPct}% of ${si.ramTotalGb}GB used${hog ? `, ${hog.name} is the biggest (${hog.memMb}MB)` : ""}. Say "free up RAM" and I'll close a hog with your OK.` });
  }
  const b = si.battery;
  if (b && b.present && b.charging === false && typeof b.percent === "number" && b.percent <= th.batteryPct) {
    out.push({ kind: "battery", level: "warn", message: `Battery is low — ${b.percent}% and not charging. Worth plugging in.` });
  }
  for (const d of si.disks || []) {
    if (typeof d.freePct === "number" && d.freePct <= th.diskPct) {
      out.push({ kind: "disk", level: "warn", message: `Disk ${d.drive} is nearly full — ${d.freePct}% free (${d.freeGb}GB of ${d.totalGb}GB). I can find big/old files to clear if you like.` });
    }
  }
  if (typeof si.uptimeHours === "number" && si.uptimeHours >= th.uptimeHours) {
    out.push({ kind: "uptime", level: "info", message: `This machine has been up ${Math.round(si.uptimeHours / 24)} days — a restart clears leaks in long-running apps if things feel sluggish.` });
  }
  return out;
}

// A single-line status line, always safe to show.
function brief(snapshot) {
  const si = snapshot || require("./systemInfo").snapshot();
  const bits = [];
  if (typeof si.ramUsedPct === "number") bits.push(`RAM ${si.ramUsedPct}%`);
  if (si.disks && si.disks[0]) bits.push(`disk ${si.disks[0].freePct}% free`);
  if (si.battery && si.battery.present) bits.push(`battery ${si.battery.percent}%${si.battery.charging ? " (charging)" : ""}`);
  return bits.join(" · ");
}

module.exports = { check, brief, topHog, DEFAULTS };
