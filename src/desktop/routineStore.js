// Named routines — the Jarvis "good morning" macro. Teach Friday a phrase once
// ("remember 'start work' as: open notepad, set up my work layout, free up RAM")
// and then just say "do my start-work routine" to run the whole sequence. Each
// routine is an ordered list of plain-English machine sub-goals; running it feeds
// each sub-goal back through the desktop router (so a routine can mix snapping,
// opening apps, freeing RAM, replaying skills — anything the router handles).
//
// This module is only the durable store (like layouts/skillStore). The runner
// lives in desktopRouter so a routine composes the very same capabilities.
// Env-overridable path -> testable with a temp file.

const fs = require("fs");
const path = require("path");

const FILE = process.env.FRIDAY_ROUTINES_FILE || path.join(__dirname, "..", "..", "data", "friday", "routines.json");
const norm = (s) => String(s || "").toLowerCase().trim();

function readAll() {
  try { const o = JSON.parse(fs.readFileSync(FILE, "utf8")); return o && typeof o === "object" ? o : {}; }
  catch { return {}; }
}
function writeAll(map) { try { fs.mkdirSync(path.dirname(FILE), { recursive: true }); fs.writeFileSync(FILE, JSON.stringify(map, null, 2)); } catch {} }

// Split a free-text routine body into ordered steps: "open notepad, set up my
// work layout and free up RAM" -> three steps. Splits on commas, " then ", and a
// trailing " and ".
function parseSteps(body) {
  return String(body || "")
    .split(/\s*,\s*|\s+then\s+|\s+and\s+then\s+/i)
    .flatMap((s) => s.split(/\s+and\s+/i))
    .map((s) => s.trim())
    .filter(Boolean);
}

// save(name, bodyOrSteps) -> { ok, name, steps } | { error }
function save(name, bodyOrSteps) {
  if (!name || !String(name).trim()) return { error: "a routine name is required" };
  const steps = Array.isArray(bodyOrSteps) ? bodyOrSteps.map((s) => String(s).trim()).filter(Boolean) : parseSteps(bodyOrSteps);
  if (!steps.length) return { error: "a routine needs at least one step (e.g. \"open notepad, set up my work layout\")" };
  const map = readAll();
  map[norm(name)] = { name: String(name).trim(), steps, saved: Date.now(), runs: (map[norm(name)] && map[norm(name)].runs) || 0 };
  writeAll(map);
  return { ok: true, name: String(name).trim(), steps };
}

function get(name) { return readAll()[norm(name)] || null; }
function list() { return Object.values(readAll()).map((r) => ({ name: r.name, steps: r.steps, runs: r.runs || 0 })); }
function forget(name) { const map = readAll(); const had = !!map[norm(name)]; delete map[norm(name)]; writeAll(map); return had; }
function recordRun(name) { const map = readAll(); const r = map[norm(name)]; if (r) { r.runs = (r.runs || 0) + 1; r.lastRun = Date.now(); writeAll(map); } return r; }

module.exports = { save, get, list, forget, recordRun, parseSteps, FILE };
