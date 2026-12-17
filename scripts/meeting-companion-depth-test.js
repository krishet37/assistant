// DEPTH battery for meetingCompanion — 30 adversarial scenarios over the PURE,
// model-free surface: direction() (who owes whom, from your POV), ownersOf(),
// toFollowUps() (flatten an analysis into tracked items with the right direction/
// who/counterpart/with), normalize() (defensive date cleaning — bogus dates out,
// prose dates mined), toCalendarEvents(), renderNotes(), mergeAnalyses() dedup,
// splitTranscript() chunking, chunkSize(). The LLM analyze() is NOT run. No model.
const assert = require("assert");
process.env.FRIDAY_ME_NAME = "Madhav";
const MC = require("../src/work/meetingCompanion");

let pass = 0, fail = 0;
const T = (name, fn) => { try { fn(); pass++; } catch (e) { fail++; console.log("FAIL ", name, "\n      ", String((e && e.message) || e).split("\n")[0]); } };
const ai = (actionItems) => ({ title: "m", actionItems });

// ── direction() ──────────────────────────────────────────────────────────────
T("my own task → mine", () => assert.strictEqual(MC.direction("Madhav", "Priya"), "mine"));
T("someone owes it to me → theirs", () => assert.strictEqual(MC.direction("Rahul", "Madhav"), "theirs"));
T("someone owns it, no recipient → theirs (I'm waiting on them)", () => assert.strictEqual(MC.direction("Rahul", null), "theirs"));
T("someone owns it for a third party → others (FYI)", () => assert.strictEqual(MC.direction("Rahul", "Deepa"), "others"));
T("no owner at all → unassigned", () => assert.strictEqual(MC.direction("", null), "unassigned"));
T("no owner but it's owed TO me → unassigned (someone must take it)", () => assert.strictEqual(MC.direction(null, "Madhav"), "unassigned"));
T("co-owned list including me → mine", () => assert.strictEqual(MC.direction("Rahul & Madhav", "Priya"), "mine"));

// ── ownersOf() ───────────────────────────────────────────────────────────────
T("owners split on &, comma, slash, 'and', +", () => assert.deepStrictEqual(MC.ownersOf("A & B, C / D and E + F"), ["A", "B", "C", "D", "E", "F"]));
T("owners are trimmed and blanks dropped", () => assert.deepStrictEqual(MC.ownersOf(" A ,  , B "), ["A", "B"]));
T("empty owner → []", () => assert.deepStrictEqual(MC.ownersOf(""), []));

// ── toFollowUps() ────────────────────────────────────────────────────────────
T("my action for Priya → mine, owner me, counterpart Priya", () => { const f = MC.toFollowUps(ai([{ what: "send deck", owner: "Madhav", owedTo: "Priya" }]))[0]; assert.strictEqual(f.direction, "mine"); assert.strictEqual(f.owner, "me"); assert.strictEqual(f.counterpart, "Priya"); assert.strictEqual(f.who, "Priya"); });
T("Rahul owes me → theirs, owner Rahul, counterpart me", () => { const f = MC.toFollowUps(ai([{ what: "the report", owner: "Rahul", owedTo: "Madhav" }]))[0]; assert.strictEqual(f.direction, "theirs"); assert.strictEqual(f.owner, "Rahul"); assert.strictEqual(f.counterpart, "me"); assert.strictEqual(f.who, "Rahul"); });
T("Rahul for Deepa → others (FYI), both parties named", () => { const f = MC.toFollowUps(ai([{ what: "x", owner: "Rahul", owedTo: "Deepa" }]))[0]; assert.strictEqual(f.direction, "others"); assert.strictEqual(f.owner, "Rahul"); assert.strictEqual(f.counterpart, "Deepa"); });
T("my co-owned task lists the others in `with`", () => { const f = MC.toFollowUps(ai([{ what: "ship", owner: "Madhav & Rahul & Priya", owedTo: null }]))[0]; assert.strictEqual(f.direction, "mine"); assert.strictEqual(f.with, "Rahul & Priya"); });
T("a done action carries the done flag", () => assert.strictEqual(MC.toFollowUps(ai([{ what: "x", owner: "Madhav", done: true }]))[0].done, true));
T("my own name is never echoed as the other party", () => { const f = MC.toFollowUps(ai([{ what: "x", owner: "Madhav", owedTo: "Madhav" }]))[0]; assert.strictEqual(f.who, null); assert.strictEqual(f.counterpart, null); });
T("a notification I must send → notify, mine", () => { const f = MC.toFollowUps({ title: "m", notifications: [{ who: "Priya", what: "the budget", by: "Madhav" }] })[0]; assert.strictEqual(f.kind, "notify"); assert.strictEqual(f.direction, "mine"); assert.ok(/Inform Priya: the budget/.test(f.what)); });
T("someone else informs a third party → notify, others", () => assert.strictEqual(MC.toFollowUps({ title: "m", notifications: [{ who: "Deepa", what: "x", by: "Rahul" }] })[0].direction, "others"));
T("a bare follow-up with no owner is treated as mine", () => assert.strictEqual(MC.toFollowUps({ title: "m", followUps: [{ what: "circle back" }] })[0].direction, "mine"));

