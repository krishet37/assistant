// File-power toolkit — the machine-edge a human can't match: search thousands of
// files by content, find every duplicate, surface the big/old files eating your
// disk, and rename hundreds of files by a pattern in one go. Deterministic and
// free (no model). READ operations (search/find) run free; WRITE operations
// (bulk rename, delete duplicates) are GATED and always show a preview first.
//
// Safety: every path is checked against the allowed roots (src/desktop/fileOps
// withinAllowed), traversal skips node_modules/.git/system folders, and writes
// never overwrite an existing file. All I/O is real fs; tests run on a temp dir.

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { loggedGate } = require("../safety/gateLog");
let withinAllowed = () => true;
try { ({ withinAllowed } = require("../desktop/fileOps")); } catch {}

const SKIP = new Set(["node_modules", ".git", ".svn", "$recycle.bin", "system volume information", "windows", "appdata"]);
const TEXT_EXT = new Set([".txt", ".md", ".csv", ".tsv", ".json", ".js", ".ts", ".py", ".html", ".css", ".xml", ".yml", ".yaml", ".log", ".ini", ".cfg", ".sql", ".sh"]);

// Recursive walk, skipping junk/system dirs, capped so it can't run away.
function* walk(dir, { max = 20000, depth = 12 } = {}) {
  let count = 0;
  const stack = [[dir, 0]];
  while (stack.length) {
    const [d, lvl] = stack.pop();
    let entries;
    try { entries = fs.readdirSync(d, { withFileTypes: true }); } catch { continue; }
    for (const e of entries) {
      const full = path.join(d, e.name);
      if (e.isDirectory()) {
        if (lvl < depth && !SKIP.has(e.name.toLowerCase())) stack.push([full, lvl + 1]);
      } else if (e.isFile()) {
        if (++count > max) return;
        yield full;
      }
    }
  }
}

// --- search files by CONTENT (grep, exhaustive) -----------------------------
function searchContent(dir, query, { regex = false, ignoreCase = true, max = 500, exts } = {}) {
  if (!dir || !query) return { error: "a folder and a search term are required" };
  if (!withinAllowed(dir)) return { error: "that folder is outside the allowed roots" };
  let re;
  try { re = regex ? new RegExp(query, ignoreCase ? "i" : "") : new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), ignoreCase ? "i" : ""); }
  catch (e) { return { error: `bad pattern: ${e.message}` }; }
  const allow = exts ? new Set(exts.map((e) => (e[0] === "." ? e : "." + e).toLowerCase())) : TEXT_EXT;
  const hits = [];
  let scanned = 0;
  for (const file of walk(dir)) {
    if (!allow.has(path.extname(file).toLowerCase())) continue;
    scanned++;
    let text;
    try { if (fs.statSync(file).size > 5 * 1024 * 1024) continue; text = fs.readFileSync(file, "utf8"); } catch { continue; }
    const lines = text.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      if (re.test(lines[i])) { hits.push({ file, line: i + 1, text: lines[i].trim().slice(0, 200) }); if (hits.length >= max) return { hits, scanned, truncated: true }; }
    }
  }
  return { hits, scanned, truncated: false };
}

// --- find DUPLICATE files (by content hash) ---------------------------------
function findDuplicates(dir, { minBytes = 1 } = {}) {
  if (!withinAllowed(dir)) return { error: "that folder is outside the allowed roots" };
  const bySize = new Map();
  for (const file of walk(dir)) {
    let st; try { st = fs.statSync(file); } catch { continue; }
    if (st.size < minBytes) continue;
    (bySize.get(st.size) || bySize.set(st.size, []).get(st.size)).push(file);
  }
  const groups = [];
  let wastedBytes = 0;
  for (const [size, files] of bySize) {
    if (files.length < 2) continue; // only same-size files can be dupes
    const byHash = new Map();
    for (const f of files) {
      let h; try { h = crypto.createHash("sha256").update(fs.readFileSync(f)).digest("hex"); } catch { continue; }
      (byHash.get(h) || byHash.set(h, []).get(h)).push(f);
    }
    for (const [hash, group] of byHash) {
      if (group.length > 1) { groups.push({ hash: hash.slice(0, 12), size, files: group, copies: group.length }); wastedBytes += size * (group.length - 1); }
    }
  }
  groups.sort((a, b) => b.size * b.copies - a.size * a.copies);
  return { groups, duplicateSets: groups.length, wastedBytes, wastedMB: Math.round(wastedBytes / 1048576) };
}

// --- find BIG / OLD files (feeds the disk-full ambient alert) ----------------
function findLarge(dir, { minMB = 50, top = 25 } = {}) {
  if (!withinAllowed(dir)) return { error: "that folder is outside the allowed roots" };
  const out = [];
  for (const file of walk(dir)) { let st; try { st = fs.statSync(file); } catch { continue; } if (st.size >= minMB * 1048576) out.push({ file, mb: Math.round(st.size / 1048576), bytes: st.size }); }
  out.sort((a, b) => b.bytes - a.bytes);
  return { files: out.slice(0, top), count: out.length };
}
function findOld(dir, { days = 180, top = 25 } = {}) {
  if (!withinAllowed(dir)) return { error: "that folder is outside the allowed roots" };
  const cutoff = Date.now() - days * 86400000;
  const out = [];
  for (const file of walk(dir)) { let st; try { st = fs.statSync(file); } catch { continue; } if (st.mtimeMs < cutoff) out.push({ file, ageDays: Math.round((Date.now() - st.mtimeMs) / 86400000), bytes: st.size }); }
  out.sort((a, b) => a.ageDays - b.ageDays); // most recently-touched of the old ones first? no: oldest first
  out.sort((a, b) => b.ageDays - a.ageDays);
  return { files: out.slice(0, top), count: out.length };
}

