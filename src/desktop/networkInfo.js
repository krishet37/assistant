// Network & connectivity awareness — the "knows its surroundings" half of a
// Jarvis. READ-ONLY: it reports what the machine is connected to (WiFi SSID and
// signal, network interfaces and IPs, Bluetooth adapter and paired devices,
// whether it's online) using standard inspection commands. It never changes a
// setting, joins a network or pairs a device — doing things on a connection goes
// through the gated action path, not here. The command runner is injected, so the
// parsing is unit-testable with no real shell.

const os = require("os");
const { execFileSync } = require("child_process");

function defaultRun(bin, args, { timeout = 8000 } = {}) {
  return execFileSync(bin, args, { timeout, windowsHide: true, maxBuffer: 2 * 1024 * 1024 }).toString("utf8");
}

// Non-internal network interfaces with their addresses (built-in, no spawn).
function interfaces() {
  const out = [];
  for (const [name, addrs] of Object.entries(os.networkInterfaces() || {})) {
    for (const a of addrs || []) if (!a.internal) out.push({ name, family: a.family, address: a.address, mac: a.mac });
  }
  return out;
}

// Current WiFi connection (Windows: netsh wlan show interfaces).
// True if a non-internal IPv4 sits on a WiFi-named interface — used as a robust
// fallback when netsh can't be reached, so Friday still knows it's on WiFi.
function wifiInterfaceUp() {
  return interfaces().some((i) => i.family === "IPv4" && /wi-?fi|wlan|wireless/i.test(i.name));
}

function wifi({ run = defaultRun, platform = process.platform } = {}) {
  try {
    if (platform === "win32") {
      const out = run("netsh", ["wlan", "show", "interfaces"]);
      const get = (re) => { const m = out.match(re); return m ? m[1].trim() : null; };
      const state = get(/^\s*State\s*:\s*(.+)$/im);
      const ssid = get(/^\s*SSID\s*:\s*(.+)$/im);
      return { connected: /connected/i.test(state || "") && !!ssid, ssid, signal: get(/^\s*Signal\s*:\s*(.+)$/im), radio: get(/^\s*Radio type\s*:\s*(.+)$/im), band: get(/^\s*Band\s*:\s*(.+)$/im) };
    }
    return { connected: wifiInterfaceUp() || null, note: "WiFi SSID query not implemented for this platform" };
  } catch (e) {
    // netsh unreachable (or no WLAN service): fall back to interface inference.
    const up = wifiInterfaceUp();
    return { connected: up || false, ssid: null, inferred: true, note: `SSID unavailable (${String(e.message).slice(0, 60)}); inferred from the Wi-Fi interface` };
  }
}

// Bluetooth adapter + the devices currently known-good (Windows: Get-PnpDevice).
function bluetooth({ run = defaultRun, platform = process.platform } = {}) {
  try {
    if (platform === "win32") {
      const out = run("powershell", ["-NoProfile", "-NonInteractive", "-Command", "Get-PnpDevice -Class Bluetooth -Status OK -ErrorAction SilentlyContinue | Select-Object -ExpandProperty FriendlyName"]);
      const devices = out.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
      // The adapter itself shows up too; anything beyond it is a paired device.
      return { adapterPresent: devices.length > 0, devices: devices.slice(0, 25) };
    }
    return { adapterPresent: null, note: "Bluetooth query not implemented for this platform" };
  } catch (e) {
    return { adapterPresent: null, note: `Bluetooth info unavailable: ${String(e.message).slice(0, 80)}` };
  }
}

// Is the machine actually online? One short ping to a public resolver (read-only).
function online({ run = defaultRun, platform = process.platform } = {}) {
  try {
    run("ping", platform === "win32" ? ["-n", "1", "-w", "2000", "1.1.1.1"] : ["-c", "1", "-W", "2", "1.1.1.1"], { timeout: 6000 });
    return true;
  } catch {
    return false;
  }
}

// A full read-only snapshot of the machine's connectivity.
function snapshot(opts = {}) {
  return { hostname: os.hostname(), interfaces: interfaces(), wifi: wifi(opts), bluetooth: bluetooth(opts), online: online(opts) };
}

// One-line human summary — what Friday would say it "knows" about the network.
function summarize(s) {
  const parts = [];
  if (s.wifi && s.wifi.connected) parts.push(s.wifi.ssid ? `WiFi: on "${s.wifi.ssid}"${s.wifi.signal ? ` (${s.wifi.signal})` : ""}` : "WiFi: connected");
  else if (s.wifi && s.wifi.connected === false) parts.push("WiFi: not connected");
  const ipv4 = (s.interfaces || []).filter((i) => i.family === "IPv4").map((i) => i.address);
  if (ipv4.length) parts.push(`IP ${ipv4.join(", ")}`);
  if (s.bluetooth && s.bluetooth.adapterPresent) parts.push(`Bluetooth on (${(s.bluetooth.devices || []).length} device(s))`);
  else if (s.bluetooth && s.bluetooth.adapterPresent === false) parts.push("Bluetooth off/none");
  parts.push(s.online ? "online" : "offline");
  return parts.join("; ");
}

module.exports = { snapshot, summarize, interfaces, wifi, bluetooth, online };
