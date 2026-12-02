// Archive tools — zip a whole folder into one file, list what's inside a .zip,
// and extract it. Free, dependency-free (built on the project's own zip writer
// (xlsx.zip) and reader (zip.unzip) + zlib). Zipping writes one NEW file (benign);
// extracting writes many files, so it is GATED. Paths are checked against the
// allowed roots; the walk skips junk dirs.

const fs = require("fs");
const path = require("path");
const { loggedGate } = require("../safety/gateLog");
const { walk } = require("./fileTools");
const xlsx = require("./xlsx");
const zip = require("./zip");
let withinAllowed = () => true;
try { ({ withinAllowed } = require("../desktop/fileOps")); } catch {}

// create(dir, outFile, { exts, max }) -> { ok, path, files, bytes } | { error }
function create(dir, outFile, { exts, max = 2000 } = {}) {
  if (!withinAllowed(dir)) return { error: "that folder is outside the folders Friday may read" };
  if (!outFile) return { error: "an output .zip path is required" };
  const allow = exts ? new Set(exts.map((e) => (e[0] === "." ? e : "." + e).toLowerCase())) : null;
  const entries = [];
  let n = 0;
  for (const file of walk(dir, { max })) {
    if (allow && !allow.has(path.extname(file).toLowerCase())) continue;
    if (++n > max) break;
    let data; try { if (fs.statSync(file).size > 50 * 1024 * 1024) continue; data = fs.readFileSync(file); } catch { continue; }
    entries.push({ name: path.relative(dir, file).replace(/\\/g, "/"), data });
  }
  if (!entries.length) return { error: "no files to archive in that folder" };
  let buf;
  try { buf = xlsx.zip(entries); fs.writeFileSync(outFile, buf); }
  catch (e) { return { error: `couldn't write the archive: ${e.message}` }; }
  return { ok: true, path: outFile, files: entries.length, bytes: buf.length, message: `zipped ${entries.length} file(s) into ${path.basename(outFile)} (${Math.round(buf.length / 1024)}KB)` };
}

// list(zipFile) -> { entries:[{name,bytes}], count, totalBytes } | { error }
function list(zipFile) {
  if (!withinAllowed(zipFile)) return { error: "that file is outside the allowed roots" };
  let map; try { map = zip.unzip(fs.readFileSync(zipFile)); } catch (e) { return { error: `couldn't read the archive: ${e.message}` }; }
  const entries = Object.entries(map).map(([name, data]) => ({ name, bytes: data ? data.length : 0 }));
  return { entries, count: entries.length, totalBytes: entries.reduce((n, e) => n + e.bytes, 0) };
}

// extract(zipFile, outDir, { approve, apply }) -> { ok, extracted, outDir } | { error }
async function extract(zipFile, outDir, { approve = async () => false, apply } = {}) {
  if (!withinAllowed(zipFile)) return { error: "that archive is outside the allowed roots" };
  let map; try { map = zip.unzip(fs.readFileSync(zipFile)); } catch (e) { return { error: `couldn't read the archive: ${e.message}` }; }
  const names = Object.keys(map);
  if (!names.length) return { ok: true, extracted: 0, message: "the archive is empty" };
  const out = outDir || path.join(path.dirname(zipFile), path.basename(zipFile, path.extname(zipFile)));
  const gate = loggedGate("archive_extract", approve);
  if (!(await gate({ action: `extract ${names.length} file(s) from ${path.basename(zipFile)} into ${out}` }))) return { ok: false, declined: true, message: "extraction wasn't approved" };
  const write = apply || ((p, d) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, d); });
  let extracted = 0; const errors = [];
  for (const name of names) {
    // guard against zip-slip (entries escaping the output dir)
    const safe = path.normalize(name).replace(/^(\.\.(\/|\\|$))+/, "");
    const dest = path.join(out, safe);
    if (!dest.startsWith(path.resolve(out))) { errors.push(`${name}: unsafe path`); continue; }
    try { write(dest, map[name]); extracted++; } catch (e) { errors.push(`${name}: ${e.message}`); }
  }
  return { ok: errors.length === 0, extracted, outDir: out, errors };
}

module.exports = { create, list, extract };
