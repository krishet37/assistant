// DEPTH battery for calendar — 27 adversarial scenarios. Friday writes REAL RFC 5545
// .ics files (import into Google/Outlook/Apple) and reads them back — fully
// deterministic, no model. It must escape TEXT values, fold long lines, format
// all-day vs timed correctly in UTC, add a VALARM reminder, reject bad input, and
// round-trip an event through write+parse without losing a field. Pure text.
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const CAL = require("../src/work/calendar");

let pass = 0, fail = 0;
const T = (name, fn) => { try { fn(); pass++; } catch (e) { fail++; console.log("FAIL ", name, "\n      ", String((e && e.message) || e).split("\n")[0]); } };

// ── escape / unescape ────────────────────────────────────────────────────────
T("escapeText escapes backslash, semicolon, comma, newline", () => assert.strictEqual(CAL.escapeText("a;b,c\\d\ne"), "a\\;b\\,c\\\\d\\ne"));
T("unescapeText is the inverse", () => { const s = "a;b,c\\d\ne"; assert.strictEqual(CAL.unescapeText(CAL.escapeText(s)), s); });
T("escapeText on null → empty string", () => assert.strictEqual(CAL.escapeText(null), ""));

// ── fold ─────────────────────────────────────────────────────────────────────
T("a short line is not folded", () => assert.strictEqual(CAL.fold("SUMMARY:hi"), "SUMMARY:hi"));
T("a long line is folded to <=75 octets with a leading-space continuation", () => { const folded = CAL.fold("X".repeat(200)); const parts = folded.split("\r\n"); assert.ok(parts.length > 1 && parts[0].length <= 75 && parts.slice(1).every((p) => p.startsWith(" "))); });

// ── fmt ──────────────────────────────────────────────────────────────────────
T("all-day format is YYYYMMDD", () => assert.strictEqual(CAL.fmt(new Date(Date.UTC(2026, 11, 20, 9, 0, 0)), { allDay: true }), "20261220"));
T("timed format is a UTC date-time with Z", () => assert.strictEqual(CAL.fmt(new Date(Date.UTC(2026, 11, 20, 9, 5, 30))), "20261220T090530Z"));
T("fmt accepts an ISO string", () => assert.strictEqual(CAL.fmt("2026-12-20T09:00:00Z"), "20261220T090000Z"));
T("fmt throws on an invalid date", () => assert.throws(() => CAL.fmt("not-a-date"), /invalid date/));

// ── parseDate ────────────────────────────────────────────────────────────────
T("parseDate reads a DATE value (UTC midnight)", () => { const d = CAL.parseDate("20261220"); assert.strictEqual(d.getUTCFullYear(), 2026); assert.strictEqual(d.getUTCMonth(), 11); assert.strictEqual(d.getUTCDate(), 20); });
T("parseDate reads a UTC date-time", () => assert.strictEqual(CAL.parseDate("20261220T090000Z").getTime(), Date.UTC(2026, 11, 20, 9, 0, 0)));
T("parseDate reads a floating (no-Z) date-time as local", () => { const d = CAL.parseDate("20261220T090000"); assert.strictEqual(d.getHours(), 9); });
T("parseDate on junk → null", () => assert.strictEqual(CAL.parseDate("whenever"), null));

// ── vevent ───────────────────────────────────────────────────────────────────
T("an event needs a title", () => assert.throws(() => CAL.vevent({ start: new Date() }), /needs a title/));
T("an event needs a start", () => assert.throws(() => CAL.vevent({ title: "x" }), /needs a start/));
T("an all-day event uses DTSTART;VALUE=DATE", () => { const v = CAL.vevent({ title: "Holiday", start: new Date(Date.UTC(2026, 11, 25)), allDay: true }).join("\n"); assert.ok(/DTSTART;VALUE=DATE:20261225/.test(v)); });
T("a timed event uses a plain DTSTART with Z", () => { const v = CAL.vevent({ title: "Call", start: new Date(Date.UTC(2026, 11, 20, 9, 0, 0)) }).join("\n"); assert.ok(/DTSTART:20261220T090000Z/.test(v)); });
T("remindMinutes adds a VALARM with a -PT trigger", () => { const v = CAL.vevent({ title: "Exam", start: new Date(Date.UTC(2026, 11, 20, 9, 0, 0)), remindMinutes: 30 }).join("\n"); assert.ok(/BEGIN:VALARM/.test(v) && /TRIGGER:-PT30M/.test(v)); });
T("no reminder → no VALARM", () => assert.ok(!CAL.vevent({ title: "x", start: new Date() }).join("\n").includes("VALARM")));

// ── toIcs ────────────────────────────────────────────────────────────────────
T("toIcs wraps a valid VCALENDAR with VERSION and PRODID", () => { const ics = CAL.toIcs({ title: "x", start: new Date() }); assert.ok(/^BEGIN:VCALENDAR/.test(ics) && /VERSION:2\.0/.test(ics) && /PRODID:/.test(ics) && /END:VCALENDAR/.test(ics)); });
T("toIcs accepts an array of events", () => { const ics = CAL.toIcs([{ title: "a", start: new Date() }, { title: "b", start: new Date() }]); assert.strictEqual((ics.match(/BEGIN:VEVENT/g) || []).length, 2); });
T("a calendar name becomes X-WR-CALNAME", () => assert.ok(/X-WR-CALNAME:My Cal/.test(CAL.toIcs({ title: "x", start: new Date() }, { name: "My Cal" }))));
T("output uses CRLF line endings", () => assert.ok(CAL.toIcs({ title: "x", start: new Date() }).includes("\r\n")));

// ── parseIcs + round-trip ────────────────────────────────────────────────────
T("parseIcs round-trips title/location/description/times/reminder", () => { const ev = { title: "Exam, final", start: new Date(Date.UTC(2026, 11, 20, 9, 0, 0)), end: new Date(Date.UTC(2026, 11, 20, 11, 0, 0)), location: "Room 5; B-block", description: "Bring ID\nand a pen", remindMinutes: 30, uid: "u1" }; const back = CAL.parseIcs(CAL.toIcs(ev))[0]; assert.strictEqual(back.title, "Exam, final"); assert.strictEqual(back.location, "Room 5; B-block"); assert.strictEqual(back.description, "Bring ID\nand a pen"); assert.strictEqual(back.start.getTime(), ev.start.getTime()); assert.strictEqual(back.remindMinutes, 30); assert.strictEqual(back.uid, "u1"); });
T("an all-day event round-trips with allDay set", () => { const back = CAL.parseIcs(CAL.toIcs({ title: "Holiday", start: new Date(Date.UTC(2026, 11, 25)), allDay: true }))[0]; assert.strictEqual(back.allDay, true); });
T("parseIcs unfolds a folded long line", () => { const ev = { title: "L".repeat(120), start: new Date(Date.UTC(2026, 11, 20, 9, 0, 0)) }; assert.strictEqual(CAL.parseIcs(CAL.toIcs(ev))[0].title, "L".repeat(120)); });
T("parseIcs returns [] for text with no VEVENT", () => assert.deepStrictEqual(CAL.parseIcs("BEGIN:VCALENDAR\r\nEND:VCALENDAR\r\n"), []));
T("writeIcs writes a .ics file (adds the extension)", () => { const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "friday-ics-")); const p = CAL.writeIcs(path.join(tmp, "exam"), { title: "x", start: new Date() }); assert.ok(/\.ics$/.test(p) && fs.existsSync(p)); fs.rmSync(tmp, { recursive: true, force: true }); });

console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
