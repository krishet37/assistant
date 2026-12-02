// Gated file operations — find files (read-only) and organise a folder by file
// type (gated). Confined to the folders Friday may touch (src/sandbox/fileAccess
// allowedRoots: Desktop / Documents / Downloads / OneDrive), never overwrites an
// existing file, and every move goes through an approval gate that is journaled.
const fs = require("fs");
const path = require("path");
const { loggedGate } = require("../safety/gateLog");
const { allowedRoots } = require("../sandbox/fileAccess");

function withinAllowed(p, env = process.env) {
  const real = path.resolve(p);
  return allowedRoots(env).some((root) => {
    try {
      const rel = path.relative(fs.realpathSync(root), real);
      return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
    } catch {
      return false;
    }
  });
}

// Read-only: find files under a directory whose name matches a substring/glob-ish
// pattern. Bounded in count. Only inside allowed roots.
function findFiles(dir, pattern, { max = 200, env = process.env } = {}) {
  if (!withinAllowed(dir, env)) return { ok: false, error: `${dir} is outside the folders Friday may read` };
  const re = pattern ? new RegExp(String(pattern).replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*"), "i") : null;
  const out = [];
  const walk = (d, depth) => {
    if (out.length >= max || depth > 6) return;
    let entries = [];
    try { entries = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (out.length >= max) break;
      const full = path.join(d, e.name);
      if (e.isDirectory()) walk(full, depth + 1);
      else if (!re || re.test(e.name)) out.push(full);
    }
  };
  try { walk(dir, 0); return { ok: true, files: out, count: out.length }; }
  catch (e) { return { ok: false, error: String(e.message).slice(0, 100) }; }
}

// Gated: tidy a folder by moving files into subfolders by extension group
// (images/, documents/, audio/, video/, archives/, other/). Never overwrites.
const GROUPS = { images: ["jpg", "jpeg", "png", "gif", "webp", "bmp", "svg", "heic"], documents: ["pdf", "doc", "docx", "txt", "md", "xls", "xlsx", "ppt", "pptx", "csv"], audio: ["mp3", "wav", "flac", "m4a", "aac"], video: ["mp4", "mkv", "mov", "avi", "webm"], archives: ["zip", "rar", "7z", "tar", "gz"] };
function groupFor(ext) {
  for (const [g, exts] of Object.entries(GROUPS)) if (exts.includes(ext)) return g;
  return "other";
}

async function organizeByType(dir, { approve = async () => false, env = process.env, apply = fsApply } = {}) {
  if (!withinAllowed(dir, env)) return { ok: false, error: `${dir} is outside the folders Friday may touch` };
  let entries = [];
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return { ok: false, error: String(e.message).slice(0, 100) }; }
  const moves = [];
  for (const e of entries) {
    if (!e.isFile()) continue;
    const ext = path.extname(e.name).slice(1).toLowerCase();
    const group = groupFor(ext);
    moves.push({ from: path.join(dir, e.name), to: path.join(dir, group, e.name), group });
  }
  if (!moves.length) return { ok: true, moved: 0, note: "nothing to organise" };
  const gate = loggedGate("file_organize", approve);
  if (!(await gate({ action: `organise ${moves.length} file(s) in ${path.basename(dir)} into type folders`, count: moves.length }))) return { ok: false, declined: true };
  let moved = 0;
  const skipped = [];
  for (const m of moves) {
    try { if (apply(m)) moved++; else skipped.push(m.from); } catch { skipped.push(m.from); }
  }
  return { ok: true, moved, skipped: skipped.length, byGroup: moves.reduce((o, m) => ((o[m.group] = (o[m.group] || 0) + 1), o), {}) };
}

// Real move: create the group dir, move the file, NEVER overwrite. Injected for tests.
function fsApply(m) {
  if (fs.existsSync(m.to)) return false; // never overwrite
  fs.mkdirSync(path.dirname(m.to), { recursive: true });
  fs.renameSync(m.from, m.to);
  return true;
}

module.exports = { findFiles, organizeByType, groupFor, withinAllowed, GROUPS };
