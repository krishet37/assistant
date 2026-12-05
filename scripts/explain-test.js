#!/usr/bin/env node
// Hermetic tests for explain-anything + fact-check. Fake llm / research.
require("dotenv").config({ quiet: true });
const assert = require("assert");

let pass = 0, fail = 0;
const t = async (name, fn) => { try { await fn(); pass++; console.log(`PASS  ${name}`); } catch (e) { fail++; console.log(`FAIL  ${name}\n      ${e.message}`); } };

const ex = require("../src/work/explain");

(async () => {
  await t("explain: returns a plain-language explanation (+ fix for an error)", async () => {
    const FAKE = { async structured({ prompt }) {
      assert.ok(/EXPLAIN THIS/.test(prompt));
      return { whatItIs: "a Windows error", explanation: "The app couldn't write the file because the disk is full.", suggestedFix: "Free up space or choose another drive.", confidence: "high" };
    } };
    const r = await ex.explain("0x80070070: There is not enough space on the disk.", { llm: FAKE });
    assert.ok(/disk is full/.test(r.explanation) && /Free up space/.test(r.suggestedFix) && r.confidence === "high");
  });

  await t("explain: passes context through", async () => {
    let sawCtx = false;
    const FAKE = { async structured({ prompt }) { sawCtx = /CONTEXT/.test(prompt) && /Excel/.test(prompt); return { explanation: "ok" }; } };
    await ex.explain("#REF!", { llm: FAKE, context: "a cell in Excel" });
    assert.ok(sawCtx);
  });

  await t("explain: empty input throws", async () => {
    await assert.rejects(() => ex.explain("   ", { llm: { async structured() { return {}; } } }));
  });

  await t("factCheck: verifies a claim via injected research, surfaces sources", async () => {
    const research = async (q) => { assert.ok(/Fact-check/.test(q)); return { answer: "FALSE — the Great Wall isn't visible from space with the naked eye.", sources: ["nasa.gov"], confidence: "high" }; };
    const r = await ex.factCheck("The Great Wall of China is visible from space.", { research });
    assert.ok(/FALSE/.test(r.answer) && r.sources.includes("nasa.gov") && r.confidence === "high");
  });

  await t("factCheck: without a research fn, returns a clear error (no crash)", async () => {
    const r = await ex.factCheck("something");
    assert.ok(r.error && /research/.test(r.error));
  });

  await t("factCheck: empty claim throws", async () => {
    await assert.rejects(() => ex.factCheck("  ", { research: async () => ({}) }));
  });

  console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
