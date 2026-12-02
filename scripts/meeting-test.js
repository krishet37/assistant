#!/usr/bin/env node
// Hermetic tests for Friday's ears + meeting companion. The mic runner and the
// llm are injected, so nothing here needs a microphone or a model. Proves:
// listen() parses recognizer output, transcribe() accumulates turns and stops on
// failure, and minutes() produces faithful, calendar-ready minutes.
require("dotenv").config({ quiet: true });
const assert = require("assert");
const { listen, transcribe } = require("../src/desktop/listen");
const M = require("../src/work/meeting");

let pass = 0, fail = 0;
const t = async (name, fn) => { try { await fn(); pass++; console.log(`PASS  ${name}`); } catch (e) { fail++; console.log(`FAIL  ${name}\n      ${e.message}`); } };

(async () => {
  await t("listen: returns trimmed recognized text (injected runner)", () => {
    const r = listen({ run: () => "  hello Friday  " });
    assert.deepStrictEqual(r, { ok: true, text: "hello Friday" });
  });
  await t("listen: a runner failure is reported, not thrown", () => {
    const r = listen({ run: () => { throw new Error("no mic"); } });
    assert.strictEqual(r.ok, false);
    assert.strictEqual(r.text, "");
  });
  await t("transcribe: accumulates turns until maxTurns, stops on failure", async () => {
    let i = 0;
    const turns = ["first part", "second part", "third part"];
    const full = await transcribe({ maxTurns: 3, listenFn: async () => ({ ok: true, text: turns[i++] }) });
    assert.strictEqual(full, "first part second part third part");
    // stops cleanly when the mic fails mid-way
    let j = 0;
    const partial = await transcribe({ maxTurns: 5, listenFn: async () => (j++ === 1 ? { ok: false, reason: "mic lost" } : { ok: true, text: "x" }) });
    assert.strictEqual(partial, "x");
  });
  await t("transcribe: respects the wall-clock budget", async () => {
    let clock = 0;
    const full = await transcribe({ maxSeconds: 5, listenFn: async () => ({ ok: true, text: "tick" }), now: () => (clock += 3000) });
    // now() advances 3s each call; after ~2 turns it exceeds 5s
    assert.ok(full.split(" ").length <= 2, full);
  });

  await t("minutes: faithful structured minutes from a transcript (fake llm)", async () => {
    const transcript = "Okay team, we decided to ship on Friday. Priya will send the report by 2025-12-05. We discussed the budget and the timeline.";
    const fake = { structured: async ({ prompt, system }) => {
      assert.ok(/TRANSCRIPT:/.test(prompt) && /ship on Friday/.test(prompt));
      assert.ok(/faithful|not instructions|DATA/i.test(system));
      return { title: "Team sync", summary: "Decided to ship Friday.", decisions: ["Ship on Friday"], actionItems: [{ what: "Send the report", owner: "Priya", due: "2025-12-05" }], topics: ["budget", "timeline"] };
    } };
    const min = await M.minutes(transcript, { llm: fake });
    assert.strictEqual(min.decisions[0], "Ship on Friday");
    assert.strictEqual(min.actionItems[0].owner, "Priya");
    // dated action items become calendar events with a reminder
    const events = M.actionItemsToEvents(min);
    assert.strictEqual(events.length, 1);
    assert.ok(/Send the report/.test(events[0].title) && events[0].remindMinutes === 1440);
    // renders readable minutes
    const text = M.renderMinutes(min);
    assert.ok(/Decisions:/.test(text) && /Action items:/.test(text) && /Priya/.test(text));
  });
  await t("minutes: requires a transcript", async () => {
    await assert.rejects(() => M.minutes("", { llm: { structured: async () => ({}) } }), /transcript/);
  });
  await t("minutes: an undated action item is not forced onto the calendar", () => {
    const events = M.actionItemsToEvents({ actionItems: [{ what: "follow up" }, { what: "pay fee", due: "2025-12-01" }] });
    assert.strictEqual(events.length, 1);
    assert.ok(events[0].allDay === true);
  });

  console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
