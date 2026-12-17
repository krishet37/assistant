// DEPTH battery for meetingAttendees — 22 adversarial scenarios: pick the live
// calendar event (early/late window, all-day exclusion, closest-to-now), parse
// invitees (Exchange "Last, First", emails, rooms, me-exclusion, dedupe), and the
// safety-critical join: auto-name a voice ONLY when there's exactly one candidate.
const assert = require("assert");
const MA = require("../src/work/meetingAttendees");

const notMe = { isMe: (x) => /\bmadhav\b/i.test(String(x)) };
const NOW = new Date("2026-12-14T11:00:00");
const ev = (start, end, extra = {}) => ({ start, end, subject: "Sync", ...extra });

let pass = 0, fail = 0;
const T = (name, fn) => { try { fn(); pass++; } catch (e) { fail++; console.log("FAIL ", name, "\n      ", String((e && e.message) || e).split("\n")[0]); } };

// ── currentEvent ───────────────────────────────────────────────────────────
T("meeting happening now is returned", () => assert.ok(MA.currentEvent([ev("2026-12-14T10:55:00", "2026-12-14T11:30:00")], NOW)));
T("all-day block is not a meeting", () => assert.strictEqual(MA.currentEvent([ev("2026-12-14T00:00:00", "2026-12-15T00:00:00")], NOW), null));
T("within early window (starts in <15m)", () => assert.ok(MA.currentEvent([ev("2026-12-14T11:10:00", "2026-12-14T11:40:00")], NOW)));
T("within late window (ended <10m ago)", () => assert.ok(MA.currentEvent([ev("2026-12-14T10:30:00", "2026-12-14T10:55:00")], NOW)));
T("ended 30m ago → not live", () => assert.strictEqual(MA.currentEvent([ev("2026-12-14T10:00:00", "2026-12-14T10:30:00")], NOW), null));
T("starts in 30m → not live", () => assert.strictEqual(MA.currentEvent([ev("2026-12-14T11:30:00", "2026-12-14T12:00:00")], NOW), null));
T("two live → the one closest to now", () => { const e = MA.currentEvent([ev("2026-12-14T10:00:00", "2026-12-14T11:30:00", { subject: "long" }), ev("2026-12-14T10:55:00", "2026-12-14T11:30:00", { subject: "now" })], NOW); assert.strictEqual(e.subject, "now"); });
T("empty calendar → null", () => assert.strictEqual(MA.currentEvent([], NOW), null));

// ── invitees ───────────────────────────────────────────────────────────────
T("combines required/optional/organizer", () => { const p = MA.invitees({ required: "Priya Shah", optional: "Rahul", organizer: "Deepa" }, notMe); assert.deepStrictEqual(p.sort(), ["Deepa", "Priya Shah", "Rahul"]); });
T("strips email in parentheses", () => assert.deepStrictEqual(MA.invitees({ required: "Rahul (rahul@x.com)" }, notMe), ["Rahul"]));
T("Exchange 'Last, First' → 'First Last'", () => assert.deepStrictEqual(MA.invitees({ required: "Shah, Priya" }, notMe), ["Priya Shah"]));
T("excludes me", () => assert.ok(!MA.invitees({ required: "Madhav Kumar; Priya" }, notMe).some((n) => /madhav/i.test(n))));
T("dedupes repeats", () => assert.deepStrictEqual(MA.invitees({ required: "Priya; Priya", optional: "priya" }, notMe), ["Priya"]));
T("excludes a conference room", () => assert.deepStrictEqual(MA.invitees({ required: "Conference Room A; Priya" }, notMe), ["Priya"]));
T("no event → []", () => assert.deepStrictEqual(MA.invitees(null, notMe), []));

// ── nameSpeakers (never guess between two) ──────────────────────────────────
T("1 unnamed voice + 1 unheard invitee → auto-join", () => { const r = MA.nameSpeakers({ speakers: [{ label: "Speaker A", turns: 5 }, { label: "Priya", turns: 3 }], people: ["Priya", "Rahul"] }); assert.deepStrictEqual(r.auto, [{ from: "Speaker A", to: "Rahul", why: "the only other person invited who wasn't heard by name" }]); });
T("2 unnamed voices → NO auto (ambiguous)", () => { const r = MA.nameSpeakers({ speakers: [{ label: "Speaker A", turns: 2 }, { label: "Speaker B", turns: 2 }], people: ["Rahul", "Deepa"] }); assert.deepStrictEqual(r.auto, []); });
T("1 unnamed + 2 unheard → NO auto (ambiguous)", () => { const r = MA.nameSpeakers({ speakers: [{ label: "Speaker A", turns: 2 }], people: ["Rahul", "Deepa"] }); assert.deepStrictEqual(r.auto, []); });
T("named voice matches invitee by first name → not unheard", () => { const r = MA.nameSpeakers({ speakers: [{ label: "Priya Shah", turns: 3 }], people: ["Priya Sharma"] }); assert.deepStrictEqual(r.unheard, []); });
T("all voices named → no unnamed", () => { const r = MA.nameSpeakers({ speakers: [{ label: "Priya", turns: 3 }, { label: "Rahul", turns: 2 }], people: ["Priya", "Rahul"] }); assert.deepStrictEqual(r.unnamed, []); });
T("an unnamed voice with 0 turns is ignored", () => { const r = MA.nameSpeakers({ speakers: [{ label: "Speaker A", turns: 0 }, { label: "Priya", turns: 3 }], people: ["Priya", "Rahul"] }); assert.deepStrictEqual(r.unnamed, []); });

// ── promptContext ────────────────────────────────────────────────────────────
T("promptContext lists invitees + a do-not-guess caution", () => { const s = MA.promptContext({ subject: "Launch", required: "Priya; Rahul" }, notMe); assert.ok(/Priya/.test(s) && /Rahul/.test(s) && /do not decide/i.test(s)); });
T("promptContext with no event → ''", () => assert.strictEqual(MA.promptContext(null, notMe), ""));

console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
