// Document intelligence — Friday reading a real document and telling you what
// matters in it. This is the everyday "read this PDF / notes / page and give me
// the gist, the action items, the dates" capability a student or a working
// person needs constantly.
//
// Two layers, so it's honest and cheap:
//   1. outline()   — DETERMINISTIC structure pulled straight from the text with
//                    regexes: headings, dates, emails, URLs, money/numbers, and
//                    likely action items. No model, no cost, no hallucination.
//   2. summarize() — the model synthesises a short gist + key points ON TOP of
//                    the real extracted text (truncated), with the deterministic
//                    outline handed back alongside so you can check it. The llm
//                    is injectable, so this whole module is testable with a fake.
//
// Text extraction reuses src/knowledge/extract.js (txt/md/csv/json/html direct,
// PDF via local pdftotext) — a local, read-only read; nothing leaves the machine
// except the summarise step, which is the only part that calls a model.

const fs = require("fs");
const path = require("path");
const { extractText } = require("../knowledge/extract");
const { quarantine } = require("../safety/injectionScan");

// A document is untrusted content. The summariser quarantines it before the
// model sees it, exactly like a web page, so a file can't inject instructions.

// ---- read ----------------------------------------------------------------

// Read a document to text + basic stats. opts.pdfRun overrides the PDF runner.
function read(file, opts = {}) {
  if (!file || !fs.existsSync(file)) throw new Error(`no such file: ${file}`);
  const text = extractText(file, opts);
  return { file, ...stats(text), text };
}

function stats(text) {
  const t = String(text || "");
  const words = (t.match(/\S+/g) || []).length;
  const lines = t ? t.split(/\r?\n/).length : 0;
  return { chars: t.length, words, lines, readingMinutes: Math.max(1, Math.round(words / 200)) };
}

// ---- deterministic outline ----------------------------------------------

const DATE_RE = /\b(\d{4}-\d{2}-\d{2}|\d{1,2}[\/.-]\d{1,2}[\/.-]\d{2,4}|(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?\s+\d{1,2}(?:st|nd|rd|th)?(?:,?\s+\d{4})?|\d{1,2}(?:st|nd|rd|th)?\s+(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*)\b/gi;
const EMAIL_RE = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;
const URL_RE = /\bhttps?:\/\/[^\s)<>"']+/gi;
const MONEY_RE = /(?:[$£€₹]\s?\d[\d,]*(?:\.\d+)?|\b\d[\d,]*(?:\.\d+)?\s?(?:USD|EUR|GBP|INR|dollars|rupees)\b)/gi;
// A line that reads like something to DO: an imperative or obligation, or a
// checkbox/TODO marker. Deliberately conservative — better to miss than to
// invent work.
const ACTION_RE = /\b(TODO|FIXME|action item|follow[- ]up|deadline|due (?:by|date|on)|please (?:send|submit|complete|review|sign|fill)|must |need to |should |remember to |don'?t forget|ensure (?:that )?|by (?:tomorrow|monday|tuesday|wednesday|thursday|friday|eod|end of))/i;
const CHECK_RE = /^\s*(?:[-*]\s*\[ \]|\[ \]|☐|TODO:)/i;

function uniqTrim(arr, max = 25) {
  const seen = new Set();
  const out = [];
  for (const x of arr) { const v = String(x).trim(); if (v && !seen.has(v.toLowerCase())) { seen.add(v.toLowerCase()); out.push(v); if (out.length >= max) break; } }
  return out;
}

// Pull structure out of plain text with no model. Headings = short, title-ish
// lines (markdown #, ALL CAPS, or a short line followed by a blank line).
function outline(text) {
  const t = String(text || "");
  const lines = t.split(/\r?\n/);
  const headings = [];
  const actions = [];
  lines.forEach((ln, i) => {
    const s = ln.trim();
    if (!s) return;
    const md = s.match(/^#{1,6}\s+(.+)/);
    if (md) headings.push(md[1].trim());
    else if (s.length <= 60 && /[A-Za-z]/.test(s) && (s === s.toUpperCase() && s.length > 3 || (/^[A-Z0-9]/.test(s) && !/[.!?]$/.test(s) && (lines[i + 1] || "").trim() === "" && (lines[i - 1] || "").trim() === ""))) headings.push(s.replace(/[:\s]+$/, ""));
    if (CHECK_RE.test(ln) || ACTION_RE.test(s)) actions.push(s.replace(/^\s*(?:[-*]\s*\[ \]|\[ \]|☐)\s*/, "").slice(0, 160));
  });
  return {
    headings: uniqTrim(headings, 30),
    actionItems: uniqTrim(actions, 30),
    dates: uniqTrim(t.match(DATE_RE) || [], 30),
    emails: uniqTrim(t.match(EMAIL_RE) || [], 30),
    urls: uniqTrim(t.match(URL_RE) || [], 30),
    amounts: uniqTrim(t.match(MONEY_RE) || [], 30),
  };
}

// ---- model summary -------------------------------------------------------

const SUMMARY_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["gist", "keyPoints"],
  properties: {
    gist: { type: "string", description: "1-2 sentences: what this document is and its single most important takeaway" },
    keyPoints: { type: "array", items: { type: "string" }, description: "3-7 concrete points actually stated in the text" },
    actionItems: { type: "array", items: { type: "string" }, description: "things the reader must DO, only if the text implies them; else empty" },
    audience: { type: "string", description: "who this document appears to be for (one short phrase)" },
  },
};

// Summarise a document or raw text. Pass a file path OR { text }. The model sees
// only the (quarantined, truncated) real text; the deterministic outline is
// returned beside the summary so the facts (dates/emails/amounts) are grounded,
// not model-guessed. llm is injectable for tests.
async function summarize(input, opts = {}) {
  const llm = opts.llm || require("../llm/client");
  let text, file = null, meta;
  if (typeof input === "string" && !input.includes("\n") && fs.existsSync(input)) { const r = read(input, opts); text = r.text; file = r.file; meta = stats(text); }
  else if (input && typeof input === "object" && typeof input.text === "string") { text = input.text; meta = stats(text); }
  else if (typeof input === "string") { text = input; meta = stats(text); }
  else throw new Error("summarize expects a file path, a string, or { text }");

  const struct = outline(text);
  if (!text.trim()) return { file, ...meta, outline: struct, gist: "(the document is empty)", keyPoints: [], actionItems: [], grounded: false };

  const excerpt = text.length > 12000 ? text.slice(0, 8000) + "\n…\n" + text.slice(-3000) : text;
  const r = await llm.structured({
    system: "You summarise a document for a busy reader. Be concrete and faithful: every point must be supported by the text shown. Do not invent facts, dates, or tasks. If something isn't in the text, leave it out.",
    prompt: `Summarise this document.\n\n${quarantine(excerpt, "document")}\n\nReturn gist, keyPoints, actionItems (only if the text implies real tasks), and audience.`,
    schema: SUMMARY_SCHEMA,
    schemaName: "doc_summary",
    maxTokens: 700,
  });
  return {
    file,
    ...meta,
    gist: r.gist || "",
    keyPoints: Array.isArray(r.keyPoints) ? r.keyPoints : [],
    // Merge model-found tasks with the deterministic ones; dedupe.
    actionItems: uniqTrim([...(Array.isArray(r.actionItems) ? r.actionItems : []), ...struct.actionItems], 20),
    audience: r.audience || null,
    outline: struct, // deterministic, checkable facts
    grounded: true,
  };
}

module.exports = { read, stats, outline, summarize, SUMMARY_SCHEMA };
