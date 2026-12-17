// DEPTH battery for peopleTimeline — 15 adversarial scenarios. Your whole history
// with a person assembled from the record book: every meeting/mail/follow-up that
// involves them, newest-first, with open count + first/last touch. The records layer
// is injected so it's pure/offline. Name matching is substring both ways. No model.
const assert = require("assert");
const PT = require("../src/work/peopleTimeline");

let pass = 0, fail = 0;
const T = (name, fn) => { try { fn(); pass++; } catch (e) { fail++; console.log("FAIL ", name, "\n      ", String((e && e.message) || e).split("\n")[0]); } };

const rec = {
  listFollowUps: () => [
    { who: "Priya Sharma", what: "send the deck", status: "open", due: "2026-06-20", createdAt: "2026-06-05T10:00:00Z", source: "meeting" },
    { who: "Priya", what: "review budget", status: "done", createdAt: "2026-06-01T10:00:00Z", source: "mail" },
    { who: "Rahul", what: "unrelated", status: "open", createdAt: "2026-06-10T10:00:00Z", source: "meeting" },
  ],
  listRecords: () => [
    { kind: "meeting", title: "Sync with Priya", summary: "pricing", date: "2026-06-08", createdAt: "2026-06-08T09:00:00Z" },
    { kind: "mail", title: "Re: invoice", summary: "", from: "priya@co.com", date: "2026-06-03", createdAt: "2026-06-03T09:00:00Z" },
    { kind: "meeting", title: "Team offsite", summary: "no mention", date: "2026-06-02", createdAt: "2026-06-02T09:00:00Z" },
  ],
};
const tl = PT.timeline("Priya", { rec });

// ── assembly + filtering ─────────────────────────────────────────────────────
T("needs a name", () => assert.ok(/who\?/.test(PT.timeline("", { rec }).error)));
T("includes follow-ups where the person is named", () => assert.ok(tl.events.some((e) => e.kind === "follow-up" && /send the deck/.test(e.what))));
T("matches a first name against a full name (Priya ≈ Priya Sharma)", () => assert.ok(tl.events.some((e) => /send the deck/.test(e.what))));
T("includes a meeting whose title names the person", () => assert.ok(tl.events.some((e) => e.kind === "meeting" && /Sync with Priya/.test(e.what))));
T("includes a mail matched by the from address", () => assert.ok(tl.events.some((e) => e.kind === "mail" && /invoice/.test(e.what))));
T("excludes an unrelated follow-up (different person)", () => assert.ok(!tl.events.some((e) => /unrelated/.test(e.what))));
T("excludes a meeting that doesn't mention the person", () => assert.ok(!tl.events.some((e) => /offsite/.test(e.what))));

// ── ordering + aggregates ────────────────────────────────────────────────────
T("events are newest-first", () => { for (let i = 1; i < tl.events.length; i++) assert.ok(tl.events[i - 1].at >= tl.events[i].at); });
T("open counts only open follow-ups", () => assert.strictEqual(tl.open, 1));
T("lastTouch is the newest event date", () => assert.strictEqual(tl.lastTouch, "2026-06-08"));
T("firstSeen is the oldest event date", () => assert.strictEqual(tl.firstSeen, "2026-06-01"));
T("the trimmed name is echoed", () => assert.strictEqual(PT.timeline("  Priya  ", { rec }).name, "Priya"));

// ── render ───────────────────────────────────────────────────────────────────
T("render summarizes counts and span", () => { const r = PT.render(tl); assert.ok(/Priya —/.test(r) && /1 open/.test(r) && /last 2026-06-08/.test(r)); });
T("render marks done items", () => assert.ok(/\(done\)/.test(PT.render(tl))));
T("render handles an unknown person", () => { const empty = PT.timeline("Nobody", { rec }); assert.ok(/No history with Nobody/.test(PT.render(empty))); });

console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
