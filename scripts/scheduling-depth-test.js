// DEPTH battery for scheduling — 20 adversarial scenarios. Free/busy over a
// calendar: normalize events, find open slots within working hours respecting a
// minimum duration, skip time already past today (clock injected), span multiple
// days, and build a day plan (meetings + follow-ups due that day). Deterministic.
const assert = require("assert");
const S = require("../src/work/scheduling");

let pass = 0, fail = 0;
const T = (name, fn) => { try { fn(); pass++; } catch (e) { fail++; console.log("FAIL ", name, "\n      ", String((e && e.message) || e).split("\n")[0]); } };
const D = (s) => new Date(s);
const day = "2026-06-15"; // a Monday
const meetings = [
  { start: `${day}T10:00:00`, end: `${day}T11:00:00`, title: "Standup" },
  { start: `${day}T14:00:00`, end: `${day}T15:00:00`, title: "Review" },
];
const win = { from: D(`${day}T00:00:00`), to: D(`${day}T23:59:00`), durationMin: 30 };

// ── normEvents ───────────────────────────────────────────────────────────────
T("normEvents defaults a missing end to +1h", () => { const e = S.normEvents([{ start: `${day}T09:00:00` }])[0]; assert.strictEqual(e.end - e.start, 3600e3); });
T("normEvents defaults an all-day end to +24h", () => { const e = S.normEvents([{ start: `${day}T00:00:00`, allDay: true }])[0]; assert.strictEqual(e.end - e.start, 24 * 3600e3); });
T("normEvents drops events with no valid start", () => assert.strictEqual(S.normEvents([{ title: "x" }, { start: "nonsense" }]).length, 0));
T("normEvents sorts by start time", () => { const e = S.normEvents([{ start: `${day}T14:00:00` }, { start: `${day}T09:00:00` }]); assert.ok(e[0].start < e[1].start); });
T("normEvents falls back to summary for a title", () => assert.strictEqual(S.normEvents([{ start: `${day}T09:00:00`, summary: "Sync" }])[0].title, "Sync"));

// ── busy ─────────────────────────────────────────────────────────────────────
T("busy returns events overlapping the window", () => assert.strictEqual(S.busy(meetings, win).length, 2));
T("busy excludes events outside the window", () => assert.strictEqual(S.busy(meetings, { from: D(`${day}T16:00:00`), to: D(`${day}T18:00:00`) }).length, 0));

// ── freeSlots ────────────────────────────────────────────────────────────────
T("freeSlots finds the gaps between meetings within work hours", () => { const now = () => D(`${day}T08:00:00`); const slots = S.freeSlots(meetings, { ...win, now }); assert.strictEqual(slots.length, 3); });
T("the first gap is 09:00–10:00 (60m)", () => { const now = () => D(`${day}T08:00:00`); const s = S.freeSlots(meetings, { ...win, now })[0]; assert.strictEqual(s.minutes, 60); });
T("time already past today is skipped", () => { const now = () => D(`${day}T12:30:00`); const slots = S.freeSlots(meetings, { ...win, now }); assert.ok(slots[0].start >= D(`${day}T12:30:00`)); });
T("a longer minimum duration drops short gaps", () => { const now = () => D(`${day}T08:00:00`); const slots = S.freeSlots(meetings, { ...win, durationMin: 90, now }); assert.ok(slots.every((s) => s.minutes >= 90) && !slots.some((s) => s.minutes === 60)); });
T("working hours bound the slots", () => { const now = () => D(`${day}T08:00:00`); const slots = S.freeSlots(meetings, { ...win, dayStart: 9, dayEnd: 18, now }); assert.ok(slots.every((s) => s.start.getHours() >= 9 && s.end.getHours() <= 18)); });
T("a fully-free day yields one work-hours slot", () => { const now = () => D(`${day}T08:00:00`); const slots = S.freeSlots([], { ...win, now }); assert.strictEqual(slots.length, 1); assert.strictEqual(slots[0].minutes, 9 * 60); });
T("freeSlots spans multiple days", () => { const now = () => D(`${day}T08:00:00`); const slots = S.freeSlots([], { from: D(`${day}T00:00:00`), to: D("2026-06-17T23:59:00"), durationMin: 30, now }); assert.ok(slots.length === 3); });

// ── findSlot ─────────────────────────────────────────────────────────────────
T("findSlot returns the first open slot", () => { const now = () => D(`${day}T08:00:00`); const s = S.findSlot(meetings, { ...win, now }); assert.strictEqual(s.start.getHours(), 9); });
T("findSlot returns null when nothing fits", () => { const now = () => D(`${day}T08:00:00`); assert.strictEqual(S.findSlot(meetings, { ...win, durationMin: 600, now }), null); });

// ── dayPlan ──────────────────────────────────────────────────────────────────
T("dayPlan lists the day's meetings time-ordered", () => { const p = S.dayPlan(meetings, { date: D(`${day}T12:00:00`) }); const mt = p.filter((x) => x.kind === "meeting"); assert.strictEqual(mt.length, 2); assert.ok(mt[0].time < mt[1].time); });
T("dayPlan folds in follow-ups due that day", () => { const p = S.dayPlan(meetings, { date: D(`${day}T12:00:00`), followUps: [{ what: "call vendor", due: day, who: "Morgan" }] }); assert.ok(p.some((x) => x.kind === "follow-up" && /vendor/.test(x.title))); });
T("a follow-up due another day is not included", () => { const p = S.dayPlan(meetings, { date: D(`${day}T12:00:00`), followUps: [{ what: "x", due: "2026-06-20" }] }); assert.ok(!p.some((x) => x.kind === "follow-up")); });

// ── render ───────────────────────────────────────────────────────────────────
T("renderSlots says so when empty", () => assert.ok(/No open slots/.test(S.renderSlots([]))));

console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
