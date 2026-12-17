// DEPTH battery for dates — 30 adversarial scenarios. Deadlines people type must
// become a real ISO date or honestly null, in English/Hindi/Hinglish, day-first by
// default, with day-month rolling to next year once clearly past. today is pinned to
// 2026-12-17 (a Thursday) so every relative phrase has one correct answer. No model.
const assert = require("assert");
const D = require("../src/work/dates");
const TODAY = "2026-12-17"; // Thursday
const due = (t, opts) => D.parseDue(t, { today: TODAY, ...opts });
const find = (t, opts) => D.findDue(t, { today: TODAY, ...opts });
const tl = (t, opts) => D.parseTimeline(t, { today: TODAY, ...opts });

let pass = 0, fail = 0;
const T = (name, fn) => { try { fn(); pass++; } catch (e) { fail++; console.log("FAIL ", name, "\n      ", String((e && e.message) || e).split("\n")[0]); } };

// ── relative words (en / hi / hinglish) ──────────────────────────────────────
T("today / eod", () => { assert.strictEqual(due("today"), "2026-12-17"); assert.strictEqual(due("EOD"), "2026-12-17"); });
T("tomorrow / kal", () => { assert.strictEqual(due("tomorrow"), "2026-12-18"); assert.strictEqual(due("kal"), "2026-12-18"); });
T("day after tomorrow / parso", () => { assert.strictEqual(due("day after tomorrow"), "2026-12-19"); assert.strictEqual(due("parso"), "2026-12-19"); });
T("in 3 days", () => assert.strictEqual(due("in 3 days"), "2026-12-20"));
T("3 din mein (hinglish)", () => assert.strictEqual(due("3 din mein"), "2026-12-20"));
T("2 weeks", () => assert.strictEqual(due("2 weeks"), "2026-12-31"));
T("end of month", () => assert.strictEqual(due("end of month"), "2026-12-31"));
T("end of quarter / eoq", () => { assert.strictEqual(due("eoq"), "2026-12-31"); assert.strictEqual(due("end of quarter"), "2026-12-31"); });
T("eow = this Friday (Thu today)", () => assert.strictEqual(due("eow"), "2026-12-18"));
T("next week = next Monday", () => assert.strictEqual(due("next week"), "2026-12-21"));

// ── weekdays: a bare weekday is the NEXT one ─────────────────────────────────
T("Friday → the coming Friday", () => assert.strictEqual(due("Friday"), "2026-12-18"));
T("next Friday (same, 'next' stripped)", () => assert.strictEqual(due("next Friday"), "2026-12-18"));
T("today's weekday rolls a full week", () => assert.strictEqual(due("Thursday"), "2026-12-24"));
T("shukravar (hinglish Friday)", () => assert.strictEqual(due("shukravar"), "2026-12-18"));
T("शुक्रवार (devanagari Friday)", () => assert.strictEqual(due("शुक्रवार"), "2026-12-18"));
T("Friday ko / tak suffix", () => assert.strictEqual(due("Friday ko"), "2026-12-18"));

// ── explicit dates + day-first ───────────────────────────────────────────────
T("ISO date passes through", () => assert.strictEqual(due("2026-12-05"), "2026-12-05"));
T("'12 Dec' and 'Dec 12' agree", () => { assert.strictEqual(due("12 Dec"), "2026-12-12"); assert.strictEqual(due("Dec 12"), "2026-12-12"); });
T("12/01 is day-first = 12 January → rolls to next year", () => assert.strictEqual(due("12/01"), "2027-01-12"));
T("01/12 is 1 December (day-first)", () => assert.strictEqual(due("01/12"), "2026-12-01"));
T("mdy order flips it: 12/01 = 1 December", () => assert.strictEqual(due("12/01", { order: "mdy" }), "2026-12-01"));
T("explicit year is honoured", () => assert.strictEqual(due("02/01/2027"), "2027-01-02"));
T("a day-month already well past rolls to next year", () => assert.strictEqual(due("5 Jan"), "2027-01-05"));

