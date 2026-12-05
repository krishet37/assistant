#!/usr/bin/env node
// Hermetic tests for the receipt -> expense ledger. Temp ledger; fake extract.
require("dotenv").config({ quiet: true });
const assert = require("assert");
const fs = require("fs"), os = require("os"), path = require("path");
const TMP = path.join(os.tmpdir(), `friday-ledger-${process.pid}.jsonl`);
process.env.FRIDAY_LEDGER_FILE = TMP;
try { fs.unlinkSync(TMP); } catch {}

let pass = 0, fail = 0;
const t = async (name, fn) => { try { await fn(); pass++; console.log(`PASS  ${name}`); } catch (e) { fail++; console.log(`FAIL  ${name}\n      ${e.message}`); } };

const el = require("../src/work/expenseLedger");

(async () => {
  await t("parseAmount: handles symbols, commas, and both separators", () => {
    assert.strictEqual(el.parseAmount("$1,200.50"), 1200.5);
    assert.strictEqual(el.parseAmount("INR 999"), 999);
    assert.strictEqual(el.parseAmount("1.200,75"), 1200.75);
    assert.strictEqual(el.parseAmount(42), 42);
  });

  await t("guessCategory: maps vendors to categories", () => {
    assert.strictEqual(el.guessCategory("Uber BV"), "travel");
    assert.strictEqual(el.guessCategory("Amazon"), "shopping");
    assert.strictEqual(el.guessCategory("AWS"), "software");
    assert.strictEqual(el.guessCategory("Joe's Hardware"), "other");
  });

  await t("fromReceipt: extracts + logs a normalized entry", async () => {
    const extract = async () => ({ vendor: "Uber", date: "2026-12-03", total: "$24.50", currency: "USD" });
    const r = await el.fromReceipt("receipt text", { extract });
    assert.ok(r.entry.total === 24.5 && r.entry.category === "travel" && r.entry.currency === "USD");
  });

  await t("add + report: sums by category and vendor for a month", () => {
    el.add({ vendor: "Amazon", date: "2026-12-10", total: "100", currency: "USD" });
    el.add({ vendor: "Swiggy", date: "2026-12-11", total: "20", currency: "USD" });
    el.add({ vendor: "Amazon", date: "2026-11-05", total: "500", currency: "USD" }); // different month
    const rep = el.report({ month: "2026-12" });
    assert.ok(rep.count === 3, `got ${rep.count}`); // Uber(24.5)+Amazon(100)+Swiggy(20)
    assert.strictEqual(rep.total, 144.5);
    assert.ok(rep.byCategory.travel === 24.5 && rep.byCategory.shopping === 100 && rep.byCategory.food === 20);
  });

  await t("report all: includes other months", () => {
    const all = el.report({});
    assert.ok(all.total === 644.5 && all.byVendor.Amazon === 600);
  });

  await t("fromReceipt: requires extract()", async () => {
    await assert.rejects(() => el.fromReceipt("x", {}));
  });

  await t("load: a corrupt ledger line is skipped, not fatal", () => {
    fs.appendFileSync(TMP, "{broken json\n");
    assert.ok(el.report({}).count >= 4, "still reads the good rows");
  });

  try { fs.unlinkSync(TMP); } catch {}
  console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
