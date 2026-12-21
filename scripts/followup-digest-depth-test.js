// DEPTH battery for followupDigest — 20 adversarial scenarios. The digest buckets
// open follow-ups by urgency and side (you owe / owed to you / FYI), render()
// writes the human summary, and nudges() produces short proactive one-liners that
// must NEVER nag about FYI or ownerless items. digest/nudges read records (seeded
// over a temp file, `now` injected); render is pure over a digest object. No model.
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "friday-fd-"));
process.env.FRIDAY_DATA_DIR = TMP;
process.env.FRIDAY_RECORDS_FILE = path.join(TMP, "followups.json");
const FD = require("../src/work/followupDigest");
const R = require("../src/work/records");
const NOW = () => new Date("2026-12-17T10:00:00");
const reset = () => fs.writeFileSync(process.env.FRIDAY_RECORDS_FILE, "{}");

let pass = 0, fail = 0;
const T = (name, fn) => { try { fn(); pass++; } catch (e) { fail++; console.log("FAIL ", name, "\n      ", String((e && e.message) || e).split("\n")[0]); } };
// a hand-built digest for the pure render() tests
const dg = (over = {}) => ({ overdue: [], today: [], soon: [], later: [], undated: [], youOwe: [], owedToYou: [], fyi: [], unassigned: [], total: 0, counts: { overdue: 0, today: 0, soon: 0, youOwe: 0, owedToYou: 0 }, ...over });

// ── render() (pure) ──────────────────────────────────────────────────────────
T("nothing open → an all-caught-up line", () => assert.ok(/all caught up/i.test(FD.render(dg()))));
T("header shows the open count and OVERDUE", () => { const f = { what: "x", direction: "mine" }; const h = FD.render(dg({ total: 1, overdue: [f], counts: { overdue: 1, today: 0, soon: 0, youOwe: 1, owedToYou: 0 } })); assert.ok(/1 open follow-up/.test(h) && /1 OVERDUE/.test(h)); });
T("header summarises you-owe vs owed-to-you", () => { const h = FD.render(dg({ total: 2, counts: { overdue: 0, today: 0, soon: 0, youOwe: 1, owedToYou: 1 }, today: [{ what: "a", direction: "mine" }, { what: "b", direction: "theirs", who: "Dana" }] })); assert.ok(/you owe 1, owed to you 1/.test(h)); });
T("a 'mine' line shows the arrow to the person", () => assert.ok(/→ Dana/.test(FD.render(dg({ total: 1, today: [{ what: "deck", direction: "mine", who: "Dana" }] })))));
T("a 'theirs' line is tagged [waiting on X]", () => assert.ok(/\[waiting on Morgan\]/.test(FD.render(dg({ total: 1, today: [{ what: "invoice", direction: "theirs", who: "Morgan" }] })))));
T("an 'others' line is tagged [FYI]", () => assert.ok(/\[FYI\]/.test(FD.render(dg({ total: 1, today: [{ what: "x", direction: "others" }] })))));
T("an unassigned line is tagged [no owner]", () => assert.ok(/\[no owner\]/.test(FD.render(dg({ total: 1, today: [{ what: "x", direction: "unassigned" }] })))));
T("a mail-sourced line is tagged [mail]", () => assert.ok(/\[mail\]/.test(FD.render(dg({ total: 1, today: [{ what: "reply", direction: "mine", source: "mail" }] })))));
T("a due date is shown trimmed to the day", () => assert.ok(/\(2026-12-20\)/.test(FD.render(dg({ total: 1, soon: [{ what: "x", direction: "mine", due: "2026-12-20T00:00:00Z" }] })))));
T("worded due falls back to dueText", () => assert.ok(/\(Friday\)/.test(FD.render(dg({ total: 1, today: [{ what: "x", direction: "mine", dueText: "Friday" }] })))));
T("sections are headed by urgency", () => { const h = FD.render(dg({ total: 2, overdue: [{ what: "o", direction: "mine" }], soon: [{ what: "s", direction: "mine" }], counts: { overdue: 1, today: 0, soon: 1, youOwe: 2, owedToYou: 0 } })); assert.ok(/Overdue:/.test(h) && /This week:/.test(h)); });

// ── digest() over seeded records ─────────────────────────────────────────────
T("digest buckets by urgency and counts both sides", () => { reset(); R.addFollowUp({ direction: "mine", what: "overdue task", due: "2026-12-10" }); R.addFollowUp({ direction: "theirs", who: "Morgan", what: "owed thing", due: "2026-12-17" }); const d = FD.digest({ now: NOW }); assert.strictEqual(d.counts.overdue, 1); assert.strictEqual(d.counts.youOwe, 1); assert.strictEqual(d.counts.owedToYou, 1); });
T("FYI items land in the fyi bucket, not youOwe/owedToYou", () => { reset(); R.addFollowUp({ direction: "others", who: "A", what: "a owes b" }); const d = FD.digest({ now: NOW }); assert.strictEqual(d.fyi.length, 1); assert.strictEqual(d.counts.youOwe, 0); assert.strictEqual(d.counts.owedToYou, 0); });

// ── nudges() ─────────────────────────────────────────────────────────────────
T("nudges lead with an overdue count line", () => { reset(); R.addFollowUp({ direction: "mine", what: "pay vendor", due: "2026-12-10" }); const n = FD.nudges({ now: NOW }); assert.ok(/overdue\./.test(n[0])); });
T("nudges tell you what you owe and who to chase", () => { reset(); R.addFollowUp({ direction: "mine", who: "Dana", what: "send deck", due: "2026-12-17" }); R.addFollowUp({ direction: "theirs", who: "Morgan", what: "the numbers", due: "2026-12-10" }); const n = FD.nudges({ now: NOW }).join("\n"); assert.ok(/send deck/.test(n) && /Chase Morgan/.test(n)); });
T("nudges NEVER nag about FYI items", () => { reset(); R.addFollowUp({ direction: "others", who: "A", what: "a owes b", due: "2026-12-10" }); assert.deepStrictEqual(FD.nudges({ now: NOW }), []); });
T("nudges NEVER nag about ownerless items", () => { reset(); R.addFollowUp({ direction: "unassigned", what: "who does this?", due: "2026-12-10" }); assert.deepStrictEqual(FD.nudges({ now: NOW }), []); });
T("nudges are capped", () => { reset(); for (let i = 0; i < 8; i++) R.addFollowUp({ direction: "mine", what: `task ${i}`, due: "2026-12-10" }); assert.ok(FD.nudges({ now: NOW, max: 3 }).length <= 4); });
T("nothing due or overdue → no nudges", () => { reset(); R.addFollowUp({ direction: "mine", what: "someday", due: "2027-06-01" }); assert.deepStrictEqual(FD.nudges({ now: NOW }), []); });
T("future-dated items don't inflate the overdue/today buckets", () => { reset(); R.addFollowUp({ direction: "mine", what: "later", due: "2027-02-01" }); const d = FD.digest({ now: NOW }); assert.strictEqual(d.counts.overdue, 0); assert.strictEqual(d.counts.today, 0); assert.strictEqual(d.later.length, 1); });

try { fs.rmSync(TMP, { recursive: true, force: true }); } catch {}
console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
