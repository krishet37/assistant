// Gated system/media control — mute, volume up/down, lock the screen, sleep. Only
// on an approved order (loggedGate, denies by default). All reversible; nothing
// destroys data. Volume/mute use the standard media keys (no dependency); lock
// and sleep use the documented Windows calls.
const { execFileSync } = require("child_process");
const { loggedGate } = require("../safety/gateLog");

function defaultRun(bin, args, { timeout = 8000 } = {}) {
  return execFileSync(bin, args, { timeout, windowsHide: true }).toString("utf8");
}
const sendKey = (run, code, times = 1) =>
  run("powershell", ["-NoProfile", "-NonInteractive", "-Command", `$w=New-Object -ComObject WScript.Shell; for($i=0;$i -lt ${times};$i++){ $w.SendKeys([char]${code}) }`]);

// Media key codes: 173 = mute toggle, 174 = volume down, 175 = volume up.
async function mute({ approve = async () => false, run = defaultRun } = {}) {
  const gate = loggedGate("media_control", approve);
  if (!(await gate({ action: "toggle mute" }))) return { ok: false, declined: true };
  try { sendKey(run, 173); return { ok: true, did: "mute toggled" }; } catch (e) { return { ok: false, error: String(e.message).slice(0, 100) }; }
}

async function adjustVolume({ direction = "up", steps = 4, approve = async () => false, run = defaultRun } = {}) {
  const gate = loggedGate("media_control", approve);
  const n = Math.max(1, Math.min(50, parseInt(steps, 10) || 4));
  if (!(await gate({ action: `volume ${direction} x${n}` }))) return { ok: false, declined: true };
  try { sendKey(run, direction === "down" ? 174 : 175, n); return { ok: true, did: `volume ${direction} x${n}` }; } catch (e) { return { ok: false, error: String(e.message).slice(0, 100) }; }
}

async function lockScreen({ approve = async () => false, run = defaultRun } = {}) {
  const gate = loggedGate("media_control", approve);
  if (!(await gate({ action: "lock the screen" }))) return { ok: false, declined: true };
  try { run("rundll32.exe", ["user32.dll,LockWorkStation"]); return { ok: true, did: "screen locked" }; } catch (e) { return { ok: false, error: String(e.message).slice(0, 100) }; }
}

async function sleep({ approve = async () => false, run = defaultRun } = {}) {
  const gate = loggedGate("media_control", approve);
  if (!(await gate({ action: "put the machine to sleep" }))) return { ok: false, declined: true };
  try { run("rundll32.exe", ["powrprof.dll,SetSuspendState", "0,1,0"]); return { ok: true, did: "sleeping" }; } catch (e) { return { ok: false, error: String(e.message).slice(0, 100) }; }
}

module.exports = { mute, adjustVolume, lockScreen, sleep };
