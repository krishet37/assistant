// Draw-on-screen overlay bridge (#1) — the Node side. Friday draws rings, arrows,
// boxes and labels over the WHOLE screen by writing shape commands to a small
// file; a transparent, click-through Electron window (ui/overlay.html) watches
// that file and renders them on a canvas. This is the glowing highlight the
// point-cursor / visible-automation use ("this button here, sir"), and the draw
// surface for "teach me". The file protocol is deterministic -> testable; the
// actual pixels need the overlay window running.

const fs = require("fs");
const path = require("path");

const FILE = process.env.FRIDAY_OVERLAY_FILE || path.join(__dirname, "..", "..", "data", "friday", "overlay.json");

// Write the current set of shapes with a generation stamp so the renderer knows
// it changed. Each call REPLACES the overlay (pass [] / clear() to erase).
function write(shapes = []) {
  try { fs.mkdirSync(path.dirname(FILE), { recursive: true }); fs.writeFileSync(FILE, JSON.stringify({ gen: Date.now(), shapes })); return { ok: true, shapes: shapes.length }; }
  catch (e) { return { ok: false, error: e.message }; }
}
function clear() { return write([]); }

// Shape builders (coordinates are screen pixels; the renderer maps 1:1).
const ring = (x, y, { r = 44, color = "#00e0ff", width = 4, label } = {}) => ({ type: "ring", x, y, r, color, width, label });
const arrow = (from, to, { color = "#00e0ff", width = 4, label } = {}) => ({ type: "arrow", x1: from.x, y1: from.y, x2: to.x, y2: to.y, color, width, label });
const box = (x, y, w, h, { color = "#00e0ff", width = 3, label } = {}) => ({ type: "box", x, y, w, h, color, width, label });
const label = (x, y, text, { color = "#00e0ff" } = {}) => ({ type: "label", x, y, text, color });

// Convenience: highlight a rectangle (e.g. a UIA element) with a ring at its
// center + an optional label — what visibleActor's highlight hook calls.
function highlight({ x, y, w = 0, h = 0, label: text } = {}, { ms } = {}) {
  const cx = Math.round(x + w / 2), cy = Math.round(y + h / 2);
  const shapes = [ring(cx, cy, { r: Math.max(30, Math.round(Math.max(w, h) / 2) + 12), label: text })];
  const r = write(shapes);
  if (ms) setTimeout(clear, ms);
  return r;
}

// show(shapes, { ms }) — draw arbitrary shapes, optionally auto-clearing after ms.
function show(shapes, { ms } = {}) { const r = write(shapes); if (ms) setTimeout(clear, Math.max(100, ms)); return r; }

module.exports = { write, clear, show, highlight, ring, arrow, box, label, FILE };
