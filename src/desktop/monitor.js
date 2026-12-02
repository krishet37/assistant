// Proactive monitoring — the "always watching" half of a Jarvis. Pure threshold
// logic over the read-only senses (systemInfo, networkInfo); it has NO side
// effects of its own. A scheduler/loop calls scan() periodically and decides what
// to do with each alert (notify(), speak(), log). Thresholds are configurable.
const DEFAULTS = { batteryLowPct: 20, diskLowPct: 10, diskLowGb: 5, ramHighPct: 92 };

function checkSystem(sys, thresholds = {}) {
  const th = { ...DEFAULTS, ...thresholds };
  const alerts = [];
  const b = sys && sys.battery;
  if (b && b.present && !b.charging && typeof b.percent === "number" && b.percent <= th.batteryLowPct) {
    alerts.push({ level: "warn", kind: "battery", message: `Battery low: ${b.percent}% and not charging.` });
  }
  for (const d of (sys && sys.disks) || []) {
    if (d.freePct <= th.diskLowPct || d.freeGb <= th.diskLowGb) alerts.push({ level: "warn", kind: "disk", message: `Disk ${d.drive} low: ${d.freeGb}GB (${d.freePct}%) free.` });
  }
  if (sys && typeof sys.ramUsedPct === "number" && sys.ramUsedPct >= th.ramHighPct) alerts.push({ level: "info", kind: "ram", message: `RAM pressure high: ${sys.ramUsedPct}% used.` });
  return alerts;
}

function checkNetwork(net, prev) {
  const alerts = [];
  if (net && net.online === false) alerts.push({ level: "warn", kind: "offline", message: "No internet connection." });
  const a = prev && prev.wifi && prev.wifi.ssid;
  const b = net && net.wifi && net.wifi.ssid;
  if (a && b && a !== b) alerts.push({ level: "info", kind: "wifi_change", message: `WiFi changed: "${a}" → "${b}".` });
  return alerts;
}

// Take a live snapshot of the senses and return the alerts. systemInfo /
// networkInfo are injectable (tests pass plain snapshots or stubs).
function scan({ systemInfo = require("./systemInfo"), networkInfo = require("./networkInfo"), thresholds, prevNetwork } = {}) {
  const sys = typeof systemInfo.snapshot === "function" ? systemInfo.snapshot() : systemInfo;
  const net = typeof networkInfo.snapshot === "function" ? networkInfo.snapshot() : networkInfo;
  return { alerts: [...checkSystem(sys, thresholds), ...checkNetwork(net, prevNetwork)], system: sys, network: net };
}

module.exports = { checkSystem, checkNetwork, scan, DEFAULTS };