// ── invalid input → null, never a wrong date ─────────────────────────────────
T("31 Feb is impossible → null", () => assert.strictEqual(due("31 Feb"), null));
T("32/13 is impossible → null", () => assert.strictEqual(due("32/13"), null));
T("null / empty → null", () => { assert.strictEqual(due(null), null); assert.strictEqual(due("   "), null); });
T("plain prose with no date → null", () => assert.strictEqual(due("sometime soon maybe"), null));

// ── findDue: pull a deadline out of a sentence ───────────────────────────────
T("'...by Friday?'", () => assert.strictEqual(find("can you send it by Friday?"), "2026-12-18"));
T("'kal tak bhej dena' (hinglish tak)", () => assert.strictEqual(find("kal tak bhej dena"), "2026-12-18"));
T("'before 12 Dec'", () => assert.strictEqual(find("please share before 12 Dec"), "2026-12-12"));
T("'deadline: 15/12'", () => assert.strictEqual(find("deadline: 15/12"), "2026-12-15"));
T("sentence with no deadline → null", () => assert.strictEqual(find("let us catch up sometime"), null));

// ── parseTimeline: MoM / tracker cells ───────────────────────────────────────
T("08-Dec-26 → a date", () => assert.deepStrictEqual(tl("08-Dec-26"), { label: "08-Dec-26", kind: "date", due: "2026-12-08" }));
T("'By 31 March 2027' strips the lead word", () => { const r = tl("By 31 March 2027"); assert.strictEqual(r.kind, "date"); assert.strictEqual(r.due, "2027-03-31"); });
T("'14-15 December 2026' is a range", () => { const r = tl("14-15 December 2026"); assert.strictEqual(r.kind, "range"); assert.strictEqual(r.due, "2026-12-14"); assert.strictEqual(r.end, "2026-12-15"); });
T("'Immediate' → immediate=today, 'On-Going' → ongoing", () => { assert.strictEqual(tl("Immediate").kind, "immediate"); assert.strictEqual(tl("Immediate").due, TODAY); assert.strictEqual(tl("On-Going").kind, "ongoing"); });
T("'Done' → done, no date", () => { const r = tl("Done"); assert.strictEqual(r.kind, "done"); assert.strictEqual(r.due, null); });
T("an Excel serial becomes a real date", () => { const r = tl(46000); assert.strictEqual(r.kind, "date"); assert.ok(/^20\d\d-\d\d-\d\d$/.test(r.due)); });
T("unparseable cell is kept as text, empty is none", () => { assert.strictEqual(tl("TBD discuss later").kind, "text"); assert.strictEqual(tl("").kind, "none"); });

// ── day-of-month + worded durations (gaps found + closed this pass) ──────────
// "by the 15th" everyday phrasing returned null before; now it resolves to the next
// time that day comes round. today = Thu 2026-12-17.
T("'the 20th' → this month (still ahead)", () => assert.strictEqual(due("the 20th"), "2026-12-20"));
T("'the 17th' → today", () => assert.strictEqual(due("the 17th"), "2026-12-17"));
T("'15th' already gone this month → next month", () => assert.strictEqual(due("15th"), "2027-01-15"));
T("'the 1st' (passed) → 1st of next month", () => assert.strictEqual(due("the 1st"), "2027-01-01"));
T("'the 31st' → end of this month", () => assert.strictEqual(due("the 31st"), "2026-12-31"));
T("a bare ambiguous '15' (no 'the'/ordinal) stays null", () => assert.strictEqual(due("15"), null));
T("'in a week' → +7 days", () => assert.strictEqual(due("in a week"), "2026-12-24"));
T("'in a day' → tomorrow", () => assert.strictEqual(due("in a day"), "2026-12-18"));
T("'ek hafte' (Hinglish one week) → +7 days", () => assert.strictEqual(due("ek hafte"), "2026-12-24"));
T("findDue pulls 'by the 20th' out of a sentence", () => assert.strictEqual(find("please submit by the 20th"), "2026-12-20"));
T("findDue pulls 'the 1st' after 'deadline is'", () => assert.strictEqual(find("deadline is the 1st"), "2027-01-01"));

console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
