// Document extraction for ingestion — lets the knowledge base take real files,
// not just plain text. Dispatches by extension:
//   .txt .md .csv .log .json .yaml …  read directly
//   .html .htm                        strip tags to readable text
//   .pdf                              pdftotext (poppler) if available — a local,
//                                     read-only extraction; a clear error if not
// The PDF runner is injectable so the dispatch is testable without a real PDF.

const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");

const PLAIN = new Set([".txt", ".md", ".markdown", ".csv", ".tsv", ".log", ".json", ".yaml", ".yml", ".text", ".rst", ""]);
const HTML = new Set([".html", ".htm", ".xhtml"]);

// Turn HTML into readable text: drop scripts/styles, strip tags, decode the
// common entities, collapse whitespace.
function stripHtml(s) {
  return String(s || "")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<\/(p|div|h[1-6]|li|tr|br|section|article)>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&").replace(/&lt;/gi, "<").replace(/&gt;/gi, ">").replace(/&quot;/gi, '"').replace(/&#39;/gi, "'")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

// Extract text from a PDF via pdftotext. runner is injectable for tests.
function extractPdf(file, { run = defaultPdfRun } = {}) {
  const text = run(file);
  if (!text || !text.trim()) throw new Error(`could not extract text from '${path.basename(file)}' (is it a scanned/image PDF?)`);
  return text;
}

function defaultPdfRun(file) {
  try {
    return execFileSync("pdftotext", ["-enc", "UTF-8", "-q", file, "-"], { maxBuffer: 64 * 1024 * 1024, windowsHide: true }).toString("utf8");
  } catch (e) {
    throw new Error(`pdftotext is not available to read this PDF (${e.code || e.message}). Install poppler/pdftotext, or convert the PDF to text first.`);
  }
}

// Extract readable text from a document by its type. opts.pdfRun overrides the
// PDF runner (tests).
function extractText(file, { pdfRun } = {}) {
  const ext = path.extname(file).toLowerCase();
  if (HTML.has(ext)) return stripHtml(fs.readFileSync(file, "utf8"));
  if (ext === ".pdf") return extractPdf(file, pdfRun ? { run: pdfRun } : {});
  if (ext === ".docx") return require("../work/docx").read(file); // Word, local & dependency-free
  if (PLAIN.has(ext)) return fs.readFileSync(file, "utf8");
  // Unknown extension: best-effort UTF-8 read (covers most source/text formats).
  return fs.readFileSync(file, "utf8");
}

module.exports = { extractText, stripHtml, extractPdf, PLAIN, HTML };
