// Batch folder processing — do to a WHOLE FOLDER what you'd do to one file, at
// machine scale: scrub PII from every document into clean copies, or run a bulk
// find-and-replace across hundreds of files in one pass. Deterministic, free.
//
// Safety: redactFolder WRITES NEW copies into the safe output dir (never touches
// the originals) so it needs no gate. replaceInFiles EDITS files in place, so it
// previews first and is GATED. Input folders are checked against the allowed
// roots; traversal skips junk dirs (via fileTools.walk).

const fs = require("fs");
const path = require("path");
const { loggedGate } = require("../safety/gateLog");
const { walk, TEXT_EXT } = require("./fileTools");
const { redact } = require("./redact");
let withinAllowed = () => true, outputRoot = () => path.join(require("os").tmpdir(), "friday-out");
try { ({ withinAllowed } = require("../desktop/fileOps")); } catch {}
try { ({ outputRoot } = require("../sandbox/fileAccess")); } catch {}

const DOC_EXT = new Set([".txt", ".md", ".csv", ".tsv", ".log", ".html", ".htm", ".json", ".pdf", ".docx"]);
const extractText = (f) => require("../knowledge/extract").extractText(f);
const allowSet = (exts, fallback) => exts ? new Set(exts.map((e) => (e[0] === "." ? e : "." + e).toLowerCase())) : fallback;

// --- redact a whole folder -> scrubbed copies (free, writes NEW files) -------
function redactFolder(dir, { exts, outDir, max = 300, apply, read = extractText } = {}) {
  if (!withinAllowed(dir)) return { error: "that folder is outside the folders Friday may read" };
  const out = outDir || path.join(outputRoot(), "redacted");
  try { fs.mkdirSync(out, { recursive: true }); } catch {}
  const allow = allowSet(exts, DOC_EXT);
  const write = apply || ((p, t) => fs.writeFileSync(p, t));
  const byFile = [];
  let totalFindings = 0, n = 0;
  for (const file of walk(dir)) {
    if (!allow.has(path.extname(file).toLowerCase())) continue;
    if (++n > max) break;
    let text; try { text = read(file); } catch { continue; }
    if (text == null) continue;
    const r = redact(String(text));
    totalFindings += r.total;
    const outName = path.basename(file, path.extname(file)) + ".redacted.txt";
    try { write(path.join(out, outName), r.redacted); } catch { continue; }
    byFile.push({ file: path.basename(file), findings: r.total, types: r.report, output: outName });
  }
  return { processed: byFile.length, totalFindings, outDir: out, byFile, message: byFile.length ? `scrubbed ${totalFindings} item(s) across ${byFile.length} file(s) into ${out} (originals untouched)` : "no documents to scrub in that folder" };
}

// --- bulk find-and-replace across files (preview, then gated apply) ----------
function previewReplace(dir, { find, replace = "", regex = false, ignoreCase = false, exts, max = 500 } = {}) {
  if (!withinAllowed(dir)) return { error: "that folder is outside the folders Friday may read" };
  if (!find) return { error: "a search term is required" };
  let re;
  try { re = new RegExp(regex ? find : find.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "g" + (ignoreCase ? "i" : "")); }
  catch (e) { return { error: `bad pattern: ${e.message}` }; }
  const allow = allowSet(exts, TEXT_EXT);
  const files = [];
  let totalMatches = 0;
  for (const file of walk(dir)) {
    if (!allow.has(path.extname(file).toLowerCase())) continue;
    let text; try { if (fs.statSync(file).size > 5 * 1024 * 1024) continue; text = fs.readFileSync(file, "utf8"); } catch { continue; }
    const m = text.match(re);
    if (m && m.length) { files.push({ file, matches: m.length }); totalMatches += m.length; if (files.length >= max) break; }
  }
  return { files, totalFiles: files.length, totalMatches, find, replace };
}

async function replaceInFiles(dir, { find, replace = "", regex = false, ignoreCase = false, exts, approve = async () => false, apply } = {}) {
  const plan = previewReplace(dir, { find, replace, regex, ignoreCase, exts });
  if (plan.error) return plan;
  if (!plan.totalMatches) return { ok: false, message: `nothing matched "${find}"` };
  const gate = loggedGate("replace_in_files", approve);
  if (!(await gate({ action: `replace "${find}" -> "${replace}" in ${plan.totalFiles} file(s) (${plan.totalMatches} occurrence(s))` }))) return { ok: false, declined: true, plan, message: "the bulk replace wasn't approved" };
  const re = new RegExp(regex ? find : find.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "g" + (ignoreCase ? "i" : ""));
  const write = apply || ((f, t) => fs.writeFileSync(f, t));
  let filesChanged = 0, replacements = 0; const errors = [];
  for (const { file, matches } of plan.files) {
    try { const text = fs.readFileSync(file, "utf8"); write(file, text.replace(re, replace)); filesChanged++; replacements += matches; }
    catch (e) { errors.push(`${path.basename(file)}: ${e.message}`); }
  }
  return { ok: errors.length === 0, filesChanged, replacements, errors };
}

module.exports = { redactFolder, previewReplace, replaceInFiles, DOC_EXT };
