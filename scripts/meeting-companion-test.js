#!/usr/bin/env node
// Hermetic tests for Friday's meeting intelligence + follow-up record book.
// No mic, no real model, no real data file — llm is a fake, records go to a temp.
require("dotenv").config({ quiet: true });
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");

// isolate the record store BEFORE requiring records.js consumers
const TMP = path.join(os.tmpdir(), `friday-records-test-${process.pid}.json`);
process.env.FRIDAY_RECORDS_FILE = TMP;
try { fs.unlinkSync(TMP); } catch {}

let pass = 0, fail = 0;
const t = async (name, fn) => { try { await fn(); pass++; console.log(`PASS  ${name}`); } catch (e) { fail++; console.log(`FAIL  ${name}\n      ${e.message}`); } };

const MC = require("../src/work/meetingCompanion");
const R = require("../src/work/records");

// A fake llm that returns a fixed, realistic analysis (what a model would).
const FAKE = {
  async structured() {
    return {
      title: "Q1 launch sync",
      summary: "Agreed to ship the beta Friday and told marketing to prep the announcement.",
      discussed: [{ topic: "beta scope", notes: "cut feature X" }, { topic: "timeline", notes: "ship Friday" }],
      decisions: ["Ship the beta on 2026-12-05", "Cut feature X from v1"],
      actionItems: [
        { what: "Finish the release notes", owner: "Sam", due: "2026-12-04" },
        { what: "Set up the staging deploy", owner: "Priya" },
      ],
      notifications: [
        { who: "Marketing", what: "beta ships Friday, prep the announcement", when: "2026-12-04", channel: "email" },
        { who: "Support", what: "new beta features to expect" },
      ],
      followUps: [{ what: "Confirm the pricing page copy", due: "2026-12-06" }],
    };
  },
};

(async () => {
  await t("analyze: faithful structured brief with all sections", async () => {
    const a = await MC.analyze("…transcript…", { llm: FAKE });
    assert.strictEqual(a.title, "Q1 launch sync");
    assert.strictEqual(a.actionItems.length, 2);
    assert.strictEqual(a.notifications.length, 2);
    assert.ok(a.notifications[0].who === "Marketing" && /announcement/.test(a.notifications[0].what));
    assert.strictEqual(a.decisions.length, 2);
  });

  await t("analyze: empty transcript throws", async () => {
    await assert.rejects(() => MC.analyze("   ", { llm: FAKE }));
  });

  await t("normalize: missing arrays default to [] and date fields reduce to ISO|null", () => {
    const n = MC.normalize({ summary: "x", actionItems: [{ what: "do", due: "before launch (2026-12-05)" }, { what: "d2", due: "soon" }] });
    assert.ok(Array.isArray(n.actionItems) && Array.isArray(n.notifications) && Array.isArray(n.discussed));
    assert.strictEqual(n.actionItems[0].due, "2026-12-05"); // ISO extracted from prose
    assert.strictEqual(n.actionItems[1].due, null); // no ISO -> null, never prose
  });

  await t("renderNotes: includes the who-to-inform section", async () => {
    const a = await MC.analyze("x", { llm: FAKE });
    const txt = MC.renderNotes(a);
    assert.ok(/Who to inform/.test(txt), "has notify section");
    assert.ok(/Marketing/.test(txt) && /(YOU OWE|OWED TO YOU)/.test(txt) && /Decisions/.test(txt));
  });

  await t("toFollowUps: flattens actions + notifications + follow-ups", async () => {
    const a = await MC.analyze("x", { llm: FAKE });
    const fus = MC.toFollowUps(a);
    assert.strictEqual(fus.length, 2 + 2 + 1);
    assert.ok(fus.some((f) => f.kind === "notify" && /Inform Marketing/.test(f.what)));
    assert.ok(fus.some((f) => f.kind === "action" && f.who === "Sam"));
  });

  await t("toCalendarEvents: only dated items become events; never prose", async () => {
    const a = await MC.analyze("x", { llm: FAKE });
    const ev = MC.toCalendarEvents(a);
    assert.strictEqual(ev.length, 3); // 2 dated actions/notifications + the dated follow-up
    assert.ok(ev.every((e) => /^\d{4}-\d{2}-\d{2}/.test(e.start)));
  });

  await t("REGRESSION: a bogus but regex-matching date (2026-13-45) is rejected, never reaches the calendar", () => {
    const a = MC.normalize({ actionItems: [{ what: "bad", due: "2026-13-45" }, { what: "ok", due: "2026-12-05" }] });
    assert.strictEqual(a.actionItems[0].due, null, "invalid date -> null");
    assert.strictEqual(a.actionItems[1].due, "2026-12-05");
    const ev = MC.toCalendarEvents(a);
    assert.ok(ev.length === 1 && ev[0].start === "2026-12-05", "only the real date becomes an event");
  });

  await t("records.saveMeeting: opens a follow-up per flattened item", async () => {
    const a = await MC.analyze("x", { llm: FAKE });
    const { record, opened } = R.saveMeeting(a, { source: "test" });
    assert.ok(record.id.startsWith("mtg_"));
    assert.strictEqual(opened.length, 5);
    assert.ok(opened.every((f) => f.status === "open" && f.sourceId === record.id));
  });

  await t("records.listFollowUps: bucketed overdue/soon/undated, undated sinks", () => {
    const now = () => new Date("2026-12-05T09:00:00Z");
    const items = R.listFollowUps({ status: "open", now });
    assert.ok(items.length >= 5);
    const firstUndated = items.findIndex((f) => !f.due);
    const lastDated = items.map((f) => !!f.due).lastIndexOf(true);
    assert.ok(firstUndated === -1 || firstUndated > lastDated, "undated sink to the bottom");
    assert.ok(items.some((f) => f.when === "overdue"), "2026-12-04 is overdue vs 12-05");
    assert.ok(items.some((f) => f.when === "soon"), "2026-12-06 within the week");
    assert.ok(items.some((f) => f.when === "undated"));
  });

  await t("records.addMailFollowUp: tracks a mail follow-up (and requires a 'what')", () => {
    const r = R.addMailFollowUp({ subject: "Re: invoice", who: "Acme", what: "send the signed PO", due: "2026-12-10" });
    assert.ok(r.followUp && r.followUp.source === "mail" && r.followUp.who === "Acme");
    assert.ok(R.listFollowUps({ source: "mail" }).some((f) => /signed PO/.test(f.what)));
    assert.ok(R.addMailFollowUp({ who: "x" }).error);
  });

  await t("records.markDone: closes a follow-up by id suffix", () => {
    const open = R.listFollowUps({ status: "open" });
    const target = open[0];
    const r = R.markDone(target.id.slice(-6));
    assert.ok(r.ok && r.followUp.status === "done");
    assert.ok(!R.listFollowUps({ status: "open" }).some((f) => f.id === target.id));
  });

  await t("records.stats: counts meetings, mails, open, overdue", () => {
    const s = R.stats({ now: () => new Date("2026-12-05T09:00:00Z") });
    assert.ok(s.meetings >= 1 && s.mails >= 1 && s.open >= 1 && typeof s.overdue === "number");
  });

  try { fs.unlinkSync(TMP); } catch {}
  console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
