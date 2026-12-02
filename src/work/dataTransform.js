// Data transform toolkit — the column-level operations tabular.js doesn't have,
// plus a recipe runner that chains them (and tabular's filter/sort/aggregate) into
// a pipeline. Split one column into many, merge several into one, compute a new
// column from a safe arithmetic expression over the numeric columns, remap values,
// fill blanks, reformat dates. Free, deterministic — the math is computed, not
// guessed, and the expression evaluator is a tiny parser (no eval, no code exec).

const T = require("./tabular");

// --- a safe arithmetic evaluator over a row's numeric columns ----------------
// Supports + - * / % ( ), numbers, and bare column identifiers. Nothing else —
// no function calls, no property access, no code execution.
function compileExpr(expr) {
  const toks = String(expr).match(/\s*([A-Za-z_][\w]*|\d+\.?\d*|\.\d+|[-+*/%()])\s*/g);
  if (!toks) throw new Error("empty expression");
  const tokens = toks.map((s) => s.trim());
  let i = 0;
  const peek = () => tokens[i], next = () => tokens[i++];
  function parseExpr() { let v = parseTerm(); while (peek() === "+" || peek() === "-") { const op = next(); const r = parseTerm(); const left = v; v = (row) => (op === "+" ? left(row) + r(row) : left(row) - r(row)); } return v; }
  function parseTerm() { let v = parseFactor(); while (peek() === "*" || peek() === "/" || peek() === "%") { const op = next(); const r = parseFactor(); const left = v; v = (row) => { const a = left(row), b = r(row); return op === "*" ? a * b : op === "/" ? (b === 0 ? 0 : a / b) : a % b; }; } return v; }
  function parseFactor() {
    const tk = next();
    if (tk === "(") { const v = parseExpr(); if (next() !== ")") throw new Error("missing )"); return v; }
    if (tk === "-") { const v = parseFactor(); return (row) => -v(row); }
    if (tk === "+") { return parseFactor(); }
    if (/^[A-Za-z_]/.test(tk)) return (row) => { const n = Number(String(row[tk]).replace(/,/g, "")); return Number.isFinite(n) ? n : 0; };
    const num = Number(tk); if (Number.isFinite(num)) return () => num;
    throw new Error(`unexpected token "${tk}"`);
  }
  const fn = parseExpr();
  if (i < tokens.length) throw new Error(`unexpected "${tokens[i]}"`);
  return fn;
}

// computeColumn(rows, { name, expr, round }) -> new rows with `name` added.
function computeColumn(rows, { name, expr, round } = {}) {
  if (!name || !expr) return { error: "name and expr are required" };
  let fn; try { fn = compileExpr(expr); } catch (e) { return { error: `bad expression: ${e.message}` }; }
  const out = rows.map((r) => { let v = fn(r); if (round != null) v = Math.round(v * 10 ** round) / 10 ** round; return { ...r, [name]: v }; });
  return { rows: out };
}

function splitColumn(rows, { col, sep = ",", into } = {}) {
  if (!col) return { error: "col is required" };
  return { rows: rows.map((r) => { const parts = String(r[col] ?? "").split(sep).map((s) => s.trim()); const add = {}; (into || parts.map((_, i) => `${col}_${i + 1}`)).forEach((name, i) => { add[name] = parts[i] ?? ""; }); return { ...r, ...add }; }) };
}

function mergeColumns(rows, { cols, into, sep = " ", keep = false } = {}) {
  if (!Array.isArray(cols) || !cols.length || !into) return { error: "cols[] and into are required" };
  return { rows: rows.map((r) => { const merged = cols.map((c) => r[c] ?? "").filter((v) => v !== "").join(sep); const o = { ...r, [into]: merged }; if (!keep) for (const c of cols) if (c !== into) delete o[c]; return o; }) };
}

