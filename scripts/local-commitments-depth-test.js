// DEPTH battery for localCommitments — 28 adversarial scenarios where rule-based
// "who owes what" could fail: promise vs hedge/negation/conditional/question,
// yes-to-ask attribution, me→asker rewrite, Hinglish, and date resolution.
// Hermetic: no model, temp data dir.
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "local-commit-depth-"));
process.env.FRIDAY_DATA_DIR = TMP; process.env.SERGIO_DATA_DIR = TMP;
process.env.FRIDAY_ME_NAME = "Madhav";
const LC = require("../src/work/localCommitments");

const TODAY = "2026-12-14"; // a Monday
const items = (t) => LC.extract(t, { today: TODAY }).actionItems;
const find = (t, re) => items(t).find((x) => re.test(x.what));
const has = (t, re) => items(t).some((x) => re.test(x.what));

let pass = 0, fail = 0;
const T = (name, fn) => { try { fn(); pass++; } catch (e) { fail++; console.log("FAIL ", name, "\n      ", String((e && e.message) || e).split("\n")[0]); } };

// ── promises: owner + what + date ──────────────────────────────────────────
T("promise i'll", () => { const x = find("Rahul: I'll book the venue by Friday", /venue/); assert.deepStrictEqual([x.owner, x.what, x.due], ["Rahul", "Book the venue", "2026-12-18"]); });
T("promise i will + tomorrow", () => { const x = find("Madhav: I will send the deck tomorrow", /deck/); assert.strictEqual(x.owner, "Madhav"); assert.strictEqual(x.due, "2026-12-15"); });
T("promise i can", () => assert.ok(find("Priya: I can take the FAQ by Friday", /FAQ/)));
T("promise i'm going to", () => assert.ok(has("Rahul: I'm going to finalize the budget", /budget/)));
T("promise let me", () => assert.ok(has("Madhav: Let me draft the email", /draft the email/i)));
T("promise i shall", () => assert.ok(has("Priya: I shall prepare the report", /report/)));
T("promise i'd be happy to", () => assert.ok(has("Rahul: I'd be happy to review the PR", /review the PR/i)));
T("promise after ok,", () => assert.ok(has("Madhav: Ok, I will circulate the minutes", /circulate the minutes/i)));

// ── NOT commitments (the conservative core) ────────────────────────────────
T("hedge: i'll be late", () => assert.ok(!has("Priya: I'll be late on Monday", /late/)));
T("hedge: i think i'll", () => assert.ok(!has("Priya: I think I will check if the room is free", /room/)));
T("hedge: i'll try", () => assert.ok(!has("Madhav: I'll try to get the numbers", /numbers/)));
T("hedge: i'll see", () => assert.ok(!has("Madhav: I'll see about the vendor", /vendor/)));
T("hedge: i'll check if", () => assert.ok(!has("Priya: I'll check if legal signed off", /legal/)));
T("negation: i won't", () => assert.ok(!has("Madhav: I won't send the deck", /deck/)));
T("no owner verb: i need to", () => assert.ok(!has("Madhav: I need to check with the team", /team/)));
T("bare question is not a commitment", () => assert.deepStrictEqual(LC.extract("Priya: Will you send the deck?\nMadhav: Will I?", { today: TODAY }).actionItems, []));
T("CONDITIONAL promise excluded", () => assert.ok(!has("Rahul: If we get budget, I'll hire a designer", /hire a designer/i), "a conditional 'if ... I'll ...' is not a firm commitment"));

// ── yes-to-ask attribution ─────────────────────────────────────────────────
const ASK_YES = "Priya: Madhav, can you send the pricing deck?\nMadhav: Sure, tomorrow.";
T("ask+yes → replier owes asker", () => { const x = find(ASK_YES, /pricing deck/); assert.strictEqual(x.owner, "Madhav"); assert.strictEqual(x.owedTo, "Priya"); });
T("ask+yes → carries the reply's date", () => assert.strictEqual(find(ASK_YES, /pricing deck/).due, "2026-12-15"));
T("ask+yes → 'me' becomes the asker", () => { const x = find("Priya: Will you send me the notes?\nMadhav: Yes.", /notes/); assert.deepStrictEqual([x.owner, x.what, x.owedTo], ["Madhav", "Send Priya the notes", "Priya"]); });
T("ask+NO → no commitment", () => assert.ok(!has("Rahul: Could you please share the vendor list?\nMadhav: No, I cannot do that this week.", /vendor list/)));
T("ask answered by uninvolved speaker → not attributed as owed", () => { const it = items("Priya: Rahul, can you book the room?\nMadhav: I already ate lunch."); assert.ok(!it.some((x) => /book the room/i.test(x.what) && x.owner === "Madhav")); });

// ── date resolution (dueOf) ────────────────────────────────────────────────
T("the 18th → this month", () => assert.strictEqual(LC.dueOf("share it by the 18th", TODAY), "2026-12-18"));
T("the 10th → rolls to next month", () => assert.strictEqual(LC.dueOf("share it by the 10th", TODAY), "2027-01-10"));
T("weekday name", () => assert.strictEqual(LC.dueOf("I'll do it on Thursday", TODAY), "2026-12-17"));
T("kal (Hinglish) → tomorrow", () => assert.strictEqual(LC.dueOf("bhej dunga kal", TODAY), "2026-12-15"));
T("vague 'soon' → nothing invented", () => assert.strictEqual(LC.dueOf("I'll do it soon", TODAY), null));

// ── Hinglish + dedupe ──────────────────────────────────────────────────────
T("Hinglish promise with haan", () => { const x = find("Rahul: haan, I will share the report kal", /share the report/i); assert.strictEqual(x.owner, "Rahul"); assert.strictEqual(x.due, "2026-12-15"); });
T("duplicate owner+what collapses to one", () => { const it = items("Madhav: I will send the deck.\nMadhav: I will send the deck."); assert.strictEqual(it.filter((x) => /send the deck/i.test(x.what)).length, 1); });

console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`);
try { fs.rmSync(TMP, { recursive: true, force: true }); } catch {}
process.exit(fail ? 1 : 0);
