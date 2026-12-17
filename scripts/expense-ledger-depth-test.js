// DEPTH battery for expenseLedger — 20 adversarial scenarios. Receipt → ledger entry
// → monthly report. Adversarial amount parsing (US vs EU separators, currency
// words), category guessing, hermetic append-only ledger (FRIDAY_LEDGER_FILE temp),
// month filtering, category/vendor totals, and fromReceipt with an injected
// extractor. No model (extract injected), no network.
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fri-led-"));
process.env.FRIDAY_LEDGER_FILE = path.join(dir, "ledger.jsonl");
const L = require("../src/work/expenseLedger");

let pass = 0, fail = 0;
const T = (name, fn) => { try { fn(); pass++; } catch (e) { fail++; console.log("FAIL ", name, "\n      ", String((e && e.message) || e).split("\n")[0]); } };
const seq = [];
const A = (name, fn) => seq.push([name, fn]);

// ── parseAmount ──────────────────────────────────────────────────────────────
T("parses US formatting ($1,200.50)", () => assert.strictEqual(L.parseAmount("$1,200.50"), 1200.5));
T("parses EU formatting (1.200,50)", () => assert.strictEqual(L.parseAmount("1.200,50"), 1200.5));
T("parses a currency-word amount (INR 999)", () => assert.strictEqual(L.parseAmount("INR 999"), 999));
T("passes a number through", () => assert.strictEqual(L.parseAmount(42.5), 42.5));
T("non-numeric → 0", () => assert.strictEqual(L.parseAmount("free"), 0));
T("plain thousands with a comma", () => assert.strictEqual(L.parseAmount("2,500"), 2500));

// ── guessCategory ────────────────────────────────────────────────────────────
T("Uber → travel", () => assert.strictEqual(L.guessCategory("Uber Trip"), "travel"));
T("Amazon → shopping", () => assert.strictEqual(L.guessCategory("Amazon.in"), "shopping"));
T("Swiggy → food", () => assert.strictEqual(L.guessCategory("Swiggy"), "food"));
T("AWS → software", () => assert.strictEqual(L.guessCategory("AWS Cloud"), "software"));
T("electricity → utilities", () => assert.strictEqual(L.guessCategory("State Electric Board"), "utilities"));
T("unknown vendor → other", () => assert.strictEqual(L.guessCategory("Bob's Widgets"), "other"));

// ── add / report / list (hermetic) ───────────────────────────────────────────
A("add stores an entry with a guessed category", () => { const e = L.add({ vendor: "Uber", total: "$10", date: "2026-06-01" }); assert.strictEqual(e.category, "travel"); assert.strictEqual(e.total, 10); });
A("report totals across entries", () => { L.add({ vendor: "Amazon", total: "₹500", date: "2026-06-02" }); L.add({ vendor: "Swiggy", total: "₹300", date: "2026-06-03" }); const r = L.report(); assert.ok(r.total >= 810); assert.strictEqual(r.count, 3); });
A("report groups by category", () => { const r = L.report(); assert.ok(r.byCategory.travel === 10 && r.byCategory.food === 300); });
A("report groups by vendor", () => { const r = L.report(); assert.ok(r.byVendor.Amazon === 500); });
A("report filters by month", () => { L.add({ vendor: "Ola", total: "50", date: "2026-07-01" }); const june = L.report({ month: "2026-06" }); assert.strictEqual(june.count, 3); });
A("list filters by since-date", () => { assert.ok(L.list({ since: "2026-07-01" }).every((r) => r.date >= "2026-07-01")); });
A("render summarizes the report", () => { const r = L.report({ month: "2026-06" }); assert.ok(/Expenses \(2026-06\)/.test(L.render(r)) && /By category:/.test(L.render(r))); });
A("fromReceipt uses an injected extractor and files an entry", async () => {
  const extract = async () => ({ vendor: "Zomato", total: "₹450", date: "2026-06-05" });
  const r = await L.fromReceipt("raw receipt text", { extract });
  assert.strictEqual(r.extracted.vendor, "Zomato");
  assert.strictEqual(r.entry.category, "food");
  assert.strictEqual(r.entry.total, 450);
});
A("fromReceipt without an extractor throws", async () => { let threw = false; try { await L.fromReceipt("x", {}); } catch { threw = true; } assert.ok(threw); });

(async () => { for (const [n, fn] of seq) { try { await fn(); pass++; } catch (e) { fail++; console.log("FAIL ", n, "\n      ", String((e && e.message) || e).split("\n")[0]); } } console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0); })();
