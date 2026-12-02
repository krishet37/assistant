// Window management — let Friday ARRANGE his workspace like a body arranges its
// limbs: list the open windows, focus one, minimize/maximize/restore, snap to a
// screen half, move/resize to exact pixels, or close one. This is the "use the
// whole machine" layer above uia.js: UIA drives WHAT'S INSIDE a window; this
// drives the windows THEMSELVES. All free (Win32 user32.dll via PowerShell, no
// vision, no model). The PowerShell runner is injected, so every bit of parsing
// and command-building is testable with no OS in the loop.
//
// Safety: focus/minimize/maximize/restore/snap/move are non-destructive (they
// never lose data or send anything) and run freely. CLOSE can drop unsaved work,
// so it is GATED (loggedGate) and defaults to a polite WM_CLOSE (the app's own
// "are you sure?" still fires) — never a force-kill.

const { execFileSync } = require("child_process");
const { loggedGate } = require("../safety/gateLog");

function runPwsh(script, timeoutMs) {
  return execFileSync("powershell", ["-NoProfile", "-NonInteractive", "-Command", script], {
    timeout: timeoutMs, windowsHide: true, maxBuffer: 8 * 1024 * 1024,
  }).toString();
}

// Escape a user string for a PowerShell single-quoted literal (double the quotes,
// strip control chars, cap length) — same guard as uia.js lit().
const lit = (s) => String(s == null ? "" : s).replace(/[\u0000-\u001f]/g, " ").replace(/'/g, "''").slice(0, 200);

// ShowWindow nCmdShow codes we use.
const SHOW = { minimize: 6, maximize: 3, restore: 9, show: 5, hide: 0 };

// The Win32 surface Friday needs: enumerate top-level windows with titles, and
// move/show/focus them. Defined once; each script prepends it.
const WIN32 = `
Add-Type @'
using System;
using System.Text;
using System.Collections.Generic;
using System.Runtime.InteropServices;
public class SgWin {
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc f, IntPtr l);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern int GetWindowTextLength(IntPtr h);
  [DllImport("user32.dll")] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int n);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern bool MoveWindow(IntPtr h, int x, int y, int w, int ht, bool repaint);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] public static extern IntPtr SendMessage(IntPtr h, uint m, IntPtr w, IntPtr l);
  [DllImport("user32.dll")] public static extern IntPtr GetAncestor(IntPtr h, uint f);
  public delegate bool EnumProc(IntPtr h, IntPtr l);
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left, Top, Right, Bottom; }
  public static List<IntPtr> List() {
    var r = new List<IntPtr>();
    EnumWindows((h, l) => { if (IsWindowVisible(h) && GetWindowTextLength(h) > 0) r.Add(h); return true; }, IntPtr.Zero);
    return r;
  }
}
'@
function Get-SgWindows {
  $procs = @{}
  Get-Process | Where-Object { $_.Id } | ForEach-Object { $procs[[int]$_.Id] = $_.ProcessName }
  $out = New-Object System.Collections.ArrayList
  foreach ($h in [SgWin]::List()) {
    $sb = New-Object System.Text.StringBuilder 512
    [void][SgWin]::GetWindowText($h, $sb, 512)
    $procId = 0; [void][SgWin]::GetWindowThreadProcessId($h, [ref]$procId) # NB: use $procId, not the read-only pid automatic var
    $r = New-Object SgWin+RECT; [void][SgWin]::GetWindowRect($h, [ref]$r)
    [void]$out.Add([pscustomobject]@{
      handle = $h.ToInt64(); title = $sb.ToString(); process = $procs[[int]$procId]
      minimized = [SgWin]::IsIconic($h); active = ($h -eq [SgWin]::GetForegroundWindow())
      x = $r.Left; y = $r.Top; w = ($r.Right - $r.Left); h = ($r.Bottom - $r.Top)
    })
  }
  return $out
}
`;

// --- list: enumerate visible top-level windows ------------------------------
function listScript() {
  return `${WIN32}\nGet-SgWindows | ConvertTo-Json -Depth 3 -Compress`;
}

// list({ run }) -> { windows:[{handle,title,process,minimized,active,x,y,w,h}] } | { error }
function list({ run = runPwsh, timeoutMs = 15000 } = {}) {
  let out;
  try { out = run(listScript(), timeoutMs); }
  catch (e) { return { error: `window list failed: ${e.message}` }; }
  let data;
  try { data = JSON.parse(String(out).trim() || "[]"); }
  catch { return { error: "window list returned unparseable output" }; }
  const raw = Array.isArray(data) ? data : [data];
  const windows = raw.filter(Boolean).map((w) => ({
    handle: w.handle, title: w.title || "", process: w.process || "",
    minimized: !!w.minimized, active: !!w.active,
    x: w.x | 0, y: w.y | 0, w: w.w | 0, h: w.h | 0,
  }));
  return { windows };
}

// Pick the one window a title/process query names. Exact title wins over
// substring; an active-window tiebreak keeps it deterministic.
function pick(windows, query) {
  const q = String(query || "").toLowerCase().trim();
  if (!q) return null;
  const exact = windows.filter((w) => w.title.toLowerCase() === q);
  if (exact.length) return exact[0];
  const hits = windows.filter((w) => w.title.toLowerCase().includes(q) || (w.process || "").toLowerCase().includes(q));
  if (!hits.length) return null;
  // Prefer a non-minimized, then the first — stable for the caller.
  return hits.find((w) => !w.minimized) || hits[0];
}

// --- the verbs that act on a single window by handle ------------------------
// Snap uses the primary screen's working area (excludes the taskbar).
function actScript(handle, verb, { x, y, w, h } = {}) {
  const hv = Number.isFinite(+handle) ? Math.trunc(+handle) : 0;
  let body;
  if (verb === "focus") {
    body = `[void][SgWin]::ShowWindow($hwnd, ${SHOW.restore}); $ok=[SgWin]::SetForegroundWindow($hwnd)`;
  } else if (SHOW[verb] != null && verb !== "show" && verb !== "hide") {
    body = `$ok=[SgWin]::ShowWindow($hwnd, ${SHOW[verb]})`;
  } else if (verb === "move") {
    body = `$ok=[SgWin]::MoveWindow($hwnd, ${x | 0}, ${y | 0}, ${Math.max(1, w | 0)}, ${Math.max(1, h | 0)}, $true)`;
  } else if (verb === "snapLeft" || verb === "snapRight") {
    const half = verb === "snapLeft" ? "$wa.X" : "($wa.X + [int]($wa.Width/2))";
    body = `Add-Type -AssemblyName System.Windows.Forms
$wa=[System.Windows.Forms.Screen]::PrimaryScreen.WorkingArea
[void][SgWin]::ShowWindow($hwnd, ${SHOW.restore})
$ok=[SgWin]::MoveWindow($hwnd, ${half}, $wa.Y, [int]($wa.Width/2), $wa.Height, $true)`;
  } else if (verb === "close") {
    // WM_CLOSE (0x0010): asks the app to close — its own save prompt still fires.
    body = `[void][SgWin]::SendMessage($hwnd, 0x0010, [IntPtr]::Zero, [IntPtr]::Zero); $ok=$true`;
  } else {
    return `Write-Output '{"ok":false,"error":"unknown verb"}'`;
  }
  return `${WIN32}
$hwnd=[IntPtr]${hv}
try { ${body}; Write-Output ('{"ok":' + ($ok.ToString().ToLower()) + '}') }
catch { Write-Output ('{"ok":false,"error":"' + ($_.Exception.Message -replace '"','' -replace '\\\\','/') + '"}') }`;
}

const SAFE_VERBS = new Set(["focus", "minimize", "maximize", "restore", "move", "snapLeft", "snapRight"]);
const GATED_VERBS = new Set(["close"]);
const ALL_VERBS = new Set([...SAFE_VERBS, ...GATED_VERBS]);

// act({ verb, window, handle, x, y, w, h, run, approve }) -> { ok, window } | { error }
// `window` is a title/process query; `handle` targets a specific window directly.
// A destructive verb (close) is gated; the safe verbs run freely.
async function act({ verb, window = "", handle = null, x, y, w, h, run = runPwsh, approve = async () => false, timeoutMs = 15000 } = {}) {
  if (!ALL_VERBS.has(verb)) return { ok: false, error: `verb must be one of ${[...ALL_VERBS].join(", ")}` };
  let target = handle != null ? { handle, title: `handle ${handle}`, process: "" } : null;
  if (!target) {
    const l = list({ run, timeoutMs });
    if (l.error) return { ok: false, error: l.error };
    target = pick(l.windows, window);
    if (!target) return { ok: false, error: `no open window matches "${window}"` };
  }
  if (GATED_VERBS.has(verb)) {
    const gate = loggedGate("window_control", approve);
    const ok = await gate({ action: `${verb} "${String(target.title).slice(0, 60)}"`, process: target.process });
    if (!ok) return { ok: false, declined: true, error: `'${verb}' on "${target.title}" wasn't approved` };
  }
  let out;
  try { out = run(actScript(target.handle, verb, { x, y, w, h }), timeoutMs); }
  catch (e) { return { ok: false, error: `window ${verb} failed: ${e.message}` }; }
  let res;
  try { res = JSON.parse(String(out).trim() || '{"ok":false,"error":"no output"}'); }
  catch { return { ok: false, error: "window action returned unparseable output" }; }
  return { ...res, window: { handle: target.handle, title: target.title, process: target.process } };
}

module.exports = { list, act, pick, listScript, actScript, SAFE_VERBS, GATED_VERBS, ALL_VERBS, SHOW };
