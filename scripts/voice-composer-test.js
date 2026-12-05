#!/usr/bin/env node
// Hermetic tests for the write-in-your-voice composer. Temp style file; fake llm.
require("dotenv").config({ quiet: true });
const assert = require("assert");
const fs = require("fs"), os = require("os"), path = require("path");
const TMP = path.join(os.tmpdir(), `friday-style-${process.pid}.json`);
process.env.FRIDAY_STYLE_FILE = TMP;
try { fs.unlinkSync(TMP); } catch {}

let pass = 0, fail = 0;
const t = async (name, fn) => { try { await fn(); pass++; console.log(`PASS  ${name}`); } catch (e) { fail++; console.log(`FAIL  ${name}\n      ${e.message}`); } };

const vc = require("../src/work/voiceComposer");

const CASUAL = ["Hey! so I've been thinking, let's grab coffee soon 😄 it'll be fun. cheers, A", "hey quick one — can't make it today, I'll ping you tomorrow 👍"];
const FORMAL = ["Dear Mr. Patel,\nThank you for your email. I would be glad to assist with the proposal and will revert by Friday.\nRegards,\nA"];

(async () => {
  await t("analyzeStyle: detects casual + emoji + greeting/signoff", () => {
    const s = vc.analyzeStyle(CASUAL);
    assert.ok(s.formality === "casual" && s.emoji === true);
    assert.ok(/^hey/i.test(s.greeting) && /cheers/i.test(s.signoff));
    assert.ok(s.samples.length === 2);
  });

  await t("analyzeStyle: formal text -> neutral, no emoji, Dear/Regards", () => {
    const s = vc.analyzeStyle(FORMAL);
    assert.ok(s.formality === "neutral" && s.emoji === false && /^dear/i.test(s.greeting) && /regards/i.test(s.signoff));
  });

  await t("analyzeStyle: no samples -> note", () => {
    assert.ok(vc.analyzeStyle([]).note);
  });

  await t("learn: persists the style; getStyle reads it back", () => {
    vc.learn(CASUAL);
    const s = vc.getStyle();
    assert.ok(s && s.formality === "casual" && s.emoji === true);
  });

  await t("styleGuide: turns a profile into model guidance", () => {
    const g = vc.styleGuide(vc.getStyle());
    assert.ok(/emoji/.test(g) && /casual/.test(g) && /Samples of their voice/.test(g));
  });

  await t("draft: drafts in the learned voice (guide reaches the model)", async () => {
    let sawGuide = false;
    const FAKE = { async structured({ system }) { sawGuide = /casual/.test(system) && /Samples of their voice/.test(system); return { subject: "re: coffee", body: "hey! coffee friday sounds good 😄" }; } };
    const r = await vc.draft("say yes to coffee on Friday", { llm: FAKE });
    assert.ok(r.isDraft && /coffee/.test(r.body) && sawGuide);
  });

  await t("draft: empty brief throws", async () => {
    await assert.rejects(() => vc.draft("  ", { llm: { async structured() { return {}; } } }));
  });

  try { fs.unlinkSync(TMP); } catch {}
  console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
