// Safe file editing — Friday never changes a file without keeping the original.
//
//   edit / update   shows you the change (a diff), asks yes/no, COPIES the
//                   original into <data>/backups/, then writes the new version
//                   and checks it landed. Afterwards it asks whether to delete
//                   that copy — "no" (the default) keeps it.
//   delete          asks, then MOVES the file into backups (recoverable).
//   restore         puts a backup back (and backs up the current version first).
//   delete backup   the only permanent delete, and it asks first.
//
// Works on text files (txt, md, csv, json, xml, html, log, ini, yaml, code...).
// Word / Excel / PowerPoint files: Friday makes the backup copy and opens the
// file for you to edit in its own app.
// Only inside the folders Friday may touch (Desktop, Documents, Downloads,
// OneDrive — or FRIDAY_FILE_ROOTS). Every decision is journaled.

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { dataPath, readJson, writeJson, withLock, dataDir } = require("../friday/paths");
const { loggedGate } = require("../safety/gateLog");
const { withinAllowed } = require("../desktop/fileOps");
const { diffText } = require("./diff");

const TEXT_EXT = new Set([".txt", ".md", ".csv", ".tsv", ".json", ".xml", ".html", ".htm", ".css", ".js", ".ts", ".py", ".log", ".ini", ".cfg", ".conf", ".yaml", ".yml", ".sql", ".bat", ".ps1", ".sh", ".env", ".vtt", ".srt", ".tex", ".rtf"]);
const OFFICE_EXT = new Set([".docx", ".doc", ".xlsx", ".xlsm", ".xls", ".pptx", ".ppt"]);
const MAX_BYTES = 5 * 1024 * 1024;

const manifestFile = () => dataPath("backups", "manifest.json");
const backupsRoot = () => path.join(dataDir(), "backups");
const loadManifest = () => readJson(manifestFile(), []);
const pad = (n) => String(n).padStart(2, "0");
const stamp = (d = new Date()) => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;

