// CSV cleaner — turn a messy real-world CSV into tidy, typed rows. Detects the
// delimiter, parses quoted fields correctly (embedded commas/newlines/quotes),
// normalizes headers, trims cells, drops empty rows and columns, de-duplicates,
// coerces numbers/booleans, and optionally fills blanks down (for the merged-cell
// exports spreadsheets produce). Free, deterministic. Returns cleaned rows + a
// report of exactly what it changed — so nothing is silent.

// Detect the delimiter from the first non-empty line (the one that splits it into
// the most, most-consistent fields).
function detectDelimiter(text) {
  const line = String(text).split(/\r?\n/).find((l) => l.trim()) || "";
  const cands = [",", "\t", ";", "|"];
  let best = ",", bestScore = -1;
  for (const d of cands) {
    const n = line.split(d).length;
    if (n > 1 && n > bestScore) { bestScore = n; best = d; }
  }
  return best;
}

// A correct CSV/DSV parser (RFC-4180-ish): handles "quoted, fields", "embedded ""quotes""",
// and newlines inside quotes.
function parse(text, { delimiter } = {}) {
  const src = String(text == null ? "" : text).replace(/^﻿/, ""); // strip BOM
  const d = delimiter || detectDelimiter(src);
  const rows = [];
  let field = "", row = [], inQ = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (inQ) {
      if (c === '"') { if (src[i + 1] === '"') { field += '"'; i++; } else inQ = false; }
      else field += c;
    } else if (c === '"') inQ = true;
    else if (c === d) { row.push(field); field = ""; }
    else if (c === "\n") { row.push(field); rows.push(row); field = ""; row = []; }
    else if (c === "\r") { /* skip */ }
    else field += c;
  }
  if (field.length || row.length) { row.push(field); rows.push(row); }
  return { rows, delimiter: d };
}

const snake = (s) => String(s).trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "") || "col";

// Coerce a cell: number ("1,234.5" -> 1234.5), boolean (yes/no/true/false), else
// the trimmed string. "" stays "".
function coerce(v) {
  const s = String(v).trim();
  if (s === "") return "";
  if (/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(s) || /^-?\d+(\.\d+)?$/.test(s)) { const n = Number(s.replace(/,/g, "")); if (Number.isFinite(n)) return n; }
  // Only FULL words become booleans — never single letters like "N"/"Y", which
  // are commonly region/grade codes, not booleans.
  if (/^(true|yes)$/i.test(s)) return true;
  if (/^(false|no)$/i.test(s)) return false;
  return s;
}

// clean(csvOrRows, opts) -> { rows, headers, report }
// opts: { delimiter, header=true, normalizeHeaders=true, snakeCase=false,
//         trim=true, dropEmptyRows=true, dropEmptyCols=true, dedupe=true,
//         coerceTypes=true, fillDown=false }
function clean(input, opts = {}) {
  const o = { header: true, normalizeHeaders: true, snakeCase: false, trim: true, dropEmptyRows: true, dropEmptyCols: true, dedupe: true, coerceTypes: true, fillDown: false, ...opts };
  let matrix;
  if (Array.isArray(input)) {
    // rows of objects or arrays
    if (input.length && !Array.isArray(input[0]) && typeof input[0] === "object") {
      const hdr = [...new Set(input.flatMap((r) => Object.keys(r)))];
      matrix = [hdr, ...input.map((r) => hdr.map((h) => r[h] ?? ""))];
    } else matrix = input.map((r) => (Array.isArray(r) ? r : [r]));
  } else {
    matrix = parse(input, { delimiter: o.delimiter }).rows;
  }
  const report = { rowsIn: Math.max(0, matrix.length - (o.header ? 1 : 0)), headerChanges: [], emptyRowsDropped: 0, emptyColsDropped: 0, duplicatesDropped: 0, cellsCoerced: 0, blanksFilled: 0 };
  if (!matrix.length) return { rows: [], headers: [], report };

  // headers
  let headers = o.header ? matrix.shift().map((h) => String(h)) : matrix[0].map((_, i) => "col_" + (i + 1));
  if (o.normalizeHeaders) {
    headers = headers.map((h, i) => {
      let nh = h.trim().replace(/\s+/g, " ");
      if (o.snakeCase) nh = snake(nh);
      if (!nh) nh = "col_" + (i + 1);
      if (nh !== h) report.headerChanges.push({ from: h, to: nh });
      return nh;
    });
    // de-duplicate header names
    const seen = {};
    headers = headers.map((h) => { if (seen[h] != null) return `${h}_${++seen[h]}`; seen[h] = 0; return h; });
  }

  // trim + coerce + fillDown on the body
  let body = matrix.map((r) => headers.map((_, i) => (r[i] == null ? "" : r[i])));
  if (o.trim) body = body.map((r) => r.map((c) => (typeof c === "string" ? c.trim() : c)));
  if (o.fillDown) { const last = []; body = body.map((r) => r.map((c, i) => { if (c === "" && last[i] != null && last[i] !== "") { report.blanksFilled++; return last[i]; } if (c !== "") last[i] = c; return c; })); }
  if (o.coerceTypes) body = body.map((r) => r.map((c) => { const cc = coerce(c); if (cc !== c && !(cc === "" && c === "")) report.cellsCoerced++; return cc; }));

  // drop fully-empty rows
  if (o.dropEmptyRows) { const before = body.length; body = body.filter((r) => r.some((c) => c !== "" && c != null)); report.emptyRowsDropped = before - body.length; }

  // drop fully-empty columns
  if (o.dropEmptyCols) {
    const keep = headers.map((_, i) => body.some((r) => r[i] !== "" && r[i] != null));
    report.emptyColsDropped = keep.filter((k) => !k).length;
    headers = headers.filter((_, i) => keep[i]);
    body = body.map((r) => r.filter((_, i) => keep[i]));
  }

  // de-duplicate identical rows
  if (o.dedupe) { const seen = new Set(); const before = body.length; body = body.filter((r) => { const k = JSON.stringify(r); if (seen.has(k)) return false; seen.add(k); return true; }); report.duplicatesDropped = before - body.length; }

  const rows = body.map((r) => Object.fromEntries(headers.map((h, i) => [h, r[i]])));
  report.rowsOut = rows.length;
  return { rows, headers, report };
}

module.exports = { clean, parse, detectDelimiter, coerce, snake };
