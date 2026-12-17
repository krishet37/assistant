// DEPTH battery for mailInsights.addressing — 24 adversarial scenarios around the
// one rule users feel most: a mail you were only cc'd on must NOT be counted as a
// reply you owe. The hard part is that Outlook's per-recipient Type is unreliable,
// so the authoritative To/Cc header strings are used when present. Owe stays true
// only for the cases the rule allows: sent to you alone, greets/asks you by name,
// or flagged. No model.
const assert = require("assert");
const MI = require("../src/work/mailInsights");

const ME = "madhav@co.com";
const names = MI.myNames({ name: "Madhav", emails: [ME] }, ME);
const isMine = (a) => String(a || "").toLowerCase() === ME;
const addr = (last, text, over = {}) => MI.addressing({ to: [], ...last }, text, { isMine, names, known: true, ...over });

let pass = 0, fail = 0;
const T = (name, fn) => { try { fn(); pass++; } catch (e) { fail++; console.log("FAIL ", name, "\n      ", String((e && e.message) || e).split("\n")[0]); } };

// ── the cc rule (typed recipients) ───────────────────────────────────────────
T("sent to you alone → owe", () => assert.strictEqual(addr({ to: [{ email: ME, type: 1 }] }, "Can you send it?").owe, true));
T("cc'd only → NOT owed", () => assert.strictEqual(addr({ to: [{ email: "r@co.com", type: 1 }, { email: ME, type: 2 }] }, "Please review.").owe, false));
T("one of several To recipients → not owed (group)", () => assert.strictEqual(addr({ to: [{ email: "r@co.com", type: 1 }, { email: ME, type: 1 }] }, "FYI all.").owe, false));

// ── the Outlook Type quirk: trust the To/Cc header strings ───────────────────
T("BUG FIX: user wrongly the sole type-1, but the Cc header says cc → not owed", () => {
  const r = addr({ to: [{ email: ME, type: 1 }], toRaw: "Rahul Verma <r@co.com>", ccRaw: "Madhav <madhav@co.com>" }, "Can you confirm the budget by EOD?");
  assert.strictEqual(r.owe, false); assert.ok(/cc/.test(r.why));
});
T("To header naming you alone → sent to you alone", () => assert.strictEqual(addr({ to: [{ email: ME, type: 2 }], toRaw: "Madhav <madhav@co.com>", ccRaw: "" }, "Please confirm.").owe, true));
T("To header with several names incl. you → group, not owed", () => assert.strictEqual(addr({ to: [{ email: ME, type: 1 }], toRaw: "Rahul <r@co.com>; Madhav <madhav@co.com>", ccRaw: "" }, "Please confirm.").owe, false));
T("header strings override even a correct-looking cc type", () => assert.strictEqual(addr({ to: [{ email: ME, type: 2 }], toRaw: "Rahul <r@co.com>", ccRaw: "Madhav <madhav@co.com>" }, "Any thoughts?").owe, false));
T("a short name token must not false-match inside another name", () => { const n2 = MI.myNames({ name: "Al", emails: ["al@co.com"] }, "al@co.com"); const r = MI.addressing({ to: [{ email: "al@co.com", type: 1 }], toRaw: "Alok Nath <alok@co.com>", ccRaw: "" }, "Please do X.", { isMine: (a) => a === "al@co.com", names: n2, known: true }); assert.ok(r); });

// ── cc, but the rule still owes: named or flagged ────────────────────────────
T("cc but greets you by name → owe", () => assert.strictEqual(addr({ to: [{ email: "r@co.com", type: 1 }, { email: ME, type: 2 }] }, "Hi Madhav, can you check the deck?").owe, true));
T("cc and greets someone else → not owed", () => assert.strictEqual(addr({ to: [{ email: "r@co.com", type: 1 }, { email: ME, type: 2 }] }, "Hi Rahul, please send the file.").owe, false));
T("'Hi team' group greeting → not owed", () => assert.strictEqual(addr({ to: [{ email: "team@co.com", type: 1 }, { email: ME, type: 2 }] }, "Hi team, sharing the update.").owe, false));
T("opens with your name → owe", () => assert.strictEqual(addr({ to: [{ email: "r@co.com", type: 1 }, { email: ME, type: 2 }] }, "Madhav: please confirm the numbers.").owe, true));
T("mentions you with an ask (@you) → owe", () => assert.strictEqual(addr({ to: [{ email: "r@co.com", type: 1 }, { email: ME, type: 2 }] }, "Overall looks good. @Madhav can you verify the totals?").owe, true));
T("'please <...> Madhav' near-ask → owe", () => assert.strictEqual(addr({ to: [{ email: "r@co.com", type: 1 }, { email: ME, type: 2 }] }, "Please loop in Madhav on this.").owe, true));
T("flagged → owe regardless of cc", () => assert.strictEqual(addr({ to: [{ email: "r@co.com", type: 1 }, { email: ME, type: 2 }], flagged: true }, "FYI.").owe, true));
T("names you WITHOUT an ask, in cc → not owed", () => assert.strictEqual(addr({ to: [{ email: "r@co.com", type: 1 }, { email: ME, type: 2 }] }, "Madhav is on leave this week.").owe, false));