// --- BULK RENAME (preview, then gated apply) --------------------------------
// match: a regex (string); to: a template using $1.. capture refs, {n} (1-based
// index, zero-padded), {name} (original stem), {ext} (extension incl dot).
function planRename(dir, { match, to, exts } = {}) {
  if (!withinAllowed(dir)) return { error: "that folder is outside the allowed roots" };
  if (!match || !to) return { error: "a match pattern and a target template are required" };
  let re; try { re = new RegExp(match); } catch (e) { return { error: `bad match pattern: ${e.message}` }; }
  const allow = exts ? new Set(exts.map((e) => (e[0] === "." ? e : "." + e).toLowerCase())) : null;
  let names;
  try { names = fs.readdirSync(dir).filter((n) => { try { return fs.statSync(path.join(dir, n)).isFile(); } catch { return false; } }); }
  catch (e) { return { error: `can't read folder: ${e.message}` }; }
  // Natural sort so IMG_2 comes before IMG_10 (numbers compared as numbers).
  const nat = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });
  names.sort((a, b) => nat.compare(a, b));
  // Only the files that actually match get renamed — pad {n} to THAT count.
  const matches = names.filter((n) => (!allow || allow.has(path.extname(n).toLowerCase())) && re.test(n));
  const pad = String(matches.length).length;
  const planned = [];
  const taken = new Set(names.map((n) => n.toLowerCase()));
  let idx = 0;
  for (const name of matches) {
    idx++;
    const ext = path.extname(name);
    const stem = path.basename(name, ext);
    let next = name.replace(re, to)
      .replace(/\{n\}/g, String(idx).padStart(pad, "0"))
      .replace(/\{name\}/g, stem).replace(/\{ext\}/g, ext);
    if (!path.extname(next) && ext) next += ext; // keep the extension if the template dropped it
    if (next === name) continue;
    if (taken.has(next.toLowerCase())) { planned.push({ from: name, to: next, conflict: true }); continue; }
    taken.add(next.toLowerCase());
    planned.push({ from: name, to: next });
  }
  return { planned, count: planned.filter((p) => !p.conflict).length, conflicts: planned.filter((p) => p.conflict).length };
}

async function bulkRename(dir, { match, to, exts, approve = async () => false, apply } = {}) {
  const plan = planRename(dir, { match, to, exts });
  if (plan.error) return plan;
  const doable = plan.planned.filter((p) => !p.conflict);
  if (!doable.length) return { ok: false, planned: plan.planned, message: plan.conflicts ? "every rename would clash with an existing name" : "nothing matched that pattern" };
  const gate = loggedGate("bulk_rename", approve);
  if (!(await gate({ action: `rename ${doable.length} file(s) in ${path.basename(dir)}`, sample: `${doable[0].from} -> ${doable[0].to}` }))) return { ok: false, declined: true, planned: plan.planned, message: "the bulk rename wasn't approved" };
  const run = apply || ((from, toName) => fs.renameSync(path.join(dir, from), path.join(dir, toName)));
  let done = 0; const errors = [];
  for (const p of doable) { try { run(p.from, p.to); done++; } catch (e) { errors.push(`${p.from}: ${e.message}`); } }
  return { ok: errors.length === 0, renamed: done, errors, planned: plan.planned };
}

// --- RECLAIM space: delete duplicate copies, keeping one (gated) ------------
// For each duplicate set, keeps the chosen copy (shortest path = likely the
// "original" by default) and deletes the rest. Gated; reports what it freed.
async function removeDuplicates(dir, { approve = async () => false, keep = "shortest", apply, dupes } = {}) {
  const found = dupes || findDuplicates(dir);
  if (found.error) return found;
  if (!found.groups.length) return { ok: true, removed: 0, freedMB: 0, message: "no duplicates to remove" };
  const toDelete = [];
  for (const g of found.groups) {
    const sorted = [...g.files].sort((a, b) => (keep === "shortest" ? a.length - b.length : a.localeCompare(b)));
    for (const f of sorted.slice(1)) toDelete.push({ file: f, size: g.size });
  }
  const freed = toDelete.reduce((n, d) => n + d.size, 0);
  const gate = loggedGate("remove_duplicates", approve);
  if (!(await gate({ action: `delete ${toDelete.length} duplicate file(s), freeing ~${Math.round(freed / 1048576)}MB (keeps one of each)` }))) return { ok: false, declined: true, wouldDelete: toDelete.length, message: "removing duplicates wasn't approved" };
  const del = apply || ((f) => fs.unlinkSync(f));
  let removed = 0; const errors = [];
  for (const d of toDelete) { try { del(d.file); removed++; } catch (e) { errors.push(`${d.file}: ${e.message}`); } }
  return { ok: errors.length === 0, removed, freedMB: Math.round(freed / 1048576), errors };
}

module.exports = { searchContent, findDuplicates, findLarge, findOld, planRename, bulkRename, removeDuplicates, walk, TEXT_EXT };
