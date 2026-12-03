#!/usr/bin/env node
// Hermetic tests for Tier-2 features: scheduling intelligence (deterministic) and
// document structured-extraction + meaning-compare (fake llm).
require("dotenv").config({ quiet: true });
const assert = require("assert");

let pass = 0, fail = 0;
const t = async (name, fn) => { try { await fn(); pass++; console.log(`PASS  ${name}`); } catch (e) { fail++; console.log(`FAIL  ${name}\n      ${e.message}`); } };

const sched = require("../src/work/scheduling");
const docx = require("../src/work/docExtract");

const NOW = () => new Date("2026-12-07T08:00:00");
const EVENTS = [
  { start: "2026-12-07T10:00:00", end: "2026-12-07T11:00:00", title: "Standup" },
  { start: "2026-12-07T14:00:00", end: "2026-12-07T15:30:00", title: "Design review" },
];

(async () => {
  // ---- #9 scheduling ----
  await t("freeSlots: finds open gaps in working hours around meetings", () => {
    const slots = sched.freeSlots(EVENTS, { from: "2026-12-07T00:00:00", to: "2026-12-07T23:59:00", durationMin: 30, now: NOW });
    // expect: 09-10, 11-14, 15:30-18
    assert.strictEqual(slots.length, 3);
    assert.strictEqual(slots[0].start.getHours(), 9);
    assert.ok(slots.every((s) => s.minutes >= 30));
  });
  await t("freeSlots: respects durationMin (drops gaps shorter than required)", () => {
    const slots = sched.freeSlots(EVENTS, { from: "2026-12-07T00:00:00", to: "2026-12-07T23:59:00", durationMin: 160, now: NOW });
    // only 11:00-14:00 (180m) qualifies; 15:30-18:00 is 150m, 09-10 is 60m
    assert.strictEqual(slots.length, 1);
    assert.strictEqual(slots[0].start.getHours(), 11);
  });
  await t("findSlot: returns the first open slot", () => {
    const s = sched.findSlot(EVENTS, { from: "2026-12-07T00:00:00", to: "2026-12-07T23:59:00", durationMin: 30, now: NOW });
    assert.ok(s && s.start.getHours() === 9);
  });
  await t("freeSlots: skips time already past today", () => {
    const slots = sched.freeSlots(EVENTS, { from: "2026-12-07T00:00:00", to: "2026-12-07T23:59:00", durationMin: 30, now: () => new Date("2026-12-07T12:30:00") });
    assert.ok(slots.every((s) => s.start.getTime() >= new Date("2026-12-07T12:30:00").getTime()));
  });
  await t("dayPlan: merges meetings + follow-ups due that day, time-ordered", () => {
    const plan = sched.dayPlan(EVENTS, { date: "2026-12-07", followUps: [{ due: "2026-12-07", what: "call Acme", who: "Acme" }, { due: "2026-12-09", what: "later" }], now: NOW });
    assert.strictEqual(plan.length, 3); // 2 meetings + 1 due follow-up
    assert.strictEqual(plan[0].kind, "meeting");
    assert.ok(plan.some((p) => p.kind === "follow-up" && /Acme/.test(p.title)));
  });
  await t("busy: filters events overlapping a window", () => {
    const b = sched.busy(EVENTS, { from: "2026-12-07T13:00:00", to: "2026-12-07T23:00:00" });
    assert.strictEqual(b.length, 1);
    assert.strictEqual(b[0].title, "Design review");
  });

  // ---- #7 doc structured-extraction ----
  const FAKE = {
    async structured({ schemaName }) {
      if (schemaName === "extract_invoice") return { vendor: "Acme Ltd", invoiceNumber: "INV-88", total: "1200", currency: "USD", dueDate: "2026-12-20" };
      if (schemaName === "doc_compare") return { summary: "Fee and term changed", changes: [{ what: "annual fee", from: "$1000", to: "$1200", significance: "high" }] };
      return { title: "NDA", parties: ["Acme", "Globex"], dates: ["2026-12-01"], amounts: [] };
    },
  };
  await t("extract: returns the requested generic fields", async () => {
    const r = await docx.extract("…document text…", { llm: FAKE });
    assert.ok(r.title === "NDA" && Array.isArray(r.parties) && r.parties.includes("Acme"));
  });
  await t("extractInvoice: uses the invoice preset", async () => {
    const r = await docx.extractInvoice("Invoice from Acme…", { llm: FAKE });
    assert.ok(r.vendor === "Acme Ltd" && r.total === "1200" && r.dueDate === "2026-12-20");
  });
  await t("extract: empty text throws", async () => {
    await assert.rejects(() => docx.extract("   ", { llm: FAKE }));
  });
  await t("compare: reports material changes by meaning", async () => {
    const r = await docx.compare("v1 text", "v2 text", { llm: FAKE });
    assert.ok(r.changes.length === 1 && r.changes[0].significance === "high" && /fee/i.test(r.summary));
  });
  await t("compare: missing a version throws", async () => {
    await assert.rejects(() => docx.compare("only one", "", { llm: FAKE }));
  });

  console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
