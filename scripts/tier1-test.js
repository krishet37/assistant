#!/usr/bin/env node
// Hermetic tests for Tier-1 features: proactive follow-up digest, contacts /
// CRM-lite, universal recall, and email triage. No real model, no real data
// file, no file index — everything is injected.
require("dotenv").config({ quiet: true });
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");

const TMP = path.join(os.tmpdir(), `friday-tier1-${process.pid}.json`);
process.env.FRIDAY_RECORDS_FILE = TMP;
try { fs.unlinkSync(TMP); } catch {}

let pass = 0, fail = 0;
const t = async (name, fn) => { try { await fn(); pass++; console.log(`PASS  ${name}`); } catch (e) { fail++; console.log(`FAIL  ${name}\n      ${e.message}`); } };

const records = require("../src/work/records");
const digest = require("../src/work/followupDigest");
const contacts = require("../src/work/contacts");
const recall = require("../src/work/universalRecall");
const mail = require("../src/work/mailCompanion");

const NOW = () => new Date("2026-12-05T09:00:00Z");

// Seed: a meeting (action for Sam due today, notify Marketing soon, undated for Priya)
// and an overdue mail follow-up with Acme.
records.saveMeeting(
  {
    title: "Beta launch sync",
    summary: "Shipping the beta; marketing to be told.",
    actionItems: [{ what: "Run the deploy", owner: "Sam", due: "2026-12-05" }, { what: "Review notes", owner: "Priya" }],
    notifications: [{ who: "Marketing", what: "beta ships, prep announcement", when: "2026-12-08", channel: "email" }],
    followUps: [],
  },
  { source: "test" }
);
records.addMailFollowUp({ subject: "Re: invoice", who: "Acme", what: "send the signed PO", due: "2026-12-01" });

(async () => {
  // ---- #2 follow-up digest ----
  await t("digest: buckets open items by urgency", () => {
    const d = digest.digest({ now: NOW });
    assert.ok(d.overdue.some((f) => f.who === "Acme"), "Acme PO overdue");
    assert.ok(d.today.some((f) => f.who === "Sam"), "Sam deploy today");
    assert.ok(d.soon.length >= 1, "Marketing notify soon");
    assert.ok(d.undated.some((f) => f.who === "Priya"));
    assert.strictEqual(d.total, d.overdue.length + d.today.length + d.soon.length + d.later.length + d.undated.length);
  });
  await t("digest.render + nudges surface the overdue first", () => {
    assert.ok(/OVERDUE/.test(digest.render(digest.digest({ now: NOW }))));
    const n = digest.nudges({ now: NOW });
    assert.ok(n.length && /overdue/i.test(n[0]));
  });

  await t("REGRESSION: digest buckets by LOCAL date, not UTC (off-by-a-day near midnight)", () => {
    const now = () => new Date(2026, 11, 20, 1, 30, 0); // local 01:30 — UTC is the previous day in +TZ zones (e.g. IST)
    records.addMailFollowUp({ who: "TZ", what: "due local-today", due: "2026-12-20" });
    const d = digest.digest({ now });
    assert.ok(d.today.some((f) => f.who === "TZ"), "a follow-up due the local date should be 'today', not UTC-shifted to 'soon'");
  });

  // ---- #3 contacts / CRM-lite ----
  await t("contacts.people: aggregates who you owe, most-open first", () => {
    const ppl = contacts.people({ now: NOW });
    const names = ppl.map((p) => p.name);
    assert.ok(names.includes("Sam") && names.includes("Marketing") && names.includes("Acme"));
    const acme = ppl.find((p) => p.name === "Acme");
    assert.ok(acme.open === 1 && acme.overdue === 1 && acme.sources.includes("mail"));
  });
  await t("contacts.person: detail for one person (partial match)", () => {
    const p = contacts.person("acme", { now: NOW });
    assert.ok(p.open === 1 && /signed PO/.test(p.items[0].what));
    assert.ok(/Acme/.test(contacts.render(p)));
  });

  // ---- #4 universal recall ----
  await t("recall.search: unifies records + follow-ups + injected files", () => {
    const r = recall.search("PO", { now: NOW, searchFiles: () => [] });
    assert.ok(r.results.some((x) => x.kind === "follow-up" && /signed PO/.test(x.title)));
  });
  await t("recall.search: finds a meeting by title and an injected file", () => {
    const r = recall.search("beta", { now: NOW, searchFiles: (q) => [{ name: "beta-plan.docx", path: "C:/docs/beta-plan.docx" }] });
    assert.ok(r.results.some((x) => x.kind === "meeting"));
    assert.ok(r.results.some((x) => x.kind === "file" && /beta-plan/.test(x.title)));
  });
  await t("recall.search: kinds filter restricts sources", () => {
    const r = recall.search("beta", { now: NOW, kinds: ["file"], searchFiles: () => [{ name: "beta.txt", path: "x" }] });
    assert.ok(r.results.every((x) => x.kind === "file"));
  });

  // ---- #1 email triage ----
  const FAKE = {
    async structured({ schemaName }) {
      if (schemaName === "email_triage") return { subject: "PO for order 88", from: "jordan@acme.com", gist: "Acme asks for the signed PO.", asks: [{ what: "send the signed PO" }], deadline: "2026-12-09", priority: "high", needsReply: true, suggestedActions: ["reply with the PO"] };
      return { subject: "Re: PO for order 88", body: "Hi Jordan, attaching the signed PO now. Best, —" };
    },
  };
  await t("mail.triage: structured read with asks, deadline, priority", async () => {
    const tri = await mail.triage("From: jordan@acme.com\nPlease send the signed PO by the 9th.", { llm: FAKE });
    assert.ok(tri.needsReply && tri.priority === "high" && tri.deadline === "2026-12-09" && tri.asks.length === 1);
  });
  await t("mail.triage: empty text throws; bad priority normalizes", async () => {
    await assert.rejects(() => mail.triage("  ", { llm: FAKE }));
    const n = mail.normalize({ gist: "x", priority: "URGENT", deadline: "whenever" });
    assert.ok(n.priority === "normal" && n.deadline === null);
  });
  await t("mail.draftReply: returns a draft (never sends)", async () => {
    const d = await mail.draftReply("thread…", { llm: FAKE, intent: "confirm and attach PO" });
    assert.ok(d.isDraft && /PO/.test(d.body));
  });
  await t("mail.toFollowUp: becomes a mail follow-up in the record book", async () => {
    const tri = await mail.triage("x", { llm: FAKE });
    const fu = mail.toFollowUp(tri);
    assert.ok(fu.channel === "email" && fu.who === "jordan@acme.com" && fu.due === "2026-12-09" && /Reply/.test(fu.what));
    const saved = records.addMailFollowUp(fu);
    assert.ok(saved.followUp && saved.followUp.source === "mail");
  });

  try { fs.unlinkSync(TMP); } catch {}
  console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
