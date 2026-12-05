#!/usr/bin/env node
// Hermetic tests for the semantic file organizer. Fake llm; injected move.
require("dotenv").config({ quiet: true });
const assert = require("assert");
let pass = 0, fail = 0;
const t = async (name, fn) => { try { await fn(); pass++; console.log(`PASS  ${name}`); } catch (e) { fail++; console.log(`FAIL  ${name}\n      ${e.message}`); } };

const so = require("../src/work/semanticOrganizer");

const FILES = [{ name: "acme-invoice.pdf" }, { name: "acme-contract.docx" }, { name: "trip-itinerary.pdf" }, { name: "random.txt" }];
const FAKE = { async structured() { return { groups: [
  { folder: "Acme", reason: "client", files: ["acme-invoice.pdf", "acme-contract.docx", "ghost-file.pdf"] }, // ghost should be dropped
  { folder: "Trip/2026", files: ["trip-itinerary.pdf"] }, // slash should be sanitized
] }; } };

(async () => {
  await t("plan: groups by topic, drops hallucinated names, sanitizes folder", async () => {
    const p = await so.plan(FILES, { llm: FAKE });
    const acme = p.groups.find((g) => g.folder === "Acme");
    assert.ok(acme && acme.files.length === 2 && !acme.files.includes("ghost-file.pdf"), "ghost dropped");
    assert.ok(p.groups.some((g) => g.folder === "Trip2026"), "slash sanitized");
  });

  await t("plan: leftover files land in unassigned", async () => {
    const p = await so.plan(FILES, { llm: FAKE });
    assert.ok(p.unassigned.includes("random.txt"));
  });

  await t("plan: empty input -> empty plan, no model call", async () => {
    let called = false;
    const p = await so.plan([], { llm: { async structured() { called = true; return {}; } } });
    assert.ok(p.groups.length === 0 && !called);
  });

  await t("apply: GATED — declined moves nothing", async () => {
    let moved = 0;
    const p = await so.plan(FILES, { llm: FAKE });
    const r = await so.apply(p, "C:/dir", { approve: async () => false, move: async () => moved++ });
    assert.ok(r.declined && moved === 0);
  });

  await t("apply: on approval, moves each file into its topic folder", async () => {
    const p = await so.plan(FILES, { llm: FAKE });
    const moves = [];
    const r = await so.apply(p, "C:/dir", { approve: async () => true, move: async (from, to) => moves.push([from, to]) });
    assert.ok(r.ok && r.moved === 3);
    assert.ok(moves.some(([, to]) => /Acme[\\/]acme-invoice\.pdf$/.test(to)));
  });

  await t("apply: a failing move is reported, not fatal", async () => {
    const p = await so.plan(FILES, { llm: FAKE });
    const r = await so.apply(p, "C:/dir", { approve: async () => true, move: async () => { throw new Error("locked"); } });
    assert.ok(!r.ok && r.failed.length > 0 && /locked/.test(r.failed[0].error));
  });

  console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