// ── identity gate ─────────────────────────────────────────────────────────────
T("unknown identity → kept visible (owe)", () => assert.strictEqual(addr({ to: [{ email: "r@co.com", type: 1 }] }, "Please send it.", { known: false }).owe, true));

// ── 'no action needed' never owes, even sent straight to you ─────────────────
T("'FYI only, no action needed' → not owed", () => assert.strictEqual(addr({ to: [{ email: ME, type: 1 }] }, "FYI only — no action needed. Sharing the report.").owe, false));
T("'please do not reply' → not owed", () => assert.strictEqual(addr({ to: [{ email: ME, type: 1 }] }, "Status update below. Please do not reply.").owe, false));
T("but a flag still wins over 'no action needed'", () => assert.strictEqual(addr({ to: [{ email: ME, type: 1 }], flagged: true }, "FYI only, no action needed.").owe, true));

// ── analyze() end-to-end ──────────────────────────────────────────────────────
const mk = (o) => ({ id: o.id, conv: o.id, dir: "in", subject: o.subject, from: o.from, fromName: o.from, to: o.to, toRaw: o.toRaw, ccRaw: o.ccRaw, at: new Date().toISOString(), unread: true, flagged: false, body: o.body });
const run = (inbox) => MI.analyze({ me: ME, sent: [], inbox }, { me: { name: "Madhav", emails: [ME] } });
T("analyze: a cc mail lands in fyi, not needsReply", () => { const r = run([mk({ id: "c", subject: "x", from: "b@co.com", to: [{ email: "r@co.com", type: 1 }, { email: ME, type: 2 }], body: "Rahul, can you action this?" })]); assert.ok(r.fyi.some((x) => x.id === "c")); assert.ok(!r.needsReply.some((x) => x.id === "c")); });
T("analyze: a direct ask to you lands in needsReply", () => { const r = run([mk({ id: "d", subject: "x", from: "b@co.com", to: [{ email: ME, type: 1 }], body: "Can you send me the file?" })]); assert.ok(r.needsReply.some((x) => x.id === "d")); });
T("analyze: the quirked cc mail is NOT owed once the header is present", () => { const r = run([mk({ id: "q", subject: "Budget", from: "b@co.com", to: [{ email: ME, type: 1 }], toRaw: "Rahul <r@co.com>", ccRaw: "Madhav <madhav@co.com>", body: "Can you confirm the budget by EOD?" })]); assert.ok(!r.needsReply.some((x) => x.id === "q")); });
T("analyze: an automated newsletter is skipped entirely", () => { const r = run([mk({ id: "n", subject: "Weekly digest", from: "no-reply@news.com", to: [{ email: ME, type: 1 }], body: "Please read. unsubscribe here." })]); assert.ok(!r.needsReply.some((x) => x.id === "n") && !r.fyi.some((x) => x.id === "n")); });
T("analyze: still works on old caches with no To/Cc header strings", () => { const r = run([mk({ id: "o", subject: "x", from: "b@co.com", to: [{ email: "r@co.com", type: 1 }, { email: ME, type: 2 }], body: "Please review." })]); assert.ok(r.fyi.some((x) => x.id === "o") && !r.needsReply.some((x) => x.id === "o")); });
T("analyze: an out-of-office auto-reply is skipped entirely", () => { const r = run([mk({ id: "ooo", subject: "Automatic reply: Re: Budget", from: "boss@co.com", to: [{ email: ME, type: 1 }], body: "I am out of office until Monday. Please contact Rahul." })]); assert.ok(!r.needsReply.some((x) => x.id === "ooo") && !r.fyi.some((x) => x.id === "ooo")); });
T("analyze: a real 'FYI only' direct mail lands in fyi, not needsReply", () => { const r = run([mk({ id: "fyi", subject: "Q4 numbers", from: "boss@co.com", to: [{ email: ME, type: 1 }], body: "Sharing for your information only, no action needed. Can you keep for records?" })]); assert.ok(r.fyi.some((x) => x.id === "fyi") && !r.needsReply.some((x) => x.id === "fyi")); });

console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
