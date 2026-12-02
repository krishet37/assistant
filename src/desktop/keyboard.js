// Direct keyboard control — the other hand. Type literal text into the focused
// control, or press a shortcut (Ctrl+S, Alt+Tab, Enter). Pairs with uia.js
// (prefer setValue on a NAMED field when one exists) and mouse.js; this is for
// focused free-text entry and app shortcuts.
//
// Safety: typing and key chords both ENTER DATA or TRIGGER actions, so both are
// GATED (loggedGate). Friday must NEVER type a password or secret here — the app
// operator stops at any login/password field and asks the user; this capability
// is for ordinary text and shortcuts only. The Windows key is not supported by
// the SendKeys backend (window snapping uses Win32 directly, not the Win key).
//
// Built on System.Windows.Forms.SendKeys via PowerShell; runner injected so the
// escaping and chord translation are testable with no OS.

const { execFileSync } = require("child_process");
const { loggedGate } = require("../safety/gateLog");

function runPwsh(script, timeoutMs) {
  return execFileSync("powershell", ["-NoProfile", "-NonInteractive", "-STA", "-Command", script], {
    timeout: timeoutMs, windowsHide: true, maxBuffer: 1024 * 1024,
  }).toString();
}

// Escape literal text for SendKeys: these chars are operators and must be wrapped
// in braces to be typed literally.
function escapeText(text) {
  return String(text == null ? "" : text).replace(/[+^%~(){}\[\]]/g, (c) => `{${c}}`);
}

const NAMED = {
  enter: "ENTER", return: "ENTER", tab: "TAB", esc: "ESC", escape: "ESC", space: " ",
  up: "UP", down: "DOWN", left: "LEFT", right: "RIGHT", home: "HOME", end: "END",
  pageup: "PGUP", pagedown: "PGDN", del: "DEL", delete: "DEL", backspace: "BACKSPACE", bksp: "BACKSPACE", insert: "INSERT",
};
for (let i = 1; i <= 12; i++) NAMED["f" + i] = "F" + i;

// Translate "ctrl+shift+s" -> "^+s", "alt+tab" -> "%{TAB}". Returns { sendkeys }
// or { error } (unknown key, or the unsupported Windows key).
function toSendKeys(combo) {
  const parts = String(combo || "").toLowerCase().split("+").map((s) => s.trim()).filter(Boolean);
  if (!parts.length) return { error: "no key given" };
  const key = parts.pop();
  let mods = "";
  for (const m of parts) {
    if (m === "ctrl" || m === "control") mods += "^";
    else if (m === "alt") mods += "%";
    else if (m === "shift") mods += "+";
    else if (m === "win" || m === "windows" || m === "meta" || m === "cmd") return { error: "the Windows key isn't supported by the keyboard backend" };
    else return { error: `unknown modifier "${m}"` };
  }
  let k;
  if (NAMED[key]) k = `{${NAMED[key]}}`;
  else if (key.length === 1) k = /[+^%~(){}\[\]]/.test(key) ? `{${key}}` : key;
  else return { error: `unknown key "${key}"` };
  return { sendkeys: mods + k };
}

function typeScript(text) {
  return `Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.SendKeys]::SendWait('${escapeText(text).replace(/'/g, "''")}'); Write-Output '{"ok":true}'`;
}
function pressScript(sendkeys) {
  return `Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.SendKeys]::SendWait('${sendkeys.replace(/'/g, "''")}'); Write-Output '{"ok":true}'`;
}

function parse(out) { try { return JSON.parse(String(out).trim() || '{"ok":false,"error":"no output"}'); } catch { return { ok: false, error: "keyboard returned unparseable output" }; } }

// type({ text, approve, run }) -> { ok } | { error }. Gated.
async function type({ text, approve = async () => false, run = runPwsh, timeoutMs = 10000 } = {}) {
  if (text == null || text === "") return { ok: false, error: "text is required" };
  const gate = loggedGate("keyboard_type", approve);
  if (!(await gate({ action: `type ${String(text).length} char(s): "${String(text).slice(0, 40)}${String(text).length > 40 ? "…" : ""}"` }))) return { ok: false, declined: true, error: "typing wasn't approved" };
  try { return parse(run(typeScript(text), timeoutMs)); } catch (e) { return { ok: false, error: `type failed: ${e.message}` }; }
}

// press({ combo, approve, run }) -> { ok } | { error }. Gated.
async function press({ combo, approve = async () => false, run = runPwsh, timeoutMs = 8000 } = {}) {
  const sk = toSendKeys(combo);
  if (sk.error) return { ok: false, error: sk.error };
  const gate = loggedGate("keyboard_press", approve);
  if (!(await gate({ action: `press ${combo}` }))) return { ok: false, declined: true, error: `pressing ${combo} wasn't approved` };
  try { return parse(run(pressScript(sk.sendkeys), timeoutMs)); } catch (e) { return { ok: false, error: `press failed: ${e.message}` }; }
}

module.exports = { type, press, toSendKeys, escapeText, typeScript, pressScript, NAMED };
