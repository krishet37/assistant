// A deterministic tabular-data toolkit — Friday actually CRUNCHING data, not just
// profiling it (that's src/analyst/profile.js). Give it CSV/TSV text and it can
// convert, filter, select, sort, de-duplicate, group-count and aggregate — the
// everyday spreadsheet operations, done in code so the answers are exact and
// there's no model cost or hallucination. Pure functions over rows-as-objects;
// everything here is fully testable with no LLM and no I/O.
//
// Design notes:
//   - A real CSV parser: quoted fields, embedded commas/newlines, doubled quotes
//     ("" -> "), CRLF or LF, a configurable delimiter (comma or tab auto-detected).
//   - Numeric-aware: a column that looks numeric compares and sorts as numbers;
//     mixed columns fall back to string compare. "$1,200" and "45%" are read as
//     1200 and 45 for aggregation (num()).
//   - Nothing mutates its input: filter/select/sort return new arrays.

// ---- parsing -------------------------------------------------------------

// Split a single CSV/TSV line honouring quotes. Returns an array of field
// strings (quotes stripped, "" unescaped). Handles embedded newlines via the
// caller feeding whole records — here we parse the full text in one pass.
function parse(text, { delimiter } = {}) {
  const src = String(text == null ? "" : text).replace(/^﻿/, ""); // strip BOM
  if (!src.trim()) return { headers: [], rows: [] };
  const delim = delimiter || (src.indexOf("\t") !== -1 && (src.indexOf(",") === -1 || src.indexOf("\t") < src.indexOf(",")) ? "\t" : ",");
  const records = [];
  let field = "";
  let record = [];
  let inQuotes = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (inQuotes) {
      if (c === '"') {
        if (src[i + 1] === '"') { field += '"'; i++; } // escaped quote
        else inQuotes = false;
      } else field += c;
    } else if (c === '"') inQuotes = true;
    else if (c === delim) { record.push(field); field = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && src[i + 1] === "\n") i++; // CRLF
      record.push(field); field = "";
      // Skip the blank record a trailing newline would create.
      if (record.length > 1 || record[0] !== "") records.push(record);
      record = [];
    } else field += c;
  }
  if (field !== "" || record.length) { record.push(field); if (record.length > 1 || record[0] !== "") records.push(record); }
  if (!records.length) return { headers: [], rows: [] };
  const headers = records[0].map((h, i) => (h.trim() || `col${i + 1}`));
  const rows = records.slice(1).map((r) => {
    const o = {};
    headers.forEach((h, i) => { o[h] = r[i] == null ? "" : r[i]; });
    return o;
  });
  return { headers, rows };
}

// Read a value as a number if it plausibly is one ("$1,200.50", "45%", " 3 ").
// Returns NaN otherwise, so callers can decide numeric vs string handling.
function num(v) {
  if (typeof v === "number") return v;
  if (v == null) return NaN;
  const s = String(v).trim().replace(/[$,%\s]/g, "").replace(/,/g, "");
  if (s === "" || !/^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(s)) return NaN;
  return parseFloat(s);
}

// Is a whole column numeric (every non-empty value parses as a number)?
function columnIsNumeric(rows, col) {
  let seen = false;
  for (const r of rows) {
    const v = r[col];
    if (v === "" || v == null) continue;
    seen = true;
    if (Number.isNaN(num(v))) return false;
  }
  return seen;
}

// ---- serialising ---------------------------------------------------------

