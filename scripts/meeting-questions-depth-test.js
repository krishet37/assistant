// DEPTH battery for meetingQuestions (NEW feature) — 24 adversarial scenarios. Over a
// "Speaker: text" transcript it extracts questions, attributes the asker, detects a
// vocative target ("Priya, can you…" / "@me"), and decides if a later turn answered
// it. The high-value output is OPEN questions aimed at YOU. A counter-question must
// not count as an answer; the last unanswered question must surface. No model.
const assert = require("assert");
process.env.FRIDAY_ME_NAME = "Madhav";
const Q = require("../src/work/meetingQuestions");

let pass = 0, fail = 0;
const T = (name, fn) => { try { fn(); pass++; } catch (e) { fail++; console.log("FAIL ", name, "\n      ", String((e && e.message) || e).split("\n")[0]); } };

// ── isQuestion ───────────────────────────────────────────────────────────────
T("a '?'-terminated sentence is a question", () => assert.ok(Q.isQuestion("Can you send it?")));
T("an interrogative lead with no '?' still counts", () => assert.ok(Q.isQuestion("could you review the deck")));
T("a plain statement is not a question", () => assert.ok(!Q.isQuestion("I will send it tomorrow.")));

// ── parseTurns ───────────────────────────────────────────────────────────────
T("turns split speaker from text", () => { const t = Q.parseTurns("Priya: hello there\nRahul: hi"); assert.deepStrictEqual(t[0], { speaker: "Priya", text: "hello there" }); });
T("a bare line has a null speaker", () => assert.strictEqual(Q.parseTurns("just a line")[0].speaker, null));

// ── directedAt ───────────────────────────────────────────────────────────────
T("a leading vocative targets that attendee", () => assert.strictEqual(Q.directedAt("Priya, can you confirm?", ["Priya", "Rahul"]), "Priya"));
T("@me resolves to the user", () => assert.strictEqual(Q.directedAt("@Madhav what's the status?", ["Rahul"]), "me"));
T("the user's own name as a vocative resolves to me", () => assert.strictEqual(Q.directedAt("Madhav, did you send it?", ["Rahul"]), "me"));
T("no vocative → not directed", () => assert.strictEqual(Q.directedAt("what is the budget?", ["Priya"]), null));

// ── extract: answered vs open ────────────────────────────────────────────────
T("a question followed by another speaker's answer is answered", () => { const qs = Q.extract("Priya: Can you send the deck?\nRahul: Yes, sending now."); assert.strictEqual(qs[0].answered, true); assert.strictEqual(qs[0].answeredBy, "Rahul"); });
T("a question with no following turn is open", () => { const qs = Q.extract("Priya: Can you send the deck?"); assert.strictEqual(qs[0].answered, false); });
T("the SAME speaker continuing does not count as an answer", () => { const qs = Q.extract("Priya: Can you send the deck?\nPriya: It's urgent."); assert.strictEqual(qs[0].answered, false); });
T("a counter-question does not count as an answer", () => { const qs = Q.extract("Priya: Can you send the deck?\nRahul: Which deck do you mean?"); assert.strictEqual(qs[0].answered, false); });
T("an answer beyond the window does not count", () => { const qs = Q.extract("Priya: Can you send it?\nPriya: please?\nPriya: anyone?\nPriya: still waiting?\nRahul: yes done.", { window: 3 }); assert.strictEqual(qs[0].answered, false); });
T("the asker is attributed", () => assert.strictEqual(Q.extract("Priya: What's the status?")[0].asker, "Priya"));
T("multiple questions in one turn are each captured", () => { const qs = Q.extract("Boss: Can you send it? When is it due?"); assert.strictEqual(qs.length, 2); });
T("a statement turn yields no questions", () => assert.strictEqual(Q.extract("Priya: I finished the report.").length, 0));

// ── open / forMe / forPerson ─────────────────────────────────────────────────
const convo = "Boss: Madhav, can you own the migration?\nRahul: I'll take the testing.\nBoss: Priya, will you brief the client?\nPriya: Yes, tomorrow.\nBoss: What about the budget, Madhav?";
const qs = Q.extract(convo, { attendees: ["Rahul", "Priya", "Madhav"] });
T("open() returns only unanswered questions", () => assert.ok(Q.open(qs).every((q) => !q.answered)));
T("forMe() surfaces open questions aimed at the user", () => { const mine = Q.forMe(qs); assert.ok(mine.some((q) => /migration/.test(q.text))); });
T("a question aimed at me that WAS answered is not in forMe", () => { const a = Q.extract("Boss: Madhav, did you send it?\nMadhav: Yes, done."); assert.strictEqual(Q.forMe(a).length, 0); });
T("forPerson filters to one named attendee's open questions", () => { const a = Q.extract("Boss: Rahul, can you deploy?\n", { attendees: ["Rahul"] }); assert.strictEqual(Q.forPerson(a, "Rahul").length, 1); });

// ── toFollowUps / render ─────────────────────────────────────────────────────
T("open-for-me questions become 'mine' follow-up seeds", () => { const fs = Q.toFollowUps(qs); assert.ok(fs.length >= 1 && fs.every((f) => f.direction === "mine") && /Answer:/.test(fs[0].what)); });
T("render lists open questions with asker and target", () => { const txt = Q.render(qs); assert.ok(/open question/.test(txt) && /→ you/.test(txt)); });
T("render is clean when everything was answered", () => assert.ok(/Every question/.test(Q.render(Q.extract("A: ok?\nB: yes it is fine.")))));

console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