function check(file, env) {
  const p = path.resolve(String(file || "").replace(/^["']|["']$/g, ""));
  if (!withinAllowed(p, env)) return { error: `${p} is outside the folders Friday may change (Desktop, Documents, Downloads, OneDrive — or set FRIDAY_FILE_ROOTS)` };
  return { path: p };
}

function readText(p) {
  const st = fs.statSync(p);
  if (!st.isFile()) throw new Error(`${p} is not a file`);
  if (st.size > MAX_BYTES) throw new Error(`${path.basename(p)} is over 5 MB — too big to edit safely here`);
  const buf = fs.readFileSync(p);
  if (buf.includes(0)) throw new Error(`${path.basename(p)} looks binary — Friday only edits text files`);
  return buf.toString("utf8");
}

// Copy the original into backups. Returns the manifest entry.
function makeBackup(p, reason) {
  return withLock(manifestFile(), () => {
    const id = `b${stamp()}${crypto.randomBytes(2).toString("hex")}`;
    const dir = path.join(backupsRoot(), id);
    fs.mkdirSync(dir, { recursive: true });
    const dest = path.join(dir, path.basename(p));
    fs.copyFileSync(p, dest, fs.constants.COPYFILE_EXCL);
    const st = fs.statSync(p);
    try { fs.utimesSync(dest, st.atime, st.mtime); } catch {}
    const entry = { id, original: p, backup: dest, bytes: st.size, at: new Date().toISOString(), reason, status: "kept" };
    const m = loadManifest(); m.push(entry); writeJson(manifestFile(), m);
    return entry;
  });
}
function setStatus(id, status) {
  return withLock(manifestFile(), () => { const m = loadManifest(); const e = m.find((x) => x.id === id); if (e) { e.status = status; e.changedAt = new Date().toISOString(); } writeJson(manifestFile(), m); return e; });
}

// The new text for an edit op (pure).
//   { op:"replace", find, with, all }  { op:"append", text }  { op:"prepend", text }
//   { op:"write", text }               { op:"replace-line", line, text }
function applyOp(before, op) {
  const eol = /\r\n/.test(before) ? "\r\n" : "\n";
  const fix = (t) => String(t == null ? "" : t).replace(/\r?\n/g, eol);
  switch (op.op) {
    case "replace": {
      if (!op.find) throw new Error("what should I replace?");
      if (!before.includes(op.find)) throw new Error(`couldn't find "${String(op.find).slice(0, 60)}" in the file`);
      return op.all ? before.split(op.find).join(fix(op.with)) : before.replace(op.find, () => fix(op.with));
    }
    case "append": return before + (before && !before.endsWith(eol) ? eol : "") + fix(op.text) + eol;
    case "prepend": return fix(op.text) + eol + before;
    case "write": return fix(op.text);
    case "replace-line": {
      const lines = before.split(eol); const i = Number(op.line) - 1;
      if (!(i >= 0 && i < lines.length)) throw new Error(`the file has ${lines.length} lines`);
      lines[i] = fix(op.text); return lines.join(eol);
    }
    default: throw new Error(`unknown edit '${op.op}'`);
  }
}

// preview(file, op) -> { path, diff, before, after } without touching anything.
function preview(file, op, { env = process.env } = {}) {
  const c = check(file, env); if (c.error) return c;
  if (!fs.existsSync(c.path)) return { error: `no such file: ${c.path}` };
  if (OFFICE_EXT.has(path.extname(c.path).toLowerCase())) return { error: "that's an Office file — say  open for edit <file>  and Friday will back it up and open it for you" };
  try {
    const before = readText(c.path);
    const after = applyOp(before, op);
    return { path: c.path, before, after, changed: before !== after, diff: diffText(before, after, { context: 1 }) };
  } catch (e) { return { error: e.message }; }
}

// edit(file, op, { approve, keepBackup }) -> { ok, backup, diff } | { declined } | { error }
// approve(detail) gets { action, diff }. keepBackup(entry) is asked AFTER a
// successful edit: return false to delete the copy of the original.
async function edit(file, op, { approve = async () => false, keepBackup = async () => true, env = process.env } = {}) {
  const pv = preview(file, op, { env });
  if (pv.error) return pv;
  if (!pv.changed) return { ok: true, unchanged: true, path: pv.path };
  const gate = loggedGate("file_edit", approve);
  if (!(await gate({ action: `change ${path.basename(pv.path)} (a copy of the original is kept)`, file: pv.path, diff: pv.diff }))) return { declined: true };
  const b = makeBackup(pv.path, `before ${op.op}`);
  const tmp = `${pv.path}.friday-tmp`;
  fs.writeFileSync(tmp, pv.after);
  fs.renameSync(tmp, pv.path);
  if (fs.readFileSync(pv.path, "utf8") !== pv.after) {
    fs.copyFileSync(b.backup, pv.path);
    return { error: "the change didn't land correctly — the original was put back" };
  }
  try { require("./habits").recordFileEdit(pv.path); } catch {}
  let backupDeleted = false;
  if (!(await keepBackup(b))) { const d = await deleteBackup(b.id, { approve: async () => true }); backupDeleted = !!d.ok; }
  return { ok: true, path: pv.path, diff: pv.diff, backup: backupDeleted ? null : b };
}

// Create a NEW text file (never overwrites).
async function create(file, text, { approve = async () => false, env = process.env } = {}) {
  const c = check(file, env); if (c.error) return c;
  if (fs.existsSync(c.path)) return { error: `${path.basename(c.path)} already exists — use edit/append instead` };
  if (!(await loggedGate("file_create", approve)({ action: `create ${c.path}` }))) return { declined: true };
  fs.mkdirSync(path.dirname(c.path), { recursive: true });
  fs.writeFileSync(c.path, String(text || ""), { flag: "wx" });
  return { ok: true, path: c.path };
}

// Office files: back up, then open in their app for you to edit.
async function openForEdit(file, { approve = async () => false, env = process.env, opener = defaultOpen } = {}) {
  const c = check(file, env); if (c.error) return c;
  if (!fs.existsSync(c.path)) return { error: `no such file: ${c.path}` };
  if (!(await loggedGate("file_open_edit", approve)({ action: `back up and open ${path.basename(c.path)} for editing` }))) return { declined: true };
  const b = makeBackup(c.path, "before editing in its app");
  try { require("./habits").recordFileEdit(c.path); } catch {}
  opener(c.path);
  return { ok: true, path: c.path, backup: b };
}
function defaultOpen(p) {
  if (process.platform !== "win32") throw new Error("opening files needs Windows");
  require("child_process").spawn("cmd", ["/c", "start", "", p], { detached: true, windowsHide: true, stdio: "ignore" }).unref();
}

// Delete = move into backups (recoverable). Asks first.
async function remove(file, { approve = async () => false, env = process.env } = {}) {
  const c = check(file, env); if (c.error) return c;
  if (!fs.existsSync(c.path)) return { error: `no such file: ${c.path}` };
  if (!(await loggedGate("file_delete", approve)({ action: `delete ${c.path} (moved to Friday's backups, recoverable)` }))) return { declined: true };
  const b = makeBackup(c.path, "deleted");
  fs.unlinkSync(c.path);
  setStatus(b.id, "deleted-original");
  return { ok: true, path: c.path, backup: b };
}

async function restore(id, { approve = async () => false } = {}) {
  const e = loadManifest().find((x) => x.id === id || x.id.endsWith(String(id)));
  if (!e) return { error: `no backup '${id}'` };
  if (!fs.existsSync(e.backup)) return { error: "that backup copy was already deleted" };
  if (!(await loggedGate("file_restore", approve)({ action: `restore ${e.original} from the copy taken ${e.at.slice(0, 16).replace("T", " ")}` }))) return { declined: true };
  let current = null;
  if (fs.existsSync(e.original)) current = makeBackup(e.original, `before restoring ${e.id}`);
  fs.mkdirSync(path.dirname(e.original), { recursive: true });
  fs.copyFileSync(e.backup, e.original);
  setStatus(e.id, "restored");
  return { ok: true, path: e.original, savedCurrent: current };
}

// The only permanent delete. Asks first.
async function deleteBackup(id, { approve = async () => false } = {}) {
  const e = loadManifest().find((x) => x.id === id || x.id.endsWith(String(id)));
  if (!e) return { error: `no backup '${id}'` };
  if (!(await loggedGate("backup_delete", approve)({ action: `permanently delete the backup copy of ${path.basename(e.original)} (${e.at.slice(0, 10)})` }))) return { declined: true };
  fs.rmSync(path.dirname(e.backup), { recursive: true, force: true });
  setStatus(e.id, "deleted");
  return { ok: true, entry: e };
}

function list({ includeDeleted = false } = {}) {
  return loadManifest().filter((e) => includeDeleted || e.status !== "deleted").reverse();
}

module.exports = { preview, edit, create, openForEdit, remove, restore, deleteBackup, list, applyOp, makeBackup, TEXT_EXT, OFFICE_EXT };
