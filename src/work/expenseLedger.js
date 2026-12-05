// Receipt → expense ledger. Drop a receipt/invoice; docExtract pulls the fields;
// this normalizes them into a ledger entry, keeps a running local ledger, and
// gives a monthly report by category and vendor. extract() is injected
// (docExtract.extractInvoice in Friday). Ledger path = FRIDAY_LEDGER_FILE.

const fs = require("fs");
const path = require("path");

function ledgerFile() { return process.env.FRIDAY_LEDGER_FILE || path.join(process.cwd(), "data", "friday", "ledger.jsonl"); }
const todayIso = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };

function load() {
  let raw; try { raw = fs.readFileSync(ledgerFile(), "utf8"); } catch { return []; }
  const out = [];
  for (const l of raw.split("\n")) { if (!l) continue; try { out.push(JSON.parse(l)); } catch { /* skip corrupt line */ } }
  return out;
}

// Parse "$1,200.50" / "1.200,50" / "INR 999" -> 1200.5 (best-effort).
function parseAmount(v) {
  if (typeof v === "number") return v;
  const s = String(v || "").replace(/[^0-9.,-]/g, "");
  if (!s) return 0;
  // if both separators, assume the last one is the decimal
  const lastDot = s.lastIndexOf("."), lastComma = s.lastIndexOf(",");
  let norm = s;
  if (lastDot >= 0 && lastComma >= 0) norm = lastComma > lastDot ? s.replace(/\./g, "").replace(",", ".") : s.replace(/,/g, "");
  else norm = s.replace(/,/g, "");
  const n = parseFloat(norm);
  return isNaN(n) ? 0 : n;
}

const CATEGORY = [
  [/uber|ola|lyft|taxi|flight|air|rail|train|hotel|airbnb/i, "travel"],
  [/amazon|flipkart|store|mart|shop/i, "shopping"],
  [/swiggy|zomato|restaurant|cafe|coffee|food|grocery/i, "food"],
  [/aws|azure|google cloud|github|figma|notion|slack|zoom|subscription|saas/i, "software"],
  [/electric|power|water|gas|internet|broadband|phone|mobile|utility/i, "utilities"],
];
function guessCategory(vendor) { const v = String(vendor || ""); for (const [re, cat] of CATEGORY) if (re.test(v)) return cat; return "other"; }

function add(entry = {}) {
  const e = {
    vendor: entry.vendor || "unknown",
    date: entry.date || todayIso(),
    total: parseAmount(entry.total),
    currency: entry.currency || "",
    category: entry.category || guessCategory(entry.vendor),
    note: entry.note || "",
    at: new Date().toISOString(),
  };
  const f = ledgerFile();
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.appendFileSync(f, JSON.stringify(e) + "\n");
  return e;
}

// fromReceipt(text, { extract }) -> { extracted, entry }
async function fromReceipt(text, { extract } = {}) {
  if (typeof extract !== "function") throw new Error("fromReceipt needs an extract() (docExtract)");
  const f = (await extract(text)) || {};
  return { extracted: f, entry: add({ vendor: f.vendor || f.billTo, date: f.date || f.dueDate, total: f.total, currency: f.currency, category: f.category }) };
}

// report({ month: "YYYY-MM" }) -> totals by category and vendor.
function report({ month = null } = {}) {
  let rows = load();
  if (month) rows = rows.filter((r) => String(r.date).startsWith(month));
  const byCategory = {}, byVendor = {};
  let total = 0;
  for (const r of rows) { total += r.total || 0; byCategory[r.category] = (byCategory[r.category] || 0) + (r.total || 0); byVendor[r.vendor] = (byVendor[r.vendor] || 0) + (r.total || 0); }
  return { month: month || "all", count: rows.length, total: Math.round(total * 100) / 100, byCategory, byVendor, currency: (rows[0] && rows[0].currency) || "" };
}

function list({ since = null } = {}) { return load().filter((r) => !since || r.date >= since); }

function render(rep) {
  const L = [`Expenses (${rep.month}) — ${rep.count} item(s), total ${rep.currency} ${rep.total}`];
  const cats = Object.entries(rep.byCategory).sort((a, b) => b[1] - a[1]);
  if (cats.length) { L.push("By category:"); cats.forEach(([c, v]) => L.push(`  ${c}: ${rep.currency} ${Math.round(v * 100) / 100}`)); }
  return L.join("\n");
}

module.exports = { add, fromReceipt, report, list, render, parseAmount, guessCategory, ledgerFile };
