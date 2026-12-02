// Direct mouse / cursor control — the hands for anything UIA can't name: a
// canvas, a map, a game, a precise drag, a scroll. UIA (src/desktop/uia.js) is
// still preferred where an element HAS a name (reliable, free, no pixels); this
// is the fallback for raw pixel work.
//
// Safety: MOVE, POSITION and SCROLL are benign (they don't commit anything) and
// run free. CLICK, DOUBLE-CLICK, RIGHT-CLICK and DRAG can trigger actions, so
// they're GATED (loggedGate) and name exactly where they'll click. Built on
// Win32 (SetCursorPos/GetCursorPos/mouse_event) via PowerShell; runner injected
// so the script-building is testable with no OS.

const { execFileSync } = require("child_process");
const { loggedGate } = require("../safety/gateLog");

function runPwsh(script, timeoutMs) {
  return execFileSync("powershell", ["-NoProfile", "-NonInteractive", "-Command", script], {
    timeout: timeoutMs, windowsHide: true, maxBuffer: 1024 * 1024,
  }).toString();
}

const PRELUDE = `Add-Type @'
using System;using System.Runtime.InteropServices;
public class SgM {
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x,int y);
  [DllImport("user32.dll")] public static extern bool GetCursorPos(out POINT p);
  [DllImport("user32.dll")] public static extern void mouse_event(uint f,uint x,uint y,uint d,int e);
  [StructLayout(LayoutKind.Sequential)] public struct POINT { public int X; public int Y; }
}
'@;`;

// mouse_event flags.
const EV = { leftDown: 0x02, leftUp: 0x04, rightDown: 0x08, rightUp: 0x10, midDown: 0x20, midUp: 0x40, wheel: 0x0800 };
const BTN = { left: [EV.leftDown, EV.leftUp], right: [EV.rightDown, EV.rightUp], middle: [EV.midDown, EV.midUp] };
const I = (n) => Math.trunc(Number(n) || 0);

function moveScript(x, y) { return `${PRELUDE}[void][SgM]::SetCursorPos(${I(x)}, ${I(y)}); Write-Output '{"ok":true}'`; }
function positionScript() { return `${PRELUDE}$p=New-Object SgM+POINT; [void][SgM]::GetCursorPos([ref]$p); Write-Output ('{"x":' + $p.X + ',"y":' + $p.Y + '}')`; }
function clickScript(button, x, y, dbl) {
  const [down, up] = BTN[button] || BTN.left;
  const move = Number.isFinite(Number(x)) && Number.isFinite(Number(y)) ? `[void][SgM]::SetCursorPos(${I(x)}, ${I(y)}); Start-Sleep -Milliseconds 30;` : "";
  const one = `[SgM]::mouse_event(${down},0,0,0,0); Start-Sleep -Milliseconds 30; [SgM]::mouse_event(${up},0,0,0,0)`;
  return `${PRELUDE}${move}${one};${dbl ? ` Start-Sleep -Milliseconds 40; ${one};` : ""} Write-Output '{"ok":true}'`;
}
function scrollScript(notches) {
  const delta = I(notches) * 120; // one wheel notch = 120
  return `${PRELUDE}[SgM]::mouse_event(${EV.wheel},0,0,${delta < 0 ? "[uint32](4294967296 + " + delta + ")" : "[uint32]" + delta},0); Write-Output '{"ok":true}'`;
}
function dragScript(x1, y1, x2, y2) {
  return `${PRELUDE}[void][SgM]::SetCursorPos(${I(x1)}, ${I(y1)}); Start-Sleep -Milliseconds 40; [SgM]::mouse_event(${EV.leftDown},0,0,0,0); Start-Sleep -Milliseconds 60; [void][SgM]::SetCursorPos(${I(x2)}, ${I(y2)}); Start-Sleep -Milliseconds 60; [SgM]::mouse_event(${EV.leftUp},0,0,0,0); Write-Output '{"ok":true}'`;
}

function parse(out) { try { return JSON.parse(String(out).trim() || '{"ok":false,"error":"no output"}'); } catch { return { ok: false, error: "mouse returned unparseable output" }; } }

// --- benign (free) ---
function move({ x, y, run = runPwsh, timeoutMs = 8000 } = {}) {
  if (!Number.isFinite(Number(x)) || !Number.isFinite(Number(y))) return { ok: false, error: "x and y are required" };
  try { return parse(run(moveScript(x, y), timeoutMs)); } catch (e) { return { ok: false, error: `move failed: ${e.message}` }; }
}
function position({ run = runPwsh, timeoutMs = 8000 } = {}) {
  try { const r = parse(run(positionScript(), timeoutMs)); return (typeof r.x === "number") ? r : { ok: false, error: "couldn't read cursor position" }; }
  catch (e) { return { ok: false, error: `position failed: ${e.message}` }; }
}
function scroll({ notches = -3, direction, run = runPwsh, timeoutMs = 8000 } = {}) {
  let n = I(notches);
  if (direction === "down") n = -Math.abs(n || 3);
  else if (direction === "up") n = Math.abs(n || 3);
  try { return parse(run(scrollScript(n), timeoutMs)); } catch (e) { return { ok: false, error: `scroll failed: ${e.message}` }; }
}

// --- gated (can trigger actions) ---
async function click({ x, y, button = "left", double = false, run = runPwsh, approve = async () => false, timeoutMs = 8000 } = {}) {
  if (!BTN[button]) return { ok: false, error: `button must be left, right or middle` };
  const where = Number.isFinite(Number(x)) && Number.isFinite(Number(y)) ? `at (${I(x)}, ${I(y)})` : "at the current position";
  const gate = loggedGate("mouse_click", approve);
  if (!(await gate({ action: `${double ? "double-" : ""}${button}-click ${where}` }))) return { ok: false, declined: true, error: `the ${button}-click wasn't approved` };
  try { return parse(run(clickScript(button, x, y, double), timeoutMs)); } catch (e) { return { ok: false, error: `click failed: ${e.message}` }; }
}
async function drag({ from, to, run = runPwsh, approve = async () => false, timeoutMs = 10000 } = {}) {
  if (!from || !to || !Number.isFinite(Number(from.x)) || !Number.isFinite(Number(to.x))) return { ok: false, error: "from{x,y} and to{x,y} are required" };
  const gate = loggedGate("mouse_drag", approve);
  if (!(await gate({ action: `drag from (${I(from.x)}, ${I(from.y)}) to (${I(to.x)}, ${I(to.y)})` }))) return { ok: false, declined: true, error: "the drag wasn't approved" };
  try { return parse(run(dragScript(from.x, from.y, to.x, to.y), timeoutMs)); } catch (e) { return { ok: false, error: `drag failed: ${e.message}` }; }
}

module.exports = { move, position, scroll, click, drag, moveScript, positionScript, clickScript, scrollScript, dragScript, EV, BTN };
