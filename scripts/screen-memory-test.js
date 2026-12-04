#!/usr/bin/env node
// Hermetic tests for screen memory / rewind. Injected screen read + temp file.
require("dotenv").config({ quiet: true });
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");

const TMP = path.join(os.tmpdir(), `friday-screenmem-${process.pid}.jsonl`);
process.env.FRIDAY_SCREEN_MEMORY_FILE = TMP;
try { fs.unlinkSync(TMP); } catch {}

let pass = 0, fail = 0;
const t = async (name, fn) => { try { await fn(); pass++; console.log(`PASS  ${name}`); } catch (e) { fail++; console.log(`FAIL  ${name}\n      ${e.message}`); } };

const sm = require("../src/desktop/screenMemory");

const screen = (window, parts) => async () => ({ window, elements: parts.map((p) => ({ name: p })) });

(async () => {
  await t("capture: stores the screen's text with a window + timestamp", async () => {
    const r = await sm.capture({ read: screen("Chrome — Pricing", ["Plan", "Pro $20/mo", "Buy now"]), now: () => 1000 });
    assert.ok(r.ok && /Pro \$20/.test(r.entry.text) && r.entry.window === "Chrome — Pricing" && r.entry.at === 1000);
  });

  await t("capture: a blank screen is not stored", async () => {
    const r = await sm.capture({ read: async () => ({ elements: [] }), now: () => 2000 });
    assert.ok(!r.ok && /nothing readable/.test(r.note));
  });

  await t("capture: a failing read is caught", async () => {
    const r = await sm.capture({ read: async () => { throw new Error("no display"); } });
    assert.ok(!r.ok && /no display/.test(r.error));
  });

  await t("query: finds a past screen by what it said", async () => {
    await sm.capture({ read: screen("Settings", ["Error: disk full", "Retry"]), now: () => 3000 });
    const hits = sm.query("disk full");
    assert.ok(hits.length === 1 && /Error: disk full/.test(hits[0].text) && hits[0].at === 3000);
  });

  await t("query: 'since' filters to a time window", async () => {
    const recent = sm.query("", { since: 2500 });
    assert.ok(recent.every((r) => r.at >= 2500) && recent.some((r) => r.at === 3000));
  });

  await t("timeline: recent captures newest-first with previews", () => {
    const tl = sm.timeline({ limit: 5 });
    assert.ok(tl.length >= 2 && tl[0].at >= tl[1].at && tl[0].preview.length > 0);
  });

  await t("around: what else was on screen near a moment", async () => {
    await sm.capture({ read: screen("A", ["context line"]), now: () => 3010 });
    const near = sm.around(3000, { windowMs: 100 });
    assert.ok(near.length >= 2 && near.some((r) => /context line/.test(r.text)));
  });

  await t("prune: keeps only the most recent N", () => {
    const before = sm.load().length;
    const r = sm.prune({ keep: 2 });
    assert.ok(sm.load().length === 2 && r.removed === before - 2);
  });

  await t("REGRESSION: a corrupt line doesn't wipe readable history", () => {
    fs.writeFileSync(TMP, JSON.stringify({ at: 1, window: "A", text: "good one" }) + "\n{corrupt partial\n" + JSON.stringify({ at: 2, window: "B", text: "good two" }) + "\n");
    assert.strictEqual(sm.load().length, 2, "both good lines survive, corrupt one skipped");
  });

  try { fs.unlinkSync(TMP); } catch {}
  console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
