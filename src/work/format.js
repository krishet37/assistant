// Deterministic number/money formatting + parsing — the everyday "make this
// number presentable" and "read this messy number" jobs, done exactly. No model.
//   formatNumber(1234.5)            -> "1,234.5"
//   formatCurrency(1234.5,{symbol:"₹"}) -> "₹1,234.50"
//   formatPercent(0.1234)          -> "12.34%"
//   parseNumber("$1,234.50")       -> 1234.5 ; parseNumber("2.5k") -> 2500
//   numberToWords(1234)            -> "one thousand two hundred thirty-four"
//   ordinal(22)                    -> "22nd"

function group(intStr) { return intStr.replace(/\B(?=(\d{3})+(?!\d))/g, ","); }

function formatNumber(n, { decimals, thousands = true } = {}) {
  const num = Number(n);
  if (!Number.isFinite(num)) return "";
  const fixed = decimals != null ? num.toFixed(decimals) : String(num);
  const neg = fixed.startsWith("-");
  const [i, d] = fixed.replace(/^-/, "").split(".");
  return (neg ? "-" : "") + (thousands ? group(i) : i) + (d ? "." + d : "");
}

function formatCurrency(n, { symbol = "$", code, decimals = 2 } = {}) {
  const num = Number(n);
  if (!Number.isFinite(num)) return "";
  const body = formatNumber(Math.abs(num), { decimals });
  const s = `${symbol}${body}`;
  return (num < 0 ? `-${s}` : s) + (code ? ` ${code}` : "");
}

// value is a fraction (0.12 -> "12%") unless asRatio:false (12 -> "12%").
function formatPercent(n, { decimals = 2, asRatio = true } = {}) {
  const num = Number(n);
  if (!Number.isFinite(num)) return "";
  return formatNumber((asRatio ? num * 100 : num), { decimals }) + "%";
}

// Parse a messy number: strips currency symbols, commas, spaces; understands a
// trailing %, and k/m/b/thousand/million/billion multipliers. NaN if not numeric.
function parseNumber(s) {
  if (typeof s === "number") return s;
  let t = String(s == null ? "" : s).trim().toLowerCase().replace(/[₹$£€,\s]/g, "");
  let mult = 1;
  if (/%$/.test(t)) { t = t.slice(0, -1); mult = 0.01; }
  const m = t.match(/^([+-]?\d*\.?\d+)(k|m|b|thousand|million|billion)?$/);
  if (!m) return NaN;
  const suffix = { k: 1e3, thousand: 1e3, m: 1e6, million: 1e6, b: 1e9, billion: 1e9 }[m[2]] || 1;
  return parseFloat(m[1]) * suffix * mult;
}

const ONES = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"];
const TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];
const SCALES = ["", " thousand", " million", " billion", " trillion"];

function under1000(n) {
  let out = "";
  if (n >= 100) { out += ONES[Math.floor(n / 100)] + " hundred"; n %= 100; if (n) out += " "; }
  if (n >= 20) { out += TENS[Math.floor(n / 10)]; n %= 10; if (n) out += "-" + ONES[n]; }
  else if (n > 0) out += ONES[n];
  return out;
}

// numberToWords for an integer (handles negatives); drops any fraction.
function numberToWords(n) {
  let num = Math.trunc(Number(n));
  if (!Number.isFinite(num)) return "";
  if (num === 0) return "zero";
  const neg = num < 0; num = Math.abs(num);
  const parts = [];
  let scale = 0;
  while (num > 0 && scale < SCALES.length) {
    const chunk = num % 1000;
    if (chunk) parts.unshift(under1000(chunk) + SCALES[scale]);
    num = Math.floor(num / 1000); scale++;
  }
  return (neg ? "negative " : "") + parts.join(" ");
}

function ordinal(n) {
  const num = Math.trunc(Number(n));
  const s = ["th", "st", "nd", "rd"], v = Math.abs(num) % 100;
  return num + (s[(v - 20) % 10] || s[v] || s[0]);
}

module.exports = { formatNumber, formatCurrency, formatPercent, parseNumber, numberToWords, ordinal };
