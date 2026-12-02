// Named window layouts — the Jarvis "set up my workspace" trick. Snap your
// windows the way you like once, say "save this as my work layout", and later
// "set up my work layout" puts every window back where it belongs. Free and
// deterministic: it records each window's position/size and restores by moving
// the matching window back. No model, no vision.
//
// Windows are matched across sessions by TITLE then PROCESS (handles change every
// launch), and a window that isn't open at restore time is simply skipped and
// reported — never an error. Built on windowControl (move is benign, ungated).

const fs = require("fs");
const path = require("path");
const wc = require("./windowControl");

const FILE = process.env.FRIDAY_LAYOUTS_FILE || path.join(__dirname, "..", "..", "data", "friday", "layouts.json");
const norm = (s) => String(s || "").toLowerCase().trim();

function readAll() {
  try { const o = JSON.parse(fs.readFileSync(FILE, "utf8")); return o && typeof o === "object" ? o : {}; }
  catch { return {}; }
}
function writeAll(map) { try { fs.mkdirSync(path.dirname(FILE), { recursive: true }); fs.writeFileSync(FILE, JSON.stringify(map, null, 2)); } catch {} }

// Which windows are worth saving: real, titled, non-shell, not minimized.
function realWindows(windows) {
  return (windows || []).filter((w) => w.title && w.title !== "Program Manager" && !w.minimized && w.w > 0 && w.h > 0);
}

// save(name, { run }) -> { ok, name, count } | { error }
function save(name, { run } = {}) {
  if (!name || !String(name).trim()) return { error: "a layout name is required" };
  const l = wc.list({ run });
  if (l.error) return { error: l.error };
  const windows = realWindows(l.windows).map((w) => ({ title: w.title, process: w.process, x: w.x, y: w.y, w: w.w, h: w.h }));
  if (!windows.length) return { error: "no open windows to save" };
  const map = readAll();
  map[norm(name)] = { name: String(name).trim(), windows, saved: Date.now() };
  writeAll(map);
  return { ok: true, name: String(name).trim(), count: windows.length };
}

// restore(name, { run }) -> { ok, restored:[titles], missing:[titles] } | { error }
async function restore(name, { run } = {}) {
  const layout = readAll()[norm(name)];
  if (!layout) return { error: `no layout called "${name}" (have: ${Object.keys(readAll()).join(", ") || "none"})` };
  const live = wc.list({ run });
  if (live.error) return { error: live.error };
  const open = live.windows || [];
  const restored = [], missing = [];
  for (const saved of layout.windows) {
    // Match the live window by exact title, then by process name.
    let win = open.find((w) => norm(w.title) === norm(saved.title));
    if (!win) win = open.find((w) => saved.process && norm(w.process) === norm(saved.process));
    if (!win) { missing.push(saved.title); continue; }
    const r = await wc.act({ verb: "move", handle: win.handle, window: win.title, x: saved.x, y: saved.y, w: saved.w, h: saved.h, run });
    if (r && r.ok) restored.push(win.title); else missing.push(saved.title);
  }
  return { ok: restored.length > 0, restored, missing, name: layout.name };
}

function list() {
  return Object.values(readAll()).map((l) => ({ name: l.name, windows: l.windows.length, saved: l.saved }));
}
function forget(name) { const map = readAll(); const had = !!map[norm(name)]; delete map[norm(name)]; writeAll(map); return had; }

module.exports = { save, restore, list, forget, realWindows, FILE };
