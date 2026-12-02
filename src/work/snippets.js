// Snippet manager — save the bits of text you retype all day (your address, a
// standard reply, a code block, a signature) under a short name, then recall or
// paste them instantly. Free, local, persistent. Pairs with keyboard.type to
// "paste" a snippet into the focused app, and supports {{date}}/{{time}} tokens
// so a snippet can stamp the current date. Env-overridable path -> testable.

const fs = require("fs");
const path = require("path");

const FILE = process.env.FRIDAY_SNIPPETS_FILE || path.join(__dirname, "..", "..", "data", "friday", "snippets.json");
const norm = (s) => String(s || "").toLowerCase().trim();

function readAll() {
  try { const o = JSON.parse(fs.readFileSync(FILE, "utf8")); return o && typeof o === "object" ? o : {}; }
  catch { return {}; }
}
function writeAll(map) { try { fs.mkdirSync(path.dirname(FILE), { recursive: true }); fs.writeFileSync(FILE, JSON.stringify(map, null, 2)); } catch {} }

// Expand {{date}}, {{time}}, {{datetime}} tokens at recall time.
function expand(text) {
  const now = new Date();
  return String(text || "")
    .replace(/\{\{\s*date\s*\}\}/gi, now.toLocaleDateString())
    .replace(/\{\{\s*time\s*\}\}/gi, now.toLocaleTimeString())
    .replace(/\{\{\s*datetime\s*\}\}/gi, now.toLocaleString());
}

// save(name, text) -> { ok, name, chars } | { error }
function save(name, text) {
  if (!name || !String(name).trim()) return { error: "a snippet name is required" };
  if (text == null || String(text) === "") return { error: "snippet text is required" };
  const map = readAll();
  map[norm(name)] = { name: String(name).trim(), text: String(text), saved: Date.now(), uses: (map[norm(name)] && map[norm(name)].uses) || 0 };
  writeAll(map);
  return { ok: true, name: String(name).trim(), chars: String(text).length };
}

// get(name, { expand }) -> { name, text } | null. Bumps the use count.
function get(name, { expandTokens = true } = {}) {
  const map = readAll(); const s = map[norm(name)];
  if (!s) return null;
  s.uses = (s.uses || 0) + 1; s.lastUsed = Date.now(); writeAll(map);
  return { name: s.name, text: expandTokens ? expand(s.text) : s.text };
}

function list() { return Object.values(readAll()).map((s) => ({ name: s.name, preview: String(s.text).slice(0, 60), chars: String(s.text).length, uses: s.uses || 0 })).sort((a, b) => b.uses - a.uses); }
function forget(name) { const map = readAll(); const had = !!map[norm(name)]; delete map[norm(name)]; writeAll(map); return had; }

module.exports = { save, get, list, forget, expand, FILE };
