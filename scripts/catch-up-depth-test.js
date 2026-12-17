// DEPTH battery for catchUp (NEW feature) — 18 adversarial scenarios. For a meeting
// you missed, the brief must surface the gist + decisions and then, crucially, ONLY
// what now needs YOU: your own action items, open questions aimed at you, and what
// you're owed — never FYI items between other people. Deterministic over an analysis
// + optional meetingQuestions result. No model.
const assert = require("assert");
process.env.FRIDAY_ME_NAME = "Madhav";
const CU = require("../src/work/catchUp");
const Q = require("../src/work/meetingQuestions");

let pass = 0, fail = 0;
const T = (name, fn) => { try { fn(); pass++; } catch (e) { fail++; console.log("FAIL ", name, "\n      ", String((e && e.message) || e).split("\n")[0]); } };

const analysis = {
  title: "Launch Sync",
  summary: "We locked the launch date and split the prep.",
  decisions: ["Launch on 2026-12-22", "Use the new pricing page"],
  discussed: [{ topic: "Pricing" }, { topic: "Rollout" }],
  actionItems: [
    { what: "finalize the pricing page", owner: "Madhav", owedTo: "Priya" },
    { what: "prepare the press kit", owner: "Rahul", owedTo: "Madhav" },
    { what: "update the status page", owner: "Deepa", owedTo: "Vikram" },
  ],
};

// ── youOwe / owedToYou / FYI filtering ───────────────────────────────────────
T("my own action items land under 'you owe'", () => { const c = CU.catchUp(analysis); assert.ok(c.youOwe.some((f) => /pricing page/.test(f.what))); });
T("an item owed TO me lands under 'owed to you'", () => { const c = CU.catchUp(analysis); assert.ok(c.owedToYou.some((f) => /press kit/.test(f.what))); });
T("an item between two OTHER people is NOT surfaced to me", () => { const c = CU.catchUp(analysis); const all = JSON.stringify([c.youOwe, c.owedToYou]); assert.ok(!/status page/.test(all)); });
T("my action carries its counterpart and keeps me out of 'who'", () => { const f = CU.catchUp(analysis).youOwe.find((x) => /pricing/.test(x.what)); assert.strictEqual(f.who, "Priya"); });

// ── gist / decisions / topics ────────────────────────────────────────────────
T("the summary is carried", () => assert.ok(/locked the launch date/.test(CU.catchUp(analysis).summary)));
T("decisions are carried", () => assert.strictEqual(CU.catchUp(analysis).decisions.length, 2));
T("discussed topics are listed", () => assert.deepStrictEqual(CU.catchUp(analysis).topics, ["Pricing", "Rollout"]));

// ── needsYou count ───────────────────────────────────────────────────────────
T("needsYou counts your owed items + open questions for you", () => assert.strictEqual(CU.catchUp(analysis).needsYou, 1));
T("a meeting with nothing of yours → needsYou 0", () => { const c = CU.catchUp({ title: "FYI", actionItems: [{ what: "x", owner: "Rahul", owedTo: "Deepa" }] }); assert.strictEqual(c.needsYou, 0); });

// ── open questions for me (integration with meetingQuestions) ────────────────
const qs = Q.extract("Boss: Madhav, can you own the migration?\nRahul: I'll handle testing.", { attendees: ["Rahul", "Madhav"] });
T("open questions aimed at me are folded in", () => { const c = CU.catchUp(analysis, { questions: qs }); assert.ok(c.openQuestionsForYou.some((q) => /migration/.test(q.text))); });
T("open questions aimed at me raise needsYou", () => { const c = CU.catchUp(analysis, { questions: qs }); assert.ok(c.needsYou >= 2); });
T("an answered question for me is NOT folded in", () => { const a = Q.extract("Boss: Madhav, did you send it?\nMadhav: Yes."); const c = CU.catchUp(analysis, { questions: a }); assert.strictEqual(c.openQuestionsForYou.length, 0); });
T("a question aimed at someone else is not folded in", () => { const a = Q.extract("Boss: Rahul, can you deploy?", { attendees: ["Rahul"] }); const c = CU.catchUp(analysis, { questions: a }); assert.strictEqual(c.openQuestionsForYou.length, 0); });

// ── render ───────────────────────────────────────────────────────────────────
T("render leads with the title and gist", () => { const r = CU.render(CU.catchUp(analysis)); assert.ok(/Catch-up — Launch Sync/.test(r) && /locked the launch date/.test(r)); });
T("render shows a 'You now need to' section for your items", () => assert.ok(/You now need to:/.test(CU.render(CU.catchUp(analysis)))));
T("render lists decisions", () => assert.ok(/Decisions made:/.test(CU.render(CU.catchUp(analysis)))));
T("render folds in open questions for you", () => { const r = CU.render(CU.catchUp(analysis, { questions: qs })); assert.ok(/Open questions for you:/.test(r) && /migration/.test(r)); });
T("render is reassuring when nothing needs you", () => { const r = CU.render(CU.catchUp({ title: "FYI only", actionItems: [{ what: "x", owner: "Rahul", owedTo: "Deepa" }] })); assert.ok(/you're clear/.test(r)); });

console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