function renameColumns(rows, map = {}) {
  return { rows: rows.map((r) => { const o = {}; for (const [k, v] of Object.entries(r)) o[map[k] || k] = v; return o; }) };
}

function mapValues(rows, { col, mapping = {}, default: def } = {}) {
  if (!col) return { error: "col is required" };
  const lower = {}; for (const [k, v] of Object.entries(mapping)) lower[String(k).toLowerCase()] = v;
  return { rows: rows.map((r) => { const key = String(r[col] ?? "").toLowerCase(); const mapped = key in lower ? lower[key] : (def !== undefined ? def : r[col]); return { ...r, [col]: mapped }; }) };
}

function fillMissing(rows, { col, value = "", method } = {}) {
  if (!col) return { error: "col is required" };
  if (method === "down") { let last = value; return { rows: rows.map((r) => { const v = r[col]; if (v === "" || v == null) return { ...r, [col]: last }; last = v; return r; }) }; }
  return { rows: rows.map((r) => (r[col] === "" || r[col] == null ? { ...r, [col]: value } : r)) };
}

// reformatDate(rows, { col, to }) — parse common date shapes -> ISO (yyyy-mm-dd)
// or a given token format (yyyy, mm, dd, d, m).
function reformatDate(rows, { col, to = "yyyy-mm-dd" } = {}) {
  if (!col) return { error: "col is required" };
  const parse = (s) => {
    s = String(s || "").trim(); if (!s) return null;
    let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/); if (m) return new Date(+m[1], +m[2] - 1, +m[3]);
    m = s.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{2,4})/); if (m) { const y = +m[3] < 100 ? 2000 + +m[3] : +m[3]; return new Date(y, +m[2] - 1, +m[1]); }
    const d = new Date(s); return isNaN(d) ? null : d;
  };
  const fmt = (d) => to.replace(/yyyy/g, d.getFullYear()).replace(/mm/g, String(d.getMonth() + 1).padStart(2, "0")).replace(/dd/g, String(d.getDate()).padStart(2, "0")).replace(/\bm\b/g, d.getMonth() + 1).replace(/\bd\b/g, d.getDate());
  return { rows: rows.map((r) => { const d = parse(r[col]); return d ? { ...r, [col]: fmt(d) } : r; }) };
}

// runRecipe(rows, ops[]) -> { rows, steps } — chain transforms + tabular ops.
// Each op: { op: "<name>", ...args }. Unknown op -> error with the step index.
function runRecipe(rows, ops = []) {
  let cur = rows; const steps = [];
  for (let i = 0; i < ops.length; i++) {
    const o = ops[i]; const name = o.op;
    let res;
    try {
      switch (name) {
        case "compute": res = computeColumn(cur, o); break;
        case "split": res = splitColumn(cur, o); break;
        case "merge": res = mergeColumns(cur, o); break;
        case "rename": res = renameColumns(cur, o.map ? o : { map: o.mapping }); break;
        case "map": res = mapValues(cur, o); break;
        case "fill": res = fillMissing(cur, o); break;
        case "reformatDate": res = reformatDate(cur, o); break;
        case "filter": res = { rows: T.filter(cur, o) }; break;
        case "sort": res = { rows: T.sort(cur, o.col, o.dir) }; break;
        case "dedupe": res = { rows: T.dedupe(cur, o.cols) }; break;
        case "select": res = { rows: T.select(cur, o.cols) }; break;
        default: return { error: `step ${i + 1}: unknown op "${name}"`, steps };
      }
    } catch (e) { return { error: `step ${i + 1} (${name}) failed: ${e.message}`, steps }; }
    if (res.error) return { error: `step ${i + 1} (${name}): ${res.error}`, steps };
    cur = res.rows; steps.push({ op: name, rows: cur.length });
  }
  return { rows: cur, steps };
}

module.exports = { computeColumn, splitColumn, mergeColumns, renameColumns, mapValues, fillMissing, reformatDate, runRecipe, compileExpr };
