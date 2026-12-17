// DEPTH battery for contacts (CRM-lite) — 16 adversarial scenarios. Indexes, per
// person, what you owe them and what they owe you, built purely from the record
// book (no new storage). Hermetic: a temp records file (FRIDAY_RECORDS_FILE) seeded
// via records.addFollowUp, FRIDAY_ME_NAME so "me" is excluded, and an injected
// `now`. No model, no real data.
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fri-ct-"));
process.env.FRIDAY_RECORDS_FILE = path.join(dir, "followups.json");
process.env.FRIDAY_ME_NAME = "Madhav";
const records = require("../src/work/records");
const C = require("../src/work/contacts");

const NOW = () => new Date("2026-12-17T00:00:00");
// Seed a small book: Jordan (I owe 1 overdue + they owe 1), Priya (I owe 1), me (excluded).
records.addFollowUp({ who: "Jordan", what: "send the signed contract", direction: "mine", due: "2020-01-01" });
records.addFollowUp({ who: "Jordan", what: "review the pitch deck", direction: "theirs" });
records.addFollowUp({ who: "Priya", what: "share the meeting notes", direction: "mine" });
records.addFollowUp({ who: "Madhav", what: "my own private task", direction: "mine" });

let pass = 0, fail = 0;
const T = (name, fn) => { try { fn(); pass++; } catch (e) { fail++; console.log("FAIL ", name, "\n      ", String((e && e.message) || e).split("\n")[0]); } };

// ── people ───────────────────────────────────────────────────────────────────
T("people excludes me (never my own contact)", () => { const ppl = C.people({ now: NOW }); assert.ok(!ppl.some((p) => /madhav/i.test(p.name))); });
T("people lists the real contacts", () => { const names = C.people({ now: NOW }).map((p) => p.name); assert.ok(names.includes("Jordan") && names.includes("Priya")); });
T("open counts are per person", () => { const j = C.people({ now: NOW }).find((p) => p.name === "Jordan"); assert.strictEqual(j.open, 2); });
T("direction splits into iOwe vs theyOwe", () => { const j = C.people({ now: NOW }).find((p) => p.name === "Jordan"); assert.ok(j.iOwe === 1 && j.theyOwe === 1); });
T("an overdue item is counted overdue", () => { const j = C.people({ now: NOW }).find((p) => p.name === "Jordan"); assert.ok(j.overdue >= 1); });
T("people is sorted by most-open first", () => { const ppl = C.people({ now: NOW }); assert.strictEqual(ppl[0].name, "Jordan"); });
T("sources are surfaced as an array", () => { const j = C.people({ now: NOW }).find((p) => p.name === "Jordan"); assert.ok(Array.isArray(j.sources)); });

// ── person ───────────────────────────────────────────────────────────────────
T("person matches case-insensitively", () => { const p = C.person("jordan", { now: NOW }); assert.strictEqual(p.open, 2); });
T("person matches a partial name", () => { const p = C.person("jor", { now: NOW }); assert.ok(p.open === 2); });
T("an unknown person reports nothing open", () => { const p = C.person("Nobody", { now: NOW }); assert.ok(p.open === 0 && /nothing open/.test(p.note)); });
T("an empty query is an error", () => assert.ok(/who\?/.test(C.person("  ", { now: NOW }).error)));
T("person items are sorted (dated before undated)", () => { const p = C.person("jordan", { now: NOW }); assert.ok(p.items[0].due); });

// ── render ───────────────────────────────────────────────────────────────────
T("render shows the owe/owed summary line", () => { const out = C.render(C.person("jordan", { now: NOW })); assert.ok(/you owe 1, they owe you 1/.test(out)); });
T("render marks an overdue count", () => { const out = C.render(C.person("jordan", { now: NOW })); assert.ok(/overdue/.test(out)); });
T("render says 'nothing open' for a clean contact", () => assert.ok(/nothing open/.test(C.render({ name: "Sam", open: 0 }))));
T("render passes an error through", () => assert.strictEqual(C.render({ error: "who?" }), "who?"));

console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
