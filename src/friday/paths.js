// One place that decides where Friday keeps its data on disk.
//
// Before this, some stores were relative to the folder Friday was started from
// (process.cwd()), so starting Friday from a different folder made your
// follow-ups "disappear". Everything now lives under one data folder:
//   FRIDAY_DATA_DIR  (if set)   else   <repo>/data
// All of it is local. Nothing here syncs anywhere.

const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..", "..");

function dataDir(env = process.env) {
  return env.FRIDAY_DATA_DIR ? path.resolve(env.FRIDAY_DATA_DIR) : path.join(ROOT, "data");
}

// dataPath("records", "followups.json") -> <data>/records/followups.json (parent created).
function dataPath(...parts) {
  const p = path.join(dataDir(), ...parts);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  return p;
}

function outDir() {
  const d = process.env.FRIDAY_OUTPUT_DIR ? path.resolve(process.env.FRIDAY_OUTPUT_DIR) : path.join(dataDir(), "out");
  fs.mkdirSync(d, { recursive: true });
  return d;
}

// Atomic JSON write: temp file + rename, so a crash never leaves half a file.
function writeJson(file, obj) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(obj, null, 2));
  fs.renameSync(tmp, file);
}

function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return fallback; }
}

// A small cross-process lock (a lock directory), so the CLI and the island
// server can't overwrite each other's changes to the same store. Stale locks
// (older than staleMs) are broken.
function withLock(file, fn, { timeoutMs = 5000, staleMs = 15000 } = {}) {
  const lock = file + ".lock";
  fs.mkdirSync(path.dirname(lock), { recursive: true });
  const start = Date.now();
  const sleep = new Int32Array(new SharedArrayBuffer(4));
  for (;;) {
    try { fs.mkdirSync(lock); break; } catch (e) {
      if (e.code !== "EEXIST") throw e;
      try { if (Date.now() - fs.statSync(lock).mtimeMs > staleMs) { fs.rmSync(lock, { recursive: true, force: true }); continue; } } catch {}
      if (Date.now() - start > timeoutMs) throw new Error(`another Friday window is busy writing ${path.basename(file)} — try again`);
      Atomics.wait(sleep, 0, 0, 25);
    }
  }
  try { return fn(); } finally { try { fs.rmSync(lock, { recursive: true, force: true }); } catch {} }
}

module.exports = { ROOT, dataDir, dataPath, outDir, writeJson, readJson, withLock };
