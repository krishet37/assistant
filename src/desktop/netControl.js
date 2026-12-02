// Gated network CONTROL — ACTING on connections, only on the user's explicit
// order and approval. Connect to a WiFi network (by name, with a password),
// disconnect / switch, and toggle the Bluetooth radio. Listing nearby networks
// is read-only and ungated; every ACTING call goes through an approval gate that
// is journaled.
//
// PASSWORD SAFETY: a WiFi password is NEVER logged, journaled or returned. It is
// written only into Windows' own WLAN profile (via netsh), in a temp file that is
// deleted immediately after, and the gate journal records the SSID only. Nothing
// here runs on its own — without an approved order, nothing happens.

const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync } = require("child_process");
const { loggedGate } = require("../safety/gateLog");

function defaultRun(bin, args, { timeout = 15000 } = {}) {
  return execFileSync(bin, args, { timeout, windowsHide: true, maxBuffer: 2 * 1024 * 1024 }).toString("utf8");
}

const SSID_RE = /^[^\x00-\x1f"<>&\\]{1,32}$/;

// Read-only: WiFi networks currently in range (no gate).
function listNetworks({ run = defaultRun } = {}) {
  try {
    const out = run("netsh", ["wlan", "show", "networks"]);
    const ssids = [...out.matchAll(/^\s*SSID\s+\d+\s*:\s*(.+)$/gim)].map((m) => m[1].trim()).filter(Boolean);
    return { ssids: [...new Set(ssids)] };
  } catch (e) {
    return { ssids: [], note: String(e.message).slice(0, 80) };
  }
}

// Minimal WPA2-PSK WLAN profile XML. The password lives ONLY here, in a temp file
// that connectWifi deletes right after netsh reads it.
function profileXml(ssid, password) {
  const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return `<?xml version="1.0"?>
<WLANProfile xmlns="http://www.microsoft.com/networking/WLAN/profile/v1">
  <name>${esc(ssid)}</name>
  <SSIDConfig><SSID><name>${esc(ssid)}</name></SSID></SSIDConfig>
  <connectionType>ESS</connectionType>
  <connectionMode>auto</connectionMode>
  <MSM><security>
    <authEncryption><authentication>WPA2PSK</authentication><encryption>AES</encryption><useOneX>false</useOneX></authEncryption>
    <sharedKey><keyType>passPhrase</keyType><protected>false</protected><keyMaterial>${esc(password)}</keyMaterial></sharedKey>
  </security></MSM>
</WLANProfile>`;
}

// Connect to (or switch to) a WiFi network. Gated + journaled; password never logged.
async function connectWifi({ ssid, password = "", approve = async () => false, run = defaultRun } = {}) {
  if (typeof ssid !== "string" || !SSID_RE.test(ssid)) return { ok: false, error: "invalid or unsafe SSID" };
  const gate = loggedGate("wifi_connect", approve);
  // The gate detail carries the SSID only — NEVER the password.
  if (!(await gate({ action: `connect to WiFi "${ssid}"`, ssid }))) return { ok: false, declined: true, note: `connecting to "${ssid}" was not approved` };
  try {
    if (password) {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), "friday-wlan-"));
      const file = path.join(dir, "p.xml");
      try {
        fs.writeFileSync(file, profileXml(ssid, password));
        run("netsh", ["wlan", "add", "profile", `filename=${file}`, "user=current"]);
      } finally {
        try { fs.rmSync(dir, { recursive: true, force: true }); } catch {} // delete the password file no matter what
      }
    }
    const out = run("netsh", ["wlan", "connect", `name=${ssid}`, `ssid=${ssid}`]);
    return { ok: !/fail|no such|not found/i.test(out), ssid, output: String(out).trim().slice(0, 200) };
  } catch (e) {
    return { ok: false, ssid, error: String(e.message).slice(0, 140) };
  }
}

// Disconnect the current WiFi (so you can switch). Gated.
async function disconnectWifi({ approve = async () => false, run = defaultRun } = {}) {
  const gate = loggedGate("wifi_disconnect", approve);
  if (!(await gate({ action: "disconnect WiFi" }))) return { ok: false, declined: true };
  try {
    return { ok: true, output: String(run("netsh", ["wlan", "disconnect"])).trim().slice(0, 120) };
  } catch (e) {
    return { ok: false, error: String(e.message).slice(0, 120) };
  }
}

// Turn the Bluetooth radio on or off. Gated. (Pairing a specific device is a
// deeper, deliberately separate capability — this is the radio toggle.)
async function setBluetooth({ on, approve = async () => false, run = defaultRun } = {}) {
  const gate = loggedGate("bluetooth_toggle", approve);
  if (!(await gate({ action: `turn Bluetooth ${on ? "on" : "off"}` }))) return { ok: false, declined: true };
  const script = `Add-Type -AssemblyName System.Runtime.WindowsRuntime
$asTask = ([System.WindowsRuntimeSystemExtensions].GetMethods() | ? { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation\`1' })[0]
function Await($op,$t){ $m=$asTask.MakeGenericMethod($t); $tk=$m.Invoke($null,@($op)); $tk.Wait(-1)|Out-Null; $tk.Result }
[Windows.Devices.Radios.Radio,Windows.System.Devices,ContentType=WindowsRuntime]|Out-Null
$radios=Await ([Windows.Devices.Radios.Radio]::GetRadiosAsync()) ([System.Collections.Generic.IReadOnlyList[Windows.Devices.Radios.Radio]])
$bt=$radios|?{$_.Kind -eq 'Bluetooth'}|Select-Object -First 1
if($bt){ Await ($bt.SetStateAsync('${on ? "On" : "Off"}')) ([Windows.Devices.Radios.RadioAccessStatus]); 'ok' } else { 'no-bluetooth-radio' }`;
  try {
    const out = run("powershell", ["-NoProfile", "-NonInteractive", "-Command", script], { timeout: 20000 });
    return { ok: /ok/i.test(out), output: String(out).trim().slice(0, 120) };
  } catch (e) {
    return { ok: false, error: String(e.message).slice(0, 140) };
  }
}

module.exports = { listNetworks, connectWifi, disconnectWifi, setBluetooth, profileXml };