// ── normalize() — defensive date handling ────────────────────────────────────
T("a bogus date (2026-13-45) is dropped to null", () => assert.strictEqual(MC.normalize(ai([{ what: "x", due: "2026-13-45" }])).actionItems[0].due, null));
T("a real ISO date is kept", () => assert.strictEqual(MC.normalize(ai([{ what: "x", due: "2026-12-20" }])).actionItems[0].due, "2026-12-20"));
T("a date buried in prose is mined out", () => assert.strictEqual(MC.normalize(ai([{ what: "x", due: "before launch (2026-12-05)" }])).actionItems[0].due, "2026-12-05"));
T("timeline 'done' marks the item done", () => { const it = MC.normalize(ai([{ what: "x", timeline: "done" }])).actionItems[0]; assert.strictEqual(it.done, true); assert.strictEqual(it.timelineKind, "done"); });
T("missing arrays normalize to empty arrays", () => { const n = MC.normalize({}); assert.deepStrictEqual([n.actionItems, n.decisions, n.discussed, n.notifications], [[], [], [], []]); });
T("attendees without a name are filtered out", () => assert.strictEqual(MC.normalize({ attendees: [{ name: "Priya" }, { role: "nobody" }] }).attendees.length, 1));

// ── toCalendarEvents() ───────────────────────────────────────────────────────
T("only dated, non-FYI items become events", () => { const evs = MC.toCalendarEvents({ title: "m", actionItems: [{ what: "a", owner: "Madhav", due: "2026-12-20" }, { what: "b", owner: "Rahul", owedTo: "Deepa", due: "2026-12-20" }, { what: "c", owner: "Madhav" }] }); assert.strictEqual(evs.length, 1); assert.ok(/a/.test(evs[0].title)); });
T("an item owed to me becomes a 'Check with' event", () => { const evs = MC.toCalendarEvents(ai([{ what: "the report", owner: "Rahul", owedTo: "Madhav", due: "2026-12-20" }])); assert.ok(/Check with Rahul/.test(evs[0].title)); });

// ── renderNotes() ────────────────────────────────────────────────────────────
T("notes group items under YOU OWE / OWED TO YOU / FYI", () => { const notes = MC.renderNotes({ title: "Sync", decisions: ["go with plan A"], actionItems: [{ what: "send deck", owner: "Madhav", owedTo: "Priya" }, { what: "the report", owner: "Rahul", owedTo: "Madhav" }, { what: "x", owner: "Deepa", owedTo: "Vik" }] }); assert.ok(/YOU OWE:/.test(notes) && /OWED TO YOU:/.test(notes) && /Others \(FYI\):/.test(notes) && /go with plan A/.test(notes)); });

// ── mergeAnalyses() ──────────────────────────────────────────────────────────
T("merge dedups action items and prefers the more-filled copy", () => { const m = MC.mergeAnalyses([{ title: "Meeting", actionItems: [{ what: "Send the MOU" }] }, { title: "Board Review", actionItems: [{ what: "send the mou", owner: "Rahul", due: "2026-12-20" }] }]); assert.strictEqual(m.actionItems.length, 1); assert.strictEqual(m.actionItems[0].owner, "Rahul"); assert.strictEqual(m.title, "Board Review"); });
T("merge concatenates summaries across chunks", () => assert.strictEqual(MC.mergeAnalyses([{ summary: "Part one." }, { summary: "Part two." }]).summary, "Part one. Part two."));

// ── splitTranscript() / chunkSize() ──────────────────────────────────────────
T("short transcript → a single chunk", () => assert.deepStrictEqual(MC.splitTranscript("short text", 1000), ["short text"]));
T("a long transcript splits into overlapping chunks", () => { const text = ("A sentence here.\n".repeat(200)); const parts = MC.splitTranscript(text, 500, 50); assert.ok(parts.length > 1 && parts.join("").length >= text.length); });
T("chunkSize honours FRIDAY_CHUNK_CHARS with a 2000 floor", () => { assert.strictEqual(MC.chunkSize({ FRIDAY_CHUNK_CHARS: "12345" }), 12345); assert.strictEqual(MC.chunkSize({ FRIDAY_CHUNK_CHARS: "100" }), 2000); });

console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
