// System health report — one command, a full honest picture of the machine:
// RAM/CPU/disk/battery/uptime, the top memory hogs, connectivity, and any alerts,
// plus a 0-100 health score and a plain-language summary. Free, read-only. The
// formatter takes injected data so it's testable with no hardware; report()
// gathers the live data from the real senses.

function pct(n) { return typeof n === "number" ? n : null; }

// build({ system, processes, network, alerts }) -> { score, rating, summary, sections }
function build({ system = {}, processes = [], network = {}, alerts = [] } = {}) {
  const ram = pct(system.ramUsedPct);
  const disk = system.disks && system.disks[0] ? system.disks[0] : null;
  const diskFree = disk ? pct(disk.freePct) : null;
  const bat = system.battery || {};

  // Health score: start at 100, dock for pressure.
  let score = 100;
  if (ram != null) score -= Math.max(0, ram - 70) * 0.8;          // RAM over 70%
  if (diskFree != null) score -= Math.max(0, 20 - diskFree) * 1.5; // disk under 20% free
  if (bat.present && bat.charging === false && typeof bat.percent === "number") score -= Math.max(0, 25 - bat.percent) * 0.6;
  score -= alerts.filter((a) => a.level === "warn").length * 5;
  score = Math.max(0, Math.min(100, Math.round(score)));
  const rating = score >= 85 ? "healthy" : score >= 60 ? "okay" : score >= 35 ? "under pressure" : "struggling";

  const top = [...processes].sort((a, b) => (b.ramMB || b.memMb || 0) - (a.ramMB || a.memMb || 0)).slice(0, 5)
    .map((p) => `${p.name} ${p.ramMB || p.memMb || 0}MB`);

  const sections = {
    memory: ram != null ? `${ram}% of ${system.ramTotalGb || "?"}GB used` : "unknown",
    disk: disk ? `${disk.drive || "C:"} ${diskFree}% free (${disk.freeGb}/${disk.totalGb}GB)` : "unknown",
    battery: bat.present ? `${bat.percent}%${bat.charging ? " (charging)" : ""}` : "no battery / desktop",
    uptime: system.uptimeHours != null ? `${system.uptimeHours}h (${Math.round(system.uptimeHours / 24)}d)` : "unknown",
    cpu: system.cpuCount ? `${system.cpuCount} cores` : "unknown",
    network: network.online === false ? "offline" : `online${network.wifi && network.wifi.ssid ? " (" + network.wifi.ssid + ")" : ""}`,
    topApps: top,
  };

  const concerns = alerts.filter((a) => a.level === "warn").map((a) => a.message);
  const summary = `Health ${score}/100 — ${rating}. RAM ${sections.memory}; disk ${sections.disk}; battery ${sections.battery}; up ${sections.uptime}.` +
    (top.length ? ` Top apps: ${top.join(", ")}.` : "") +
    (concerns.length ? ` Needs attention: ${concerns.join(" ")}` : " No pressing issues.");

  return { score, rating, summary, sections, concerns };
}

// report() -> a live report built from the real senses (free).
function report() {
  let system = {}, processes = [], network = {}, alerts = [];
  try { system = require("../desktop/systemInfo").snapshot(); } catch {}
  try { const pc = require("../desktop/processControl"); processes = pc.byName(pc.topMemory({ limit: 40 }).processes || []); } catch {}
  try { network = require("../desktop/networkInfo").snapshot(); } catch {}
  try { alerts = require("../desktop/ambient").check({ snapshot: system }); } catch {}
  return build({ system, processes, network, alerts });
}

module.exports = { build, report };
