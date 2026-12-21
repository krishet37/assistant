// BACKUP — a dated copy of Friday's data folder (ledger, meetings, profile,
// habits, mail cache) so a dead laptop doesn't wipe months of follow-ups. Point
// FRIDAY_BACKUP_DIR at a synced/encrypted folder (OneDrive, or whatever IT
// allows) and the app copies there once a day; old copies are pruned.

const fs = require("fs");
const path = require("path");
const { dataDir } = require("../friday/paths");

function defaultDest() {
  return process.env.FRIDAY_BACKUP_DIR ? path.resolve(process.env.FRIDAY_BACKUP_DIR) : path.join(dataDir(), "backups", "data");
}
// Never copy the backups themselves, transient output, locks, or raw audio.
const EXCLUDE = /(^|[\\/])(backups|out|tmp)([\\/]|$)|\.(lock|tmp|wav)$/i;

function countFiles(dir) {
  let n = 0;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.isDirectory()) n += countFiles(path.join(dir, e.name));
    else n++;
  }
  return n;
}

function backupNow({ src = dataDir(), dest = defaultDest(), keep = 14, now = new Date() } = {}) {
  if (!fs.existsSync(src)) return { ok: false, error: "no data to back up yet" };
  const stamp = now.toISOString().replace(/[:.]/g, "-").slice(0, 19);
  const target = path.join(dest, `backup-${stamp}`);
  fs.mkdirSync(target, { recursive: true });
  // Match EXCLUDE against the path INSIDE the data folder, not the absolute path
  // — otherwise a data folder living under e.g. /tmp or a parent named "out"
  // would exclude everything and silently back up nothing.
  fs.cpSync(src, target, { recursive: true, filter: (s) => { const rel = path.relative(src, s); return rel === "" || !EXCLUDE.test(rel); } });
  const files = countFiles(target);
  if (!files) { try { fs.rmSync(target, { recursive: true, force: true }); } catch {} return { ok: false, error: "nothing was backed up (no data files found)" }; }
  prune(dest, keep);
  return { ok: true, path: target, files };
}

function prune(dest, keep = 14) {
  let dirs = [];
  try { dirs = fs.readdirSync(dest).filter((d) => /^backup-/.test(d)).sort(); } catch { return 0; }
  const drop = dirs.slice(0, Math.max(0, dirs.length - keep));
  for (const d of drop) { try { fs.rmSync(path.join(dest, d), { recursive: true, force: true }); } catch {} }
  return drop.length;
}

module.exports = { backupNow, prune, defaultDest };
