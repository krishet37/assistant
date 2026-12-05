#!/usr/bin/env node
// Hermetic tests for the life-log brain — fused search over records (temp file),
// injected file search, and injected screen memory.
require("dotenv").config({ quiet: true });
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");

const TMP = path.join(os.tmpdir(), `friday-lifelog-${process.pid}.json`);
process.env.FRIDAY_RECORDS_FILE = TMP;
try { fs.unlinkSync(TMP); } catch {}

let pass = 0, fail = 0;
const t = async (name, fn) => { try { await fn(); pass++; console.log(`PASS  ${name}`); } catch (e) { fail++; console.log(`FAIL  ${name}\n      ${e.message}`); } };

const records = require("../src/work/records");
const lifeLog = require("../src/work/lifeLog");

// seed a mail follow-up mentioning "Acme invoice"
records.addMailFollowUp({ who: "Acme", what: "pay the Acme invoice", due: "2026-12-10" });

const searchFiles = (q) => (/invoice/i.test(q) ? [{ name: "acme-invoice.pdf", path: "C:/docs/acme-invoice.pdf" }] : []);
const screenQuery = (q) => (/invoice/i.test(q) ? [{ window: "Chrome — Acme billing", text: "Invoice #88 total $1200", when: "2026-12-02T10:00:00Z", at: 1764673200000 }] : []);

(async () => {
  await t("search: fuses files + records/follow-ups + screens for one query", () => {
    const r = lifeLog.search("invoice", { searchFiles, screenQuery });
    const kinds = new Set(r.results.map((x) => x.kind));
    assert.ok(kinds.has("file"), "has a file hit");
    assert.ok(kinds.has("follow-up"), "has the mail follow-up");
    assert.ok(kinds.has("screen"), "has the screen we saw");
  });

  await t("search: the screen hit carries window + timestamp", () => {
    const r = lifeLog.search("invoice", { searchFiles, screenQuery });
    const scr = r.results.find((x) => x.kind === "screen");
    assert.ok(scr && /Acme billing/.test(scr.title) && /Invoice #88/.test(scr.detail));
  });

  await t("search: sources filter restricts to screens only", () => {
    const r = lifeLog.search("invoice", { sources: ["screen"], searchFiles, screenQuery });
    assert.ok(r.results.length >= 1 && r.results.every((x) => x.kind === "screen"));
  });

  await t("search: empty query returns a clean note", () => {
    const r = lifeLog.search("  ", { searchFiles, screenQuery });
    assert.ok(r.results.length === 0 && /something to search/.test(r.note));
  });

  await t("search: a throwing screen source doesn't break the fused search", () => {
    const r = lifeLog.search("invoice", { searchFiles, screenQuery: () => { throw new Error("no screen mem"); } });
    assert.ok(r.results.some((x) => x.kind === "file" || x.kind === "follow-up"));
  });

  await t("render: labels every source type", () => {
    const txt = lifeLog.render(lifeLog.search("invoice", { searchFiles, screenQuery }));
    assert.ok(/\[file\]/.test(txt) && /\[screen\]/.test(txt) && /\[follow-up\]/.test(txt));
  });

  try { fs.unlinkSync(TMP); } catch {}
  console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
