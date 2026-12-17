// Calculator & quant toolkit — a safe expression evaluator (no eval/code exec)
// plus statistics, everyday finance, base conversion, and date math. All exact
// and free. The thing people reach for a dozen times a day, computed not guessed.

// --- safe expression evaluator: + - * / % ^ ( ), functions, constants ---------
const FUNCS = {
  sqrt: Math.sqrt, abs: Math.abs, round: Math.round, floor: Math.floor, ceil: Math.ceil,
  ln: Math.log, log: (x) => Math.log10(x), log2: Math.log2, exp: Math.exp,
  sin: Math.sin, cos: Math.cos, tan: Math.tan, min: Math.min, max: Math.max, pow: Math.pow,
};
const CONSTS = { pi: Math.PI, e: Math.E, tau: Math.PI * 2 };

function evaluate(expr) {
  const toks = String(expr).match(/\s*(\d+\.?\d*|\.\d+|[A-Za-z_]\w*|[-+*/%^(),])\s*/g);
  if (!toks) return { error: "empty expression" };
  const tokens = toks.map((s) => s.trim());
  let i = 0;
  const peek = () => tokens[i], eat = () => tokens[i++];
  try {
    const parseExpr = () => { let v = parseTerm(); while (peek() === "+" || peek() === "-") { const op = eat(); const r = parseTerm(); v = op === "+" ? v + r : v - r; } return v; };
    function parseTerm() { let v = parsePow(); while (peek() === "*" || peek() === "/" || peek() === "%") { const op = eat(); const r = parsePow(); v = op === "*" ? v * r : op === "/" ? v / r : v % r; } return v; }
    function parsePow() { let v = parseUnary(); if (peek() === "^") { eat(); return v ** parsePow(); } return v; }
    function parseUnary() { if (peek() === "-") { eat(); return -parseUnary(); } if (peek() === "+") { eat(); return parseUnary(); } return parseAtom(); }
    function parseAtom() {
      const tk = eat();
      if (tk === "(") { const v = parseExpr(); if (eat() !== ")") throw new Error("missing )"); return v; }
      if (/^[A-Za-z_]/.test(tk)) {
        const name = tk.toLowerCase();
        // own-property only — otherwise "constructor"/"toString" etc. resolve to
        // Object.prototype members and a bareword like "constructor" quietly becomes
        // a function/NaN instead of an honest "unknown name".
        if (peek() === "(") { eat(); const args = []; if (peek() !== ")") { args.push(parseExpr()); while (peek() === ",") { eat(); args.push(parseExpr()); } } if (eat() !== ")") throw new Error("missing )"); if (!Object.prototype.hasOwnProperty.call(FUNCS, name)) throw new Error(`unknown function ${tk}`); return FUNCS[name](...args); }
        if (Object.prototype.hasOwnProperty.call(CONSTS, name)) return CONSTS[name];
        throw new Error(`unknown name ${tk}`);
      }
      const n = Number(tk); if (Number.isFinite(n)) return n;
      throw new Error(`unexpected "${tk}"`);
    }
    const v = parseExpr();
    if (i < tokens.length) throw new Error(`unexpected "${tokens[i]}"`);
    // An Infinity/NaN result (÷0, 0/0, sqrt of a negative, …) is not an answer —
    // say so plainly instead of returning value:null (what JSON makes of Infinity).
    if (!Number.isFinite(v)) throw new Error(Number.isNaN(v) ? "result is undefined (e.g. 0/0 or sqrt of a negative)" : "result is infinite (division by zero?)");
    return { value: Math.round(v * 1e10) / 1e10, expr: String(expr) };
  } catch (e) { return { error: e.message }; }
}

// --- statistics over a list of numbers ---------------------------------------
function stats(nums) {
  const xs = (Array.isArray(nums) ? nums : String(nums).split(/[\s,]+/)).map(Number).filter(Number.isFinite);
  if (!xs.length) return { error: "no numbers given" };
  const n = xs.length, sum = xs.reduce((a, b) => a + b, 0), mean = sum / n;
  const sorted = [...xs].sort((a, b) => a - b);
  const median = n % 2 ? sorted[(n - 1) / 2] : (sorted[n / 2 - 1] + sorted[n / 2]) / 2;
  const variance = xs.reduce((a, b) => a + (b - mean) ** 2, 0) / n;
  const freq = {}; let mode = sorted[0], best = 0; for (const x of xs) { freq[x] = (freq[x] || 0) + 1; if (freq[x] > best) { best = freq[x]; mode = x; } }
  const pct = (p) => { const idx = (p / 100) * (n - 1); const lo = Math.floor(idx), hi = Math.ceil(idx); return sorted[lo] + (sorted[hi] - sorted[lo]) * (idx - lo); };
  const round = (x) => Math.round(x * 1e6) / 1e6;
  return { count: n, sum: round(sum), mean: round(mean), median: round(median), mode, min: sorted[0], max: sorted[n - 1], range: round(sorted[n - 1] - sorted[0]), variance: round(variance), stddev: round(Math.sqrt(variance)), p25: round(pct(25)), p75: round(pct(75)), p90: round(pct(90)) };
}

