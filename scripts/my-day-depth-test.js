// DEPTH battery for myDay — 24 adversarial scenarios. The morning brief composes
// one honest board from optional, injected sources. It must: show only today's
// remaining meetings in local time (cancelled/over dropped, all-day labelled),
// split follow-ups into You-owe vs Chase, never surface FYI, rank Mails to answer,
// say so when mail is expected-but-missing (not "all clear"), and only raise a
// Focus section when 2+ sources compete. compose/render/todaysEvents are pure.
const assert = require("assert");
const MD = require("../src/work/myDay");
const AM = () => new Date("2026-12-17T09:00:00"); // local morning
const sec = (b, title) => b.sections.find((s) => s.title === title);

let pass = 0, fail = 0;
const T = (name, fn) => { try { fn(); pass++; } catch (e) { fail++; console.log("FAIL ", name, "\n      ", String((e && e.message) || e).split("\n")[0]); } };

// ── todaysEvents (pure) ──────────────────────────────────────────────────────
const D = (s) => new Date(s);
T("a meeting still to come today is kept", () => { const e = MD.todaysEvents([{ subject: "Review", start: "2026-12-17T14:00:00", end: "2026-12-17T15:00:00" }], AM()); assert.strictEqual(e.length, 1); });
T("a meeting already over is dropped", () => assert.strictEqual(MD.todaysEvents([{ subject: "Standup", start: "2026-12-17T08:00:00", end: "2026-12-17T08:30:00" }], AM()).length, 0));
T("a 'Cancelled:' meeting is dropped", () => assert.strictEqual(MD.todaysEvents([{ subject: "Cancelled: Sync", start: "2026-12-17T14:00:00", end: "2026-12-17T15:00:00" }], AM()).length, 0));
T("the cancelled:true flag drops it too", () => assert.strictEqual(MD.todaysEvents([{ subject: "Sync", cancelled: true, start: "2026-12-17T14:00:00" }], AM()).length, 0));
T("a meeting on another day is dropped", () => assert.strictEqual(MD.todaysEvents([{ subject: "Tomorrow", start: "2026-12-18T10:00:00" }], AM()).length, 0));
T("a meeting happening now is flagged", () => { const e = MD.todaysEvents([{ subject: "Live", start: "2026-12-17T08:30:00", end: "2026-12-17T10:00:00" }], AM()); assert.ok(e[0].now === true); });
T("an all-day event is labelled and sorts first", () => { const e = MD.todaysEvents([{ subject: "Timed", start: "2026-12-17T14:00:00", end: "2026-12-17T15:00:00" }, { subject: "Holiday", allDay: true, start: "2026-12-17T00:00:00", end: "2026-12-18T00:00:00" }], AM()); assert.ok(e[0].allDay && e[0].title === "Holiday"); });
T("an event with an unparseable start is skipped, not crashed", () => assert.strictEqual(MD.todaysEvents([{ subject: "Bad", start: "not-a-date" }], AM()).length, 0));

// ── compose(): greeting ──────────────────────────────────────────────────────
T("morning greeting before noon", () => assert.strictEqual(MD.compose({ now: AM }).greeting, "Good morning"));
T("afternoon greeting", () => assert.strictEqual(MD.compose({ now: () => new Date("2026-12-17T14:00:00") }).greeting, "Good afternoon"));
T("evening greeting", () => assert.strictEqual(MD.compose({ now: () => new Date("2026-12-17T20:00:00") }).greeting, "Good evening"));

// ── compose(): sections ──────────────────────────────────────────────────────
const fups = { overdue: [{ what: "pay vendor", direction: "mine", when: "overdue" }], today: [{ what: "call Priya", direction: "mine", who: "Priya", when: "today" }], soon: [], later: [], undated: [], counts: {} };
T("You-owe lists your overdue/today items", () => { const b = MD.compose({ now: AM, followups: fups }); const s = sec(b, "You owe"); assert.ok(s && s.items.some((x) => /pay vendor/.test(x)) && s.items.some((x) => /call Priya → Priya/.test(x))); });
T("Chase lists people who owe you", () => { const b = MD.compose({ now: AM, followups: { overdue: [{ what: "the report", direction: "theirs", who: "Rahul", when: "overdue" }], today: [], soon: [], later: [], undated: [], counts: {} } }); const s = sec(b, "Chase"); assert.ok(s && /Chase Rahul: the report/.test(s.items[0])); });
T("FYI items between others NEVER appear on the board", () => { const b = MD.compose({ now: AM, followups: { overdue: [{ what: "a owes b", direction: "others", when: "overdue" }], today: [], soon: [], later: [], undated: [], counts: { overdue: 1 } } }); assert.ok(!sec(b, "You owe") && !sec(b, "Chase")); assert.ok(!JSON.stringify(b.sections).includes("a owes b")); });
T("a long chase list from mail is folded with '+N more'", () => { const waitingOn = Array.from({ length: 8 }, (_, i) => ({ who: `P${i}`, subject: `s${i}`, waitingDays: 5, overdue: false })); const b = MD.compose({ now: AM, followups: { overdue: [], today: [], soon: [], later: [], undated: [], counts: {} }, mail: { needsReply: [], waitingOn } }); const s = sec(b, "Chase"); assert.ok(s.items.some((x) => /\+\d+ more/.test(x))); });
T("Mails to answer ranks real asks", () => { const b = MD.compose({ now: AM, mail: { needsReply: [{ from: "boss@co", subject: "the report", deadline: null }], waitingOn: [] } }); const s = sec(b, "Mails to answer"); assert.ok(s && /boss@co — the report/.test(s.items[0])); });
T("mail expected but not synced says so (not 'all clear')", () => { const b = MD.compose({ now: AM, mail: null, mailExpected: true }); const s = sec(b, "Mail"); assert.ok(s && /not synced/.test(s.items[0])); });
T("no mail and none expected → no Mail section", () => assert.ok(!sec(MD.compose({ now: AM }), "Mail")));
T("a Focus section appears only when 2+ sources compete", () => { const b = MD.compose({ now: AM, calendar: [{ subject: "Review", start: "2026-12-17T14:00:00", end: "2026-12-17T15:00:00" }], followups: fups }); assert.ok(sec(b, "Focus")); });
T("one lone source → no Focus section", () => assert.ok(!sec(MD.compose({ now: AM, followups: fups }), "Focus")));
T("yesterday's screens are filtered to yesterday only", () => { const recap = [{ at: "2026-12-16T12:00:00", preview: "worked on deck" }, { at: "2026-12-10T12:00:00", preview: "old stuff" }]; const b = MD.compose({ now: AM, recap }); const s = sec(b, "Yesterday"); assert.ok(s && s.items.includes("worked on deck") && !s.items.includes("old stuff")); });

// ── render() ─────────────────────────────────────────────────────────────────
T("render leads with greeting and date", () => assert.ok(/Good morning — 2026-12-17/.test(MD.render(MD.compose({ now: AM })))));
T("an empty board renders an honest all-clear", () => assert.ok(/All clear/.test(MD.render(MD.compose({ now: AM })))));
T("Focus items are numbered, others bulleted", () => { const r = MD.render(MD.compose({ now: AM, calendar: [{ subject: "Review", start: "2026-12-17T14:00:00", end: "2026-12-17T15:00:00" }], followups: fups })); assert.ok(/  1\. /.test(r) && /  • /.test(r)); });

console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
