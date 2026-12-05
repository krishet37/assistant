#!/usr/bin/env node
// Hermetic tests for voice quick-capture. Fake llm/transcribe; temp records.
require("dotenv").config({ quiet: true });
const assert = require("assert");
const fs = require("fs"), os = require("os"), path = require("path");
const TMP = path.join(os.tmpdir(), `friday-qc-${process.pid}.json`);
process.env.FRIDAY_RECORDS_FILE = TMP;
try { fs.unlinkSync(TMP); } catch {}

let pass = 0, fail = 0;
const t = async (name, fn) => { try { await fn(); pass++; console.log(`PASS  ${name}`); } catch (e) { fail++; console.log(`FAIL  ${name}\n      ${e.message}`); } };

const qc = require("../src/work/quickCapture");
const records = require("../src/work/records");

const FAKE = { async structured() { return { summary: "dump", items: [
  { kind: "task", text: "email the deck", due: "2026-12-09" },
  { kind: "follow-up", text: "chase Acme PO", who: "Acme", due: "whenever" },
  { kind: "note", text: "prefers Tuesdays" },
  { kind: "weird", text: "bad kind -> note" },
] }; } };

(async () => {
  await t("structure: splits into typed items; normalizes bad kind + due", async () => {
    const r = await qc.structure("...", { llm: FAKE });
    assert.strictEqual(r.items.length, 4);
    const task = r.items.find((i) => /email the deck/.test(i.text));
    assert.ok(task.kind === "task" && task.due === "2026-12-09");
    const fu = r.items.find((i) => /chase Acme/.test(i.text));
    assert.ok(fu.due === null, "non-ISO 'whenever' -> null");
    assert.ok(r.items.find((i) => i.kind === "note" && /bad kind/.test(i.text)), "unknown kind -> note");
  });

  await t("structure: empty input throws", async () => {
    await assert.rejects(() => qc.structure("  ", { llm: FAKE }));
  });

  await t("file: files only task/follow-up into records, keeps notes", async () => {
    const r = await qc.structure("...", { llm: FAKE });
    const res = qc.file(r, { addFollowUp: (o) => records.addMailFollowUp(o) });
    assert.ok(res.filed === 2 && res.kept === 2);
    assert.ok(records.listFollowUps({ status: "open" }).some((f) => /email the deck/.test(f.what)));
  });

  await t("file: without addFollowUp -> clean error", () => {
    assert.ok(qc.file({ items: [] }).error);
  });

  await t("fromVoice: transcribes then structures", async () => {
    const r = await qc.fromVoice({ transcribe: async () => ({ text: "remember to call Sam" }), llm: FAKE });
    assert.ok(r.ok && r.transcript === "remember to call Sam" && r.items.length === 4);
  });

  await t("fromVoice: nothing heard -> clean note", async () => {
    const r = await qc.fromVoice({ transcribe: async () => ({ text: "" }), llm: FAKE });
    assert.ok(!r.ok && /didn't catch/.test(r.note));
  });

  try { fs.unlinkSync(TMP); } catch {}
  console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
