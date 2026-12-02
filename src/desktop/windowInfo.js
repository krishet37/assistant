// What the user is working on — read-only: the foreground (active) window and the
// list of open windowed apps. Lets Friday be context-aware ("you're in VS Code on
// file X"). Runner injected for tests.
const { execFileSync } = require("child_process");

function defaultRun(script, { timeout = 8000 } = {}) {
  return execFileSync("powershell", ["-NoProfile", "-NonInteractive", "-Command", script], { timeout, windowsHide: true, maxBuffer: 4 * 1024 * 1024 }).toString("utf8");
}
const parseJson = (s) => { const j = JSON.parse(s); return Array.isArray(j) ? j : [j]; };

// Every process that has a visible main window (app + its title).
function openWindows({ run = defaultRun } = {}) {
  try {
    const out = run("Get-Process | Where-Object { $_.MainWindowTitle -ne '' } | Select-Object Name,MainWindowTitle | ConvertTo-Json");
    if (!out.trim()) return [];
    return parseJson(out).filter(Boolean).map((w) => ({ app: w.Name, title: w.MainWindowTitle }));
  } catch {
    return [];
  }
}

// The foreground window (what's focused right now), via the Win32 API.
function activeWindow({ run = defaultRun } = {}) {
  const script = `Add-Type @"
using System;using System.Runtime.InteropServices;using System.Text;
public class Fg{
 [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
 [DllImport("user32.dll")] public static extern int GetWindowText(IntPtr h,StringBuilder s,int n);
 [DllImport("user32.dll")] public static extern int GetWindowThreadProcessId(IntPtr h,out int p);
}
"@;
$h=[Fg]::GetForegroundWindow(); $sb=New-Object System.Text.StringBuilder 512; [Fg]::GetWindowText($h,$sb,512)|Out-Null;
$p=0; [Fg]::GetWindowThreadProcessId($h,[ref]$p)|Out-Null; $proc=(Get-Process -Id $p -ErrorAction SilentlyContinue).Name;
@{title=$sb.ToString(); app=$proc} | ConvertTo-Json`;
  try {
    const j = JSON.parse(run(script));
    return { title: j.title || null, app: j.app || null };
  } catch (e) {
    return { title: null, app: null, note: String(e.message).slice(0, 60) };
  }
}

function summarize(active, windows) {
  const a = active && active.title ? `focused: ${active.app || "?"} — "${active.title}"` : "no focused window";
  return `${a}; ${(windows || []).length} open window(s)`;
}

module.exports = { openWindows, activeWindow, summarize };