// One CSV field, quoted only if it needs to be.
function csvField(v) {
  const s = v == null ? "" : String(v);
  return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

// Rows (array of objects) -> CSV text. Headers default to the union of keys in
// first-seen order, so a projected/filtered set round-trips.
function toCsv(rows, headers) {
  const hs = headers || (() => {
    const seen = [];
    for (const r of rows) for (const k of Object.keys(r)) if (!seen.includes(k)) seen.push(k);
    return seen;
  })();
  const lines = [hs.map(csvField).join(",")];
  for (const r of rows) lines.push(hs.map((h) => csvField(r[h])).join(","));
  return lines.join("\n");
}

const toJson = (csv, opts) => parse(csv, opts).rows;

// ---- operations (pure; never mutate input) -------------------------------

// Keep only the named columns, in the order given.
function select(rows, cols) {
  const want = Array.isArray(cols) ? cols : [cols];
  return rows.map((r) => { const o = {}; for (const c of want) o[c] = r[c]; return o; });
}

const OPS = {
  eq: (a, b) => String(a) === String(b),
  ne: (a, b) => String(a) !== String(b),
  gt: (a, b) => num(a) > num(b),
  lt: (a, b) => num(a) < num(b),
  gte: (a, b) => num(a) >= num(b),
  lte: (a, b) => num(a) <= num(b),
  contains: (a, b) => String(a).toLowerCase().includes(String(b).toLowerCase()),
  startsWith: (a, b) => String(a).toLowerCase().startsWith(String(b).toLowerCase()),
  nonempty: (a) => String(a == null ? "" : a).trim() !== "",
  empty: (a) => String(a == null ? "" : a).trim() === "",
};

// Keep rows where column `col` relates to `value` by `op` (see OPS).
function filter(rows, { col, op = "eq", value } = {}) {
  // own-property only, or "constructor"/"toString" resolve to Object.prototype and
  // the filter silently keeps every row instead of erroring.
  if (!Object.prototype.hasOwnProperty.call(OPS, op)) throw new Error(`unknown filter op '${op}' (have: ${Object.keys(OPS).join(", ")})`);
  const fn = OPS[op];
  return rows.filter((r) => fn(r[col], value));
}

// Sort by a column, numeric-aware; dir "asc" | "desc". Stable.
function sort(rows, col, dir = "asc") {
  const numeric = columnIsNumeric(rows, col);
  const sign = dir === "desc" ? -1 : 1;
  return rows.map((r, i) => [r, i]).sort((x, y) => {
    const a = x[0][col], b = y[0][col];
    let d;
    if (numeric) d = (num(a) || 0) - (num(b) || 0);
    else d = String(a == null ? "" : a).localeCompare(String(b == null ? "" : b));
    return d !== 0 ? d * sign : x[1] - y[1]; // stable tiebreak
  }).map((p) => p[0]);
}

// Drop duplicate rows. With `cols`, duplicates are decided by those columns only
// (first occurrence kept).
function dedupe(rows, cols) {
  const keyOf = cols ? (r) => (Array.isArray(cols) ? cols : [cols]).map((c) => String(r[c])).join("\u0001") : (r) => JSON.stringify(r);
  const seen = new Set();
  const out = [];
  for (const r of rows) { const k = keyOf(r); if (!seen.has(k)) { seen.add(k); out.push(r); } }
  return out;
}

// Count rows per distinct value of a column -> [{ value, count }], busiest first.
function groupCount(rows, col) {
  const m = new Map();
  for (const r of rows) { const v = String(r[col] == null ? "" : r[col]); m.set(v, (m.get(v) || 0) + 1); }
  return [...m.entries()].map(([value, count]) => ({ value, count })).sort((a, b) => b.count - a.count || a.value.localeCompare(b.value));
}

const AGG = {
  count: (vals) => vals.length,
  sum: (vals) => vals.reduce((s, v) => s + (num(v) || 0), 0),
  avg: (vals) => { const ns = vals.map(num).filter((n) => !Number.isNaN(n)); return ns.length ? ns.reduce((s, v) => s + v, 0) / ns.length : 0; },
  min: (vals) => { const ns = vals.map(num).filter((n) => !Number.isNaN(n)); return ns.length ? Math.min(...ns) : null; },
  max: (vals) => { const ns = vals.map(num).filter((n) => !Number.isNaN(n)); return ns.length ? Math.max(...ns) : null; },
};

// Aggregate a column, optionally grouped by another:
//   aggregate(rows, { fn:"sum", col:"amount" })                 -> number
//   aggregate(rows, { fn:"sum", col:"amount", groupBy:"region"})-> [{ group, value }]
function aggregate(rows, { fn = "sum", col, groupBy } = {}) {
  const agg = AGG[fn];
  if (!agg) throw new Error(`unknown aggregate '${fn}' (have: ${Object.keys(AGG).join(", ")})`);
  if (!groupBy) return agg(rows.map((r) => r[col]));
  const groups = new Map();
  for (const r of rows) { const g = String(r[groupBy] == null ? "" : r[groupBy]); if (!groups.has(g)) groups.set(g, []); groups.get(g).push(r[col]); }
  return [...groups.entries()].map(([group, vals]) => ({ group, value: agg(vals) })).sort((a, b) => (b.value || 0) - (a.value || 0) || a.group.localeCompare(b.group));
}

// Pivot: rows -> a grid summarised by one column down (rowKey) and one across
// (colKey), aggregating `valueCol` in each cell. The everyday "X by month by
// category" table, computed exactly over thousands of rows.
//   pivot(rows, { rowKey:"category", colKey:"month", valueCol:"amount", fn:"sum" })
// Returns { columns:[...], rows:[{ [rowKey], col1, col2, ..., Total }] }.
function pivot(rows, { rowKey, colKey, valueCol, fn = "sum" } = {}) {
  const agg = AGG[fn];
  if (!agg) throw new Error(`unknown aggregate '${fn}' (have: ${Object.keys(AGG).join(", ")})`);
  if (!rowKey || !colKey) throw new Error("pivot needs rowKey and colKey");
  const cols = new Set();
  const cells = new Map(); // rowVal -> colVal -> [values]
  for (const r of rows) {
    const rv = String(r[rowKey] == null ? "" : r[rowKey]);
    const cv = String(r[colKey] == null ? "" : r[colKey]);
    cols.add(cv);
    if (!cells.has(rv)) cells.set(rv, new Map());
    const m = cells.get(rv);
    if (!m.has(cv)) m.set(cv, []);
    m.get(cv).push(valueCol ? r[valueCol] : 1);
  }
  const columns = [...cols].sort();
  const out = [];
  for (const [rv, m] of [...cells.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    const row = { [rowKey]: rv };
    let total = 0;
    for (const c of columns) { const v = m.has(c) ? agg(m.get(c)) : (fn === "sum" || fn === "count" ? 0 : null); row[c] = v; if (typeof v === "number") total += v; }
    row.Total = Math.round(total * 1e9) / 1e9;
    out.push(row);
  }
  return { columns: [...columns, "Total"], rows: out };
}

// Join two row sets on a shared key (left/inner), like a correct VLOOKUP over
// thousands of rows. Returns { rows, unmatched:[leftKeys with no right], duplicateKeys:[right keys seen >1] }.
//   join(left, right, { leftKey:"id", rightKey:"id", type:"left"|"inner", prefix:"r_" })
function join(left, right, { leftKey, rightKey, type = "left", prefix = "" } = {}) {
  const rk = rightKey || leftKey;
  if (!leftKey) throw new Error("join needs leftKey");
  const index = new Map();
  const seen = new Map();
  for (const r of right) { const k = String(r[rk] == null ? "" : r[rk]); seen.set(k, (seen.get(k) || 0) + 1); if (!index.has(k)) index.set(k, r); }
  const duplicateKeys = [...seen.entries()].filter(([, n]) => n > 1).map(([k]) => k);
  const rows = [];
  const unmatched = [];
  for (const l of left) {
    const k = String(l[leftKey] == null ? "" : l[leftKey]);
    const match = index.get(k);
    if (!match) { unmatched.push(k); if (type === "inner") continue; rows.push({ ...l }); continue; }
    const merged = { ...l };
    for (const [key, val] of Object.entries(match)) if (key !== rk || prefix) merged[prefix ? prefix + key : key] = val;
    rows.push(merged);
  }
  return { rows, unmatched, duplicateKeys };
}

module.exports = { parse, toCsv, toJson, select, filter, sort, dedupe, groupCount, aggregate, pivot, join, num, columnIsNumeric, OPS, AGG };
