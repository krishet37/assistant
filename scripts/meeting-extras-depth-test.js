// DEPTH battery for meetingExtras — 24 adversarial scenarios. Covers the existing
// perAttendee/renderPerAttendee/draftNotifications AND the new pre-meeting prep (#1)
// and per-person nudges (#3). prep() must, from injected ledger+mail+prior-meeting
// data, tell you per attendee what you owe them, what they owe you, and the mail in
// both directions, plus surface last meeting's decisions — matching people by first
// name and never inventing an attendee. Deterministic; llm injected for drafts.
const assert = require("assert");
process.env.FRIDAY_ME_NAME = "Alex";
const ME = require("../src/work/meetingExtras");

let pass = 0, fail = 0;
const T = (name, fn) => { (async () => { try { await fn(); pass++; } catch (e) { fail++; console.log("FAIL ", name, "\n      ", String((e && e.message) || e).split("\n")[0]); } })(); };
const seq = [];
const A = (name, fn) => seq.push([name, fn]);

// ── perAttendee / renderPerAttendee ──────────────────────────────────────────
const analysis = { title: "Launch Sync", actionItems: [{ what: "finalize pricing", owner: "Morgan", due: "2026-12-20" }, { what: "write copy", owner: "Morgan" }, { what: "design banner", owner: "Dana" }], notifications: [{ who: "Casey", what: "launch date", when: "2026-12-19" }] };
A("perAttendee groups actions by owner", () => { const l = ME.perAttendee(analysis); const morgan = l.find((p) => p.name === "Morgan"); assert.strictEqual(morgan.owns.length, 2); });
A("perAttendee captures notifications under toldAbout", () => { const casey = ME.perAttendee(analysis).find((p) => p.name === "Casey"); assert.strictEqual(casey.toldAbout.length, 1); });
A("perAttendee sorts the busiest person first", () => assert.strictEqual(ME.perAttendee(analysis)[0].name, "Morgan"));
A("renderPerAttendee shows owners, tasks and due dates", () => { const r = ME.renderPerAttendee(ME.perAttendee(analysis)); assert.ok(/Morgan:/.test(r) && /finalize pricing \(by 2026-12-20\)/.test(r)); });
A("renderPerAttendee handles an empty assignment list", () => assert.ok(/No one was assigned/.test(ME.renderPerAttendee([]))));

// ── nudgeLines (#3) ──────────────────────────────────────────────────────────
A("nudgeLines writes one seed per person who owns something", () => { const n = ME.nudgeLines(analysis); assert.strictEqual(n.length, 2); assert.ok(n.every((x) => x.who && x.text)); });
A("a nudge names the person and their tasks", () => { const morgan = ME.nudgeLines(analysis).find((x) => x.who === "Morgan"); assert.ok(/Hi Morgan/.test(morgan.text) && /finalize pricing \(by 2026-12-20\)/.test(morgan.text)); });
A("nudgeLines uses the given title", () => { const n = ME.nudgeLines(analysis, { title: "Q4 Review" }); assert.ok(/from Q4 Review/.test(n[0].text)); });
A("nobody assigned → no nudges", () => assert.deepStrictEqual(ME.nudgeLines({ title: "x", actionItems: [] }), []));

