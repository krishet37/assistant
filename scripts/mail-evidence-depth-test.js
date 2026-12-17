// DEPTH battery for mailEvidence — 22 adversarial scenarios. The risk here is FALSE
// "done" suggestions, so most cases check the guards: a delivery cue AND topic
// overlap AND the right person AND after the item was created — in the right folder
// (theirs→inbox, mine→sent). It only ever SUGGESTS closing. No model.
const assert = require("assert");
const ME = require("../src/work/mailEvidence");

const fu = (o) => ({ id: "f1", status: "open", createdAt: "2026-12-10T10:00:00", ...o });
const inMail = (o) => ({ id: "m", fromName: "", from: "", to: [], at: "2026-12-11T09:00:00", subject: "", body: "", ...o });
const cacheIn = (...m) => ({ inbox: m, sent: [] });
const cacheOut = (...m) => ({ inbox: [], sent: m });

let pass = 0, fail = 0;
const T = (name, fn) => { try { fn(); pass++; } catch (e) { fail++; console.log("FAIL ", name, "\n      ", String((e && e.message) || e).split("\n")[0]); } };

const theirs = fu({ direction: "theirs", owner: "Priya", what: "send the vendor contract" });
const mine = fu({ direction: "mine", counterpart: "Priya", what: "share the budget sheet" });
const kept = inMail({ fromName: "Priya Shah", from: "priya@x.com", subject: "Vendor contract", body: "Please find the vendor contract attached." });

// ── personMatches ──────────────────────────────────────────────────────────
T("matches by full name (incoming)", () => assert.ok(ME.personMatches("Priya Shah", { fromName: "Priya Shah", from: "priya@x.com" }, "in")));
T("matches by first name only", () => assert.ok(ME.personMatches("Priya", { fromName: "Priya Shah" }, "in")));
T("rejects the wrong person", () => assert.ok(!ME.personMatches("Priya", { fromName: "Rahul Verma" }, "in")));
T("rejects an unnamed Speaker label", () => assert.ok(!ME.personMatches("Speaker B", { fromName: "Priya" }, "in")));
T("outgoing matches a recipient", () => assert.ok(ME.personMatches("Priya", { to: [{ name: "Priya Shah", email: "priya@x.com" }] }, "out")));

// ── match: positive evidence ─────────────────────────────────────────────────
T("theirs: a mail FROM the person with cue+topic → suggested", () => { const r = ME.match([theirs], cacheIn(kept)); assert.strictEqual(r.length, 1); assert.strictEqual(r[0].followUpId, "f1"); });
T("mine: a mail YOU sent with cue+topic → suggested", () => { const r = ME.match([mine], cacheOut(inMail({ to: [{ name: "Priya", email: "priya@x.com" }], subject: "Budget sheet", body: "Sharing the budget sheet, attached." }))); assert.strictEqual(r.length, 1); });
T("'done/uploaded' counts as a delivery cue", () => { const r = ME.match([theirs], cacheIn(inMail({ fromName: "Priya", subject: "Vendor contract", body: "Done — uploaded the vendor contract." }))); assert.strictEqual(r.length, 1); });
T("why names person, subject and date", () => { const r = ME.match([theirs], cacheIn(kept)); assert.ok(/Priya/.test(r[0].why) && /Vendor contract/.test(r[0].why) && /2026-12-11/.test(r[0].why)); });
T("subject topic-hit scores higher than a body-only hit", () => { const subj = ME.match([theirs], cacheIn(inMail({ fromName: "Priya", subject: "Vendor contract attached", body: "hi" }))); const bodyOnly = ME.match([theirs], cacheIn(inMail({ fromName: "Priya", subject: "Re: update", body: "the vendor contract is attached" }))); assert.ok(subj[0].score > bodyOnly[0].score); });

// ── match: the false-positive guards ─────────────────────────────────────────
T("no delivery cue → NOT suggested (even with topic match)", () => assert.deepStrictEqual(ME.match([theirs], cacheIn(inMail({ fromName: "Priya", subject: "Vendor contract", body: "I disagree with the vendor contract terms." }))), []));
T("topic mismatch → NOT suggested (even with a cue)", () => assert.deepStrictEqual(ME.match([theirs], cacheIn(inMail({ fromName: "Priya", subject: "Lunch plans", body: "Menu attached." }))), []));
T("mail BEFORE the item was created → ignored", () => assert.deepStrictEqual(ME.match([theirs], cacheIn(inMail({ fromName: "Priya", at: "2026-12-08T09:00:00", subject: "Vendor contract", body: "attached" }))), []));
T("wrong person → NOT suggested", () => assert.deepStrictEqual(ME.match([theirs], cacheIn(inMail({ fromName: "Rahul", subject: "Vendor contract", body: "attached" }))), []));
T("theirs looks in inbox, not sent", () => assert.deepStrictEqual(ME.match([theirs], cacheOut(kept)), []));
T("mine looks in sent, not inbox", () => assert.deepStrictEqual(ME.match([mine], cacheIn(inMail({ to: [{ name: "Priya" }], subject: "Budget sheet", body: "attached" }))), []));
T("a single body word + cue is below the bar", () => assert.deepStrictEqual(ME.match([theirs], cacheIn(inMail({ fromName: "Priya", subject: "Re: hi", body: "contract attached" }))), []));
T("a closed follow-up is never matched", () => assert.deepStrictEqual(ME.match([fu({ status: "done", direction: "theirs", owner: "Priya", what: "send the vendor contract" })], cacheIn(kept)), []));
T("empty follow-ups → []", () => assert.deepStrictEqual(ME.match([], cacheIn(kept)), []));

// ── render ───────────────────────────────────────────────────────────────────
T("render: nothing → honest message", () => assert.ok(/Nothing from your meetings looks done/.test(ME.render([]))));
T("render: suggestions → 'close them?' prompt, never auto-close", () => { const r = ME.match([theirs], cacheIn(kept)); const s = ME.render(r); assert.ok(/close it\?/.test(s) && /vendor contract/i.test(s)); });

console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
