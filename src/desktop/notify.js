// Notifications — Friday gets the user's attention with a Windows balloon/toast.
// Benign (shows a message, changes nothing), so it isn't gated; text is capped.
const { execFileSync } = require("child_process");

function defaultRun(script, { timeout = 10000 } = {}) {
  return execFileSync("powershell", ["-NoProfile", "-NonInteractive", "-Command", script], { timeout, windowsHide: true }).toString("utf8");
}
const q = (s) => "'" + String(s).replace(/'/g, "''") + "'";

function notify(title, message, { run = defaultRun } = {}) {
  const t = String(title || "Friday").replace(/[\x00-\x1f]/g, " ").slice(0, 64);
  const m = String(message || "").replace(/[\x00-\x1f]/g, " ").slice(0, 256);
  const script = `Add-Type -AssemblyName System.Windows.Forms; Add-Type -AssemblyName System.Drawing; $n=New-Object System.Windows.Forms.NotifyIcon; $n.Icon=[System.Drawing.SystemIcons]::Information; $n.Visible=$true; $n.ShowBalloonTip(5000,${q(t)},${q(m)},[System.Windows.Forms.ToolTipIcon]::Info); Start-Sleep -Milliseconds 5500; $n.Dispose()`;
  try {
    run(script);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: String(e.message).slice(0, 100) };
  }
}

module.exports = { notify };
