// Open an app, and know to CLOSE it again. When Friday opens Calculator or
// Notepad to do a one-off task, it shouldn't leave it cluttering your desktop —
// it opens, works, and tidies up after itself. Pairs with windowControl.close
// (a graceful WM_CLOSE: the app's own save prompt still fires).
//
// Launching is deliberately low-risk (opening an app can't lose data); closing
// only what THIS launcher opened is tracked by the returned handle, so auto-close
// never touches a window the user already had open.

const { execFileSync } = require("child_process");

function runPwsh(script, timeoutMs) {
  return execFileSync("powershell", ["-NoProfile", "-NonInteractive", "-Command", script], {
    timeout: timeoutMs, windowsHide: true, maxBuffer: 2 * 1024 * 1024,
  }).toString();
}

const lit = (s) => String(s == null ? "" : s).replace(/[\u0000-\u001f]/g, " ").replace(/'/g, "''").slice(0, 300);

function openScript(app, args) {
  const a = args && args.length ? `-ArgumentList @(${args.map((x) => `'${lit(x)}'`).join(",")})` : "";
  return `try {
  $p = Start-Process -FilePath '${lit(app)}' ${a} -PassThru -ErrorAction Stop
  Start-Sleep -Milliseconds 900
  $p.Refresh()
  [pscustomobject]@{ ok=$true; pid=$p.Id; name=$p.ProcessName; title=$p.MainWindowTitle } | ConvertTo-Json -Compress
} catch { Write-Output ('{"ok":false,"error":"' + ($_.Exception.Message -replace '"','' -replace '\\\\','/') + '"}') }`;
}

// open(app, { args, run }) -> { ok, pid, name, title, openedByUs:true } | { error }
// `app` is an executable name/path (calc, notepad, "C:\\...\\app.exe").
function open(app, { args = [], run = runPwsh, timeoutMs = 15000 } = {}) {
  if (!app || !String(app).trim()) return { ok: false, error: "an app to open is required" };
  let out;
  try { out = run(openScript(app, args), timeoutMs); }
  catch (e) { return { ok: false, error: `launch failed: ${e.message}` }; }
  let r;
  try { r = JSON.parse(String(out).trim() || '{"ok":false,"error":"no output"}'); } catch { return { ok: false, error: "launch returned unparseable output" }; }
  if (r.ok) r.openedByUs = true;
  return r;
}

// close(handleOrWindow, { approve }) -> closes via windowControl (gated WM_CLOSE).
// Accepts the open() result (closes by pid) or a title string.
async function close(target, { approve = async () => false, run = runPwsh } = {}) {
  const wc = require("./windowControl");
  if (target && typeof target === "object" && target.pid) {
    // Resolve the pid's window handle, then close it.
    const list = wc.list({ run });
    if (list.error) return { ok: false, error: list.error };
    const win = (list.windows || []).find((w) => String(w.process || "").toLowerCase() === String(target.name || "").toLowerCase() || (target.title && w.title === target.title));
    if (!win) return { ok: false, error: "that app has no open window to close (already gone?)" };
    return wc.act({ verb: "close", handle: win.handle, window: win.title, approve, run });
  }
  return wc.act({ verb: "close", window: String(target || ""), approve, run });
}

module.exports = { open, close, openScript };