// ── prep (#1) — pre-meeting brief from injected sources ──────────────────────
const whoOwes = { people: [
  { name: "Dana", iOwe: [{ what: "send the deck", due: "2026-12-18" }], theyOwe: [{ what: "the numbers" }] },
  { name: "Morgan Carter", iOwe: [], theyOwe: [{ what: "the invoice" }] },
] };
const mail = { needsReply: [{ from: "Dana", subject: "Re: pricing" }], waitingOn: [{ who: "Morgan", subject: "contract" }] };
const priorMeetings = [{ title: "Launch Sync", date: "2026-12-10", attendees: ["Dana", "Morgan"], analysis: { decisions: ["Ship on the 22nd"] } }];
const brief = ME.prep({ title: "Launch Sync", attendees: ["Dana", "Morgan"], whoOwes, mail, priorMeetings });
A("prep lists what I owe each attendee", () => { const p = brief.perPerson.find((x) => x.name === "Dana"); assert.ok(p.youOwe.some((f) => /send the deck/.test(f.what))); });
A("prep lists what each attendee owes me", () => { const p = brief.perPerson.find((x) => x.name === "Dana"); assert.ok(p.theyOwe.some((f) => /the numbers/.test(f.what))); });
A("prep matches people by first name (Morgan ≈ Morgan Carter)", () => { const p = brief.perPerson.find((x) => x.name === "Morgan"); assert.ok(p.theyOwe.some((f) => /invoice/.test(f.what))); });
A("prep folds in mail you owe a reply to", () => { const p = brief.perPerson.find((x) => x.name === "Dana"); assert.ok(p.mailToAnswer.some((m) => /pricing/.test(m.subject))); });
A("prep folds in mail you're waiting on", () => { const p = brief.perPerson.find((x) => x.name === "Morgan"); assert.ok(p.waitingOn.some((m) => /contract/.test(m.subject))); });
A("prep surfaces last meeting's decisions as context", () => assert.ok(brief.priorDecisions.includes("Ship on the 22nd")));
A("prep totals what you owe people in the meeting", () => assert.strictEqual(brief.youOweTotal, 2)); // deck + pricing reply
A("prep never invents an attendee not in the list", () => assert.ok(!brief.perPerson.some((p) => /casey/i.test(p.name))));
A("an attendee with nothing open has open:0", () => { const b = ME.prep({ attendees: ["Nobody"], whoOwes, mail }); assert.strictEqual(b.perPerson[0].open, 0); });
A("prep tolerates attendee objects ({name})", () => { const b = ME.prep({ attendees: [{ name: "Dana" }], whoOwes }); assert.ok(b.perPerson[0].name === "Dana" && b.perPerson[0].youOwe.length === 1); });
A("prep with no prior meeting has empty decisions", () => assert.deepStrictEqual(ME.prep({ attendees: ["Dana"], whoOwes }).priorDecisions, []));
A("a prior meeting with no shared attendee is ignored", () => { const b = ME.prep({ attendees: ["Dana"], whoOwes, priorMeetings: [{ title: "Other", date: "2026-12-01", attendees: ["Zoe"], analysis: { decisions: ["x"] } }] }); assert.strictEqual(b.prior, null); });

// ── renderPrep ───────────────────────────────────────────────────────────────
A("renderPrep writes a readable brief with the owe-count", () => { const r = ME.renderPrep(brief); assert.ok(/Before "Launch Sync"/.test(r) && /You owe 2 things/.test(r) && /send the deck/.test(r)); });
A("renderPrep is reassuring when nothing is open", () => assert.ok(/you're clear/.test(ME.renderPrep(ME.prep({ attendees: ["Nobody"], whoOwes: { people: [] } })))));

// ── draftNotifications (fake llm) ────────────────────────────────────────────
A("draftNotifications returns one message per recipient", async () => { const r = await ME.draftNotifications(analysis, { llm: { structured: async () => ({ messages: [{ who: "Casey", text: "Heads up: launch is 2026-12-19." }] }) } }); assert.ok(Array.isArray(r.messages) && r.messages[0].who === "Casey"); });
A("draftNotifications with no notifications → empty, no model call", async () => { let called = false; const r = await ME.draftNotifications({ title: "x", notifications: [] }, { llm: { structured: async () => { called = true; return {}; } } }); assert.deepStrictEqual(r.messages, []); assert.strictEqual(called, false); });

(async () => { for (const [n, fn] of seq) { try { await fn(); pass++; } catch (e) { fail++; console.log("FAIL ", n, "\n      ", String((e && e.message) || e).split("\n")[0]); } } console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0); })();
