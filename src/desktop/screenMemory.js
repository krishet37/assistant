// Screen memory / rewind — a photographic memory of what's been ON YOUR SCREEN.
// On each capture it reads the active window's text (src/desktop/screenIntel.js,
// free UIA — no OCR needed for native apps) and appends it with a timestamp, so
// later you can ask "what was that error I saw earlier?" or "the price on that
// page I closed" and rewind to the moment. Distinct from the FILE index (recall)
// and STATE snapshots (timeMachine): this remembers what you LOOKED at.
//
// The store path (FRIDAY_SCREEN_MEMORY_FILE) and the screen read are injected, so
// capture/query/prune are testable with no display and a temp file.

const fs = require("fs");
const path = require("path");

function file() {
  return process.env.FRIDAY_SCREEN_MEMORY_FILE || require("../friday/paths").dataPath("friday", "screen-memory.jsonl");
}

function load() {
  let raw;
  try { raw = fs.readFileSync(file(), "utf8"); } catch { return []; }
  // Parse line-by-line and skip any corrupt line (e.g. a partial write from a
  // crash) — one bad line must not wipe all the readable history.
  const out = [];
  for (const l of raw.split("\n")) { if (!l) continue; try { out.push(JSON.parse(l)); } catch { /* skip corrupt line */ } }
  return out;
}

function append(entry) {
  const f = file();
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.appendFileSync(f, JSON.stringify(entry) + "\n");
}

// Capture one snapshot of the screen's text into memory.
async function capture({ read, now = () => Date.now(), maxChars = 4000 } = {}) {
  let s;
  try { s = await (read || (() => require("./screenIntel").read()))(); }
  catch (e) { return { ok: false, error: e.message }; }
  const texts = ((s && (s.texts || s.elements || s.controls)) || [])
    .map((x) => (typeof x === "string" ? x : x.name || x.text || x.value))
    .filter(Boolean);
  const text = texts.join(" · ").slice(0, maxChars);
  if (!text.trim()) return { ok: false, note: "nothing readable on screen" };
  const entry = { at: now(), window: (s && (s.window || s.title)) || null, text };
  append(entry);
  return { ok: true, entry };
}

const stamp = (at) => ({ at, when: new Date(at).toISOString() });

// Search what you've seen. needle optional (empty -> recent), since/until are ms.
function query(q, { since = null, until = null, limit = 10 } = {}) {
  const needle = String(q || "").toLowerCase().trim();
  let rows = load();
  if (since) rows = rows.filter((r) => r.at >= since);
  if (until) rows = rows.filter((r) => r.at <= until);
  const hits = needle ? rows.filter((r) => String(r.text).toLowerCase().includes(needle)) : rows;
  return hits.slice(-limit).reverse().map((r) => ({ ...stamp(r.at), window: r.window, text: r.text }));
}

// Recent captures, newest first (a scrollable rewind).
function timeline({ limit = 10 } = {}) {
  return load().slice(-limit).reverse().map((r) => ({ ...stamp(r.at), window: r.window, preview: String(r.text).slice(0, 90) }));
}

// Entries within ±windowMs of a moment (what else was on screen around then).
function around(at, { windowMs = 60000, limit = 10 } = {}) {
  return load().filter((r) => Math.abs(r.at - at) <= windowMs).slice(0, limit).map((r) => ({ ...stamp(r.at), window: r.window, text: r.text }));
}

// Keep only the most recent `keep` entries.
function prune({ keep = 5000 } = {}) {
  const rows = load();
  if (rows.length <= keep) return { kept: rows.length, removed: 0 };
  fs.writeFileSync(file(), rows.slice(-keep).map((r) => JSON.stringify(r)).join("\n") + "\n");
  return { kept: keep, removed: rows.length - keep };
}

module.exports = { capture, query, timeline, around, prune, load, file };
