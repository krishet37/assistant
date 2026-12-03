#!/usr/bin/env node
// Hermetic tests for Tier-4: meeting next-layer (per-attendee, draft
// notifications, pre-brief) and operateApp reliability (verify, retry, dry-run).
require("dotenv").config({ quiet: true });
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");

const TMP = path.join(os.tmpdir(), `friday-tier4-${process.pid}.json`);
process.env.FRIDAY_RECORDS_FILE = TMP;
try { fs.unlinkSync(TMP); } catch {}

let pass = 0, fail = 0;
const t = async (name, fn) => { try { await fn(); pass++; console.log(`PASS  ${name}`); } catch (e) { fail++; console.log(`FAIL  ${name}\n      ${e.message}`); } };

const extras = require("../src/work/meetingExtras");
const rel = require("../src/desktop/operateReliability");
const records = require("../src/work/records");

const ANALYSIS = {
  title: "Launch sync",
  summary: "ship beta",
  actionItems: [{ what: "Run deploy", owner: "Sam", due: "2026-12-05" }, { what: "Write notes", owner: "Sam" }, { what: "Review", owner: "Priya" }],
  notifications: [{ who: "Marketing", what: "beta ships", when: "2026-12-04", channel: "email" }],
  followUps: [],
};

(async () => {
  // ---- #20 meeting next-layer ----
  await t("perAttendee: groups owned actions + what each is told", () => {
    const list = extras.perAttendee(ANALYSIS);
    const sam = list.find((p) => p.name === "Sam");
    assert.ok(sam && sam.owns.length === 2);
    const mkt = list.find((p) => p.name === "Marketing");
    assert.ok(mkt && mkt.toldAbout.length === 1 && /ships/.test(mkt.toldAbout[0].what));
    assert.strictEqual(list[0].name, "Sam"); // most-loaded first
  });
  await t("renderPerAttendee: readable per-person breakdown", () => {
    const txt = extras.renderPerAttendee(extras.perAttendee(ANALYSIS));
    assert.ok(/Sam:/.test(txt) && /Run deploy/.test(txt) && /to be told/.test(txt));
  });
  await t("draftNotifications: one ready-to-send message per recipient", async () => {
    const FAKE = { async structured() { return { messages: [{ who: "Marketing", channel: "email", text: "Heads up — the beta ships; please prep the announcement." }] }; } };
    const r = await extras.draftNotifications(ANALYSIS, { llm: FAKE });
    assert.ok(r.messages.length === 1 && r.messages[0].who === "Marketing" && /beta/.test(r.messages[0].text));
  });
  await t("draftNotifications: no notifications -> empty, no model call", async () => {
    let called = false;
    const r = await extras.draftNotifications({ notifications: [] }, { llm: { async structured() { called = true; return {}; } } });
    assert.ok(r.messages.length === 0 && !called);
  });
  await t("preBrief: what's open with the people you're about to meet", () => {
    records.addMailFollowUp({ who: "Jordan", what: "send the PO", due: "2026-12-10" });
    const brief = extras.preBrief(["Jordan", "Nobody"]);
    assert.ok(brief.length === 1 && brief[0].open >= 1 && /PO/.test(brief[0].items[0].what));
  });

  // ---- #16 operateApp reliability ----
  const fakePerceive = (els) => async () => ({ elements: els });
  await t("verifyPresent: confirms expected elements are there", async () => {
    const p = fakePerceive([{ name: "Save" }, { name: "Address", value: "221B Baker St" }]);
    const v = await rel.verifyPresent("Notepad", ["Save", "221B"], { perceive: p });
    assert.ok(v.ok && v.missing.length === 0);
  });
  await t("verifyPresent: reports what's missing", async () => {
    const v = await rel.verifyPresent("Notepad", ["Save", "Print"], { perceive: fakePerceive([{ name: "Save" }]) });
    assert.ok(!v.ok && v.missing.includes("Print") && v.found.includes("Save"));
  });
  await t("verifyPresent: perceive error is surfaced, not thrown", async () => {
    const v = await rel.verifyPresent("Ghost", ["x"], { perceive: async () => ({ error: "no such window" }) });
    assert.ok(!v.ok && /no such window/.test(v.error));
  });
  await t("withVerify: runs op then verifies end-state", async () => {
    const r = await rel.withVerify(async () => ({ ok: true, note: "typed" }), { window: "Notepad", expects: ["Save"], perceive: fakePerceive([{ name: "Save" }]) });
    assert.ok(r.ok && r.verified === true);
  });
  await t("withRetry: retries a flaky op until it succeeds", async () => {
    let n = 0;
    const r = await rel.withRetry(async () => (++n >= 3 ? { ok: true } : { ok: false }), { max: 3 });
    assert.ok(r.ok && r.attempts === 3);
  });
  await t("withRetry: gives up after max, marks exhausted", async () => {
    const r = await rel.withRetry(async () => ({ ok: false }), { max: 2 });
    assert.ok(!r.ok && r.exhausted && r.attempts === 3);
  });
  await t("planPreview: dry-run describes the action without doing it", () => {
    const p = rel.planPreview("arrange my windows side by side");
    assert.ok(p.kind === "arrange" && /arrange/.test(p.wouldDo) && /Nothing done yet/.test(p.note));
    const op = rel.planPreview("open notepad and type hello");
    assert.ok(op.kind === "operate" && /Notepad/.test(op.wouldDo));
  });

  try { fs.unlinkSync(TMP); } catch {}
  console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
