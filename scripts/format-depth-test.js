// DEPTH battery for format — 24 adversarial scenarios. Deterministic number/money
// formatting + parsing of messy input: thousands grouping, currency, percent (ratio
// vs already-a-percent), parseNumber (symbols/commas/k-m-b/%), number-to-words, and
// ordinals. Edge cases: negatives, non-numeric → "", teens/tens spelling. No model.
const assert = require("assert");
const F = require("../src/work/format");

let pass = 0, fail = 0;
const T = (name, fn) => { try { fn(); pass++; } catch (e) { fail++; console.log("FAIL ", name, "\n      ", String((e && e.message) || e).split("\n")[0]); } };

// ── formatNumber ─────────────────────────────────────────────────────────────
T("groups thousands", () => assert.strictEqual(F.formatNumber(1234.5), "1,234.5"));
T("fixes decimals when asked", () => assert.strictEqual(F.formatNumber(1234.5, { decimals: 2 }), "1,234.50"));
T("handles negatives", () => assert.strictEqual(F.formatNumber(-1234567), "-1,234,567"));
T("can disable grouping", () => assert.strictEqual(F.formatNumber(1234, { thousands: false }), "1234"));
T("non-numeric → empty string", () => assert.strictEqual(F.formatNumber("abc"), ""));

// ── formatCurrency ───────────────────────────────────────────────────────────
T("rupee currency with 2 decimals", () => assert.strictEqual(F.formatCurrency(1234.5, { symbol: "₹" }), "₹1,234.50"));
T("negative currency keeps the sign before the symbol", () => assert.strictEqual(F.formatCurrency(-5, {}), "-$5.00"));
T("a currency code is appended", () => assert.strictEqual(F.formatCurrency(100, { code: "USD" }), "$100.00 USD"));
T("non-numeric currency → empty string", () => assert.strictEqual(F.formatCurrency("x"), ""));

// ── formatPercent ────────────────────────────────────────────────────────────
T("a ratio becomes a percent", () => assert.strictEqual(F.formatPercent(0.1234), "12.34%"));
T("an already-percent value with asRatio:false", () => assert.strictEqual(F.formatPercent(12, { asRatio: false }), "12.00%"));
T("percent decimals are configurable", () => assert.strictEqual(F.formatPercent(0.5, { decimals: 0 }), "50%"));

// ── parseNumber ──────────────────────────────────────────────────────────────
T("strips currency symbol + commas", () => assert.strictEqual(F.parseNumber("$1,234.50"), 1234.5));
T("understands a k suffix", () => assert.strictEqual(F.parseNumber("2.5k"), 2500));
T("understands million", () => assert.strictEqual(F.parseNumber("1 million"), 1e6));
T("a trailing percent becomes a fraction", () => assert.strictEqual(F.parseNumber("50%"), 0.5));
T("Indian-grouped rupees parse", () => assert.strictEqual(F.parseNumber("₹1,00,000"), 100000));
T("a passthrough number returns itself", () => assert.strictEqual(F.parseNumber(42), 42));
T("non-numeric → NaN", () => assert.ok(Number.isNaN(F.parseNumber("abc"))));

// ── numberToWords ────────────────────────────────────────────────────────────
T("spells a four-digit number", () => assert.strictEqual(F.numberToWords(1234), "one thousand two hundred thirty-four"));
T("zero is 'zero'", () => assert.strictEqual(F.numberToWords(0), "zero"));
T("negatives are prefixed", () => assert.strictEqual(F.numberToWords(-5), "negative five"));
T("a round million", () => assert.strictEqual(F.numberToWords(1000000), "one million"));

// ── ordinal ──────────────────────────────────────────────────────────────────
T("ordinals incl the 11-13 exception", () => assert.deepStrictEqual([1, 2, 3, 11, 12, 13, 22, 101].map(F.ordinal), ["1st", "2nd", "3rd", "11th", "12th", "13th", "22nd", "101st"]));

console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
