#!/usr/bin/env node
// Hermetic tests for people timeline. Temp records store seeded with history.
require("dotenv").config({ quiet: true });
const assert = require("assert");
const fs = require("fs"), os = require("os"), path = require("path");
const TMP = path.join(os.tmpdir(), `friday-ptl-${process.pid}.json`);
process.env.FRIDAY_RECORDS_FILE = TMP;
try { fs.unlinkSync(TMP); } catch {}

let pass = 0, fail = 0;
const t = (name, fn) => { try { fn(); pass++; console.log(`PASS  ${name}`); } catch (e) { fail++; console.log(`FAIL  ${name}\n      ${e.message}`); } };

const records = require("../src/work/records");
const ptl = require("../src/work/peopleTimeline");

// Seed: a meeting giving Jordan an action, and a mail follow-up with Jordan.
records.saveMeeting({ title: "Acme kickoff", summary: "planning", actionItems: [{ what: "Jordan to send the PO", owner: "Jordan" }], notifications: [], followUps: [] }, { source: "test" });
records.addMailFollowUp({ subject: "Re: PO", who: "Jordan", what: "chase the signed PO", due: "2026-12-12" });
records.addMailFollowUp({ who: "Someone Else", what: "unrelated" });

t("timeline: gathers a person's follow-ups across sources, newest-first", () => {
  const tl = ptl.timeline("Jordan");
  assert.ok(tl.events.length >= 2, `got ${tl.events.length}`);
  assert.ok(tl.events.some((e) => /send the PO/.test(e.what)) && tl.events.some((e) => /signed PO/.test(e.what)));
  assert.ok(tl.open >= 2 && tl.lastTouch && tl.firstSeen);
});

t("timeline: partial / case-insensitive name match", () => {
  assert.ok(ptl.timeline("jordan").events.length >= 2);
});

t("timeline: excludes other people's items", () => {
  const tl = ptl.timeline("Jordan");
  assert.ok(!tl.events.some((e) => /unrelated/.test(e.what)));
});

t("timeline: unknown person -> empty history", () => {
  const tl = ptl.timeline("Nobody At All");
  assert.ok(tl.events.length === 0 && /No history/.test(ptl.render(tl)));
});

t("timeline: needs a name", () => {
  assert.ok(ptl.timeline("  ").error);
});

t("render: shows count, open, and dated events", () => {
  const txt = ptl.render(ptl.timeline("Jordan"));
  assert.ok(/Jordan —/.test(txt) && /open/.test(txt) && /signed PO/.test(txt));
});

try { fs.unlinkSync(TMP); } catch {}
console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