// --- everyday finance --------------------------------------------------------
const r2 = (x) => Math.round(x * 100) / 100;
const finance = {
  // Equated monthly instalment for a loan.
  emi(principal, annualRatePct, months) {
    const r = (annualRatePct / 100) / 12; if (r === 0) return { emi: r2(principal / months), total: r2(principal), interest: 0 };
    const emi = principal * r * (1 + r) ** months / ((1 + r) ** months - 1);
    const total = emi * months; return { emi: r2(emi), total: r2(total), interest: r2(total - principal), months };
  },
  compoundInterest(principal, annualRatePct, years, perYear = 1) {
    const amount = principal * (1 + (annualRatePct / 100) / perYear) ** (perYear * years);
    return { amount: r2(amount), interest: r2(amount - principal), principal, years };
  },
  simpleInterest(principal, annualRatePct, years) { const interest = principal * (annualRatePct / 100) * years; return { interest: r2(interest), amount: r2(principal + interest) }; },
  percentage(part, whole) { return whole === 0 ? { error: "whole is 0" } : { percent: r2((part / whole) * 100) }; },
  percentChange(from, to) { return from === 0 ? { error: "from is 0" } : { percentChange: r2(((to - from) / Math.abs(from)) * 100) }; },
  tip(amount, pct = 15, split = 1) { const tip = amount * pct / 100; const total = amount + tip; return { tip: r2(tip), total: r2(total), perPerson: r2(total / Math.max(1, split)) }; },
  discount(price, pct) { const save = price * pct / 100; return { final: r2(price - save), saved: r2(save) }; },
};

// --- base / radix conversion -------------------------------------------------
function convertBase(value, fromBase = 10, toBase = 16) {
  const raw = String(value).trim();
  if (!(fromBase >= 2 && fromBase <= 36 && toBase >= 2 && toBase <= 36)) return { error: "base must be between 2 and 36" };
  // Validate EVERY digit is legal for fromBase. parseInt alone stops at the first
  // bad character and silently returns the partial value — so "12" in base 2 would
  // come back as 1, and "10 apples" as 10. Reject those instead.
  const body = raw.replace(/^[+-]/, "").toLowerCase();
  const bad = !/^[+-]?[0-9a-z]+$/i.test(raw) || [...body].some((ch) => (ch <= "9" ? ch.charCodeAt(0) - 48 : ch.charCodeAt(0) - 87) >= fromBase);
  if (bad) return { error: `"${value}" isn't a valid base-${fromBase} number` };
  const n = parseInt(raw, fromBase);
  if (Number.isNaN(n)) return { error: `"${value}" isn't a valid base-${fromBase} number` };
  return { value: String(value), fromBase, toBase, result: n.toString(toBase).toUpperCase(), decimal: n };
}

// --- date math ---------------------------------------------------------------
const DAY = 86400000;
function parseDate(s) { if (s instanceof Date) return s; const d = new Date(s); return isNaN(d) ? null : d; }
const dates = {
  diff(a, b, unit = "days") { const da = parseDate(a), db = parseDate(b); if (!da || !db) return { error: "bad date" }; const ms = Math.abs(db - da); const u = { days: DAY, weeks: DAY * 7, hours: 3600000, minutes: 60000, months: DAY * 30.4375, years: DAY * 365.25 }[unit] || DAY; return { diff: Math.round((ms / u) * 100) / 100, unit }; },
  add(date, n, unit = "days") { const d = parseDate(date); if (!d) return { error: "bad date" }; const out = new Date(d); if (unit === "days") out.setDate(d.getDate() + n); else if (unit === "weeks") out.setDate(d.getDate() + n * 7); else if (unit === "months") out.setMonth(d.getMonth() + n); else if (unit === "years") out.setFullYear(d.getFullYear() + n); return { result: out.toISOString().slice(0, 10) }; },
  businessDays(a, b) { let da = parseDate(a), db = parseDate(b); if (!da || !db) return { error: "bad date" }; if (da > db) [da, db] = [db, da]; let n = 0; const d = new Date(da); while (d <= db) { const w = d.getDay(); if (w !== 0 && w !== 6) n++; d.setDate(d.getDate() + 1); } return { businessDays: n }; },
  age(dob, on) { const d = parseDate(dob), ref = parseDate(on) || new Date(); if (!d) return { error: "bad date" }; let years = ref.getFullYear() - d.getFullYear(); const m = ref.getMonth() - d.getMonth(); if (m < 0 || (m === 0 && ref.getDate() < d.getDate())) years--; return { years }; },
};

module.exports = { evaluate, stats, finance, convertBase, dates, FUNCS, CONSTS };
