// DEPTH battery for records (the record book) — 31 adversarial scenarios. This is
// the ledger of who-owes-whom; getting direction, dedup, due-bucketing, snooze,
// mail-sync and trash wrong is what makes the whole assistant untrustworthy. Pure
// similar()/normalizeDue(), plus seeded add/list/sync/tracker/trash over a temp
// records file with `now` injected so buckets are deterministic. No model.
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "friday-rec-"));
process.env.FRIDAY_DATA_DIR = TMP;
process.env.FRIDAY_RECORDS_FILE = path.join(TMP, "followups.json");
const R = require("../src/work/records");
const NOW = () => new Date("2026-12-17T10:00:00");
const reset = () => fs.writeFileSync(process.env.FRIDAY_RECORDS_FILE, "{}");

let pass = 0, fail = 0;
const T = (name, fn) => { try { reset(); fn(); pass++; } catch (e) { fail++; console.log("FAIL ", name, "\n      ", String((e && e.message) || e).split("\n")[0]); } };

// ── similar() — the dedup matcher ────────────────────────────────────────────
T("same task phrased two ways matches (date dropped on one side)", () => assert.ok(R.similar("ALEAP MOU signing in Hyderabad on 7th Dec", "ALEAP MOU signing in Hyderabad") >= 0.75));
T("different invoice numbers never match", () => assert.strictEqual(R.similar("pay invoice 4471", "pay invoice 4472"), 0));
T("same numbers on both sides is fine", () => assert.ok(R.similar("pay invoice 4471 now", "invoice 4471 payment") >= 0.5));
T("one-word items match only exactly", () => { assert.strictEqual(R.similar("budget", "budgets") < 1 ? 0 : 1, R.similar("budget", "budgets")); assert.strictEqual(R.similar("budget", "venue"), 0); });
T("light stemming: complete ≈ completion", () => assert.ok(R.similar("complete the report", "completion of the report") >= 0.5));
T("unrelated tasks score low", () => assert.ok(R.similar("book the venue", "pay the vendor") < 0.75));
T("stopwords don't inflate the score", () => assert.ok(R.similar("the and of to for", "venue booking") === 0));

// ── normalizeDue() ───────────────────────────────────────────────────────────
T("empty due → all null", () => assert.deepStrictEqual(R.normalizeDue(""), { due: null, dueText: null, timeline: null, timelineKind: null }));
T("ISO date → due set, dueText null", () => { const n = R.normalizeDue("2026-12-20", "2026-12-17"); assert.strictEqual(n.due, "2026-12-20"); assert.strictEqual(n.dueText, null); });
T("worded date keeps the words as dueText", () => { const n = R.normalizeDue("Friday", "2026-12-17"); assert.strictEqual(n.dueText, "Friday"); });
T("'done' timeline → timelineKind done", () => assert.strictEqual(R.normalizeDue("done", "2026-12-17").timelineKind, "done"));

// ── addFollowUp + direction ──────────────────────────────────────────────────
T("a follow-up needs a 'what'", () => assert.ok(R.addFollowUp({ what: "  " }).error));
T("direction mine → owner 'me', counterpart is the other person", () => { const f = R.addFollowUp({ direction: "mine", who: "Priya", what: "send the deck" }).followUp; assert.strictEqual(f.owner, "me"); assert.strictEqual(f.counterpart, "Priya"); });
T("direction theirs → owner is them, counterpart 'me'", () => { const f = R.addFollowUp({ direction: "theirs", who: "Rahul", what: "the invoice" }).followUp; assert.strictEqual(f.owner, "Rahul"); assert.strictEqual(f.counterpart, "me"); });
T("the same open item for the same person isn't added twice", () => { R.addFollowUp({ direction: "mine", who: "Priya", what: "send deck" }); const r = R.addFollowUp({ direction: "mine", who: "Priya", what: "send deck" }); assert.ok(r.duplicate); });

// ── listFollowUps bucketing (now injected) ───────────────────────────────────
T("a past due date buckets as overdue", () => { R.addFollowUp({ what: "a", due: "2026-12-10" }); assert.strictEqual(R.listFollowUps({ now: NOW })[0].when, "overdue"); });
T("today's date buckets as today", () => { R.addFollowUp({ what: "b", due: "2026-12-17" }); assert.strictEqual(R.listFollowUps({ now: NOW })[0].when, "today"); });
T("within 7 days buckets as soon", () => { R.addFollowUp({ what: "c", due: "2026-12-20" }); assert.strictEqual(R.listFollowUps({ now: NOW })[0].when, "soon"); });
T("beyond 7 days buckets as later", () => { R.addFollowUp({ what: "d", due: "2027-02-01" }); assert.strictEqual(R.listFollowUps({ now: NOW })[0].when, "later"); });
T("no due date buckets as undated and sorts last", () => { R.addFollowUp({ what: "dated", due: "2026-12-20" }); R.addFollowUp({ what: "undated" }); const l = R.listFollowUps({ now: NOW }); assert.strictEqual(l[l.length - 1].when, "undated"); });
T("filter by direction returns only that side", () => { R.addFollowUp({ direction: "mine", what: "mine1" }); R.addFollowUp({ direction: "theirs", who: "X", what: "theirs1" }); assert.ok(R.listFollowUps({ now: NOW, direction: "theirs" }).every((f) => f.direction === "theirs")); });

// ── markDone / reopen / find ─────────────────────────────────────────────────
T("markDone closes an item; reopen brings it back", () => { const f = R.addFollowUp({ what: "close me" }).followUp; assert.ok(R.markDone(f.id).followUp.status === "done"); assert.ok(R.reopen(f.id).followUp.status === "open"); });
T("an ambiguous short id is refused, not guessed", () => { R.addFollowUp({ what: "one" }); R.addFollowUp({ what: "two" }); const r = R.markDone("fu_"); assert.ok(r.error && /matches|no follow-up/.test(r.error)); });

// ── snooze ───────────────────────────────────────────────────────────────────
T("snoozing hides an item until its date; unsnooze shows it again", () => { const f = R.addFollowUp({ what: "later task", due: "2026-12-17" }).followUp; R.snooze(f.id, "2026-12-25", { today: "2026-12-17" }); assert.ok(!R.listFollowUps({ now: NOW }).some((x) => x.id === f.id)); R.unsnooze(f.id); assert.ok(R.listFollowUps({ now: NOW }).some((x) => x.id === f.id)); });
T("snoozing to a past date is refused", () => { const f = R.addFollowUp({ what: "x" }).followUp; assert.ok(R.snooze(f.id, "2020-01-01", { today: "2026-12-17" }).error); });

// ── whoOwesWhom ──────────────────────────────────────────────────────────────
T("whoOwesWhom groups each side per person; others go to 'between'", () => { R.addFollowUp({ direction: "mine", who: "Priya", what: "deck" }); R.addFollowUp({ direction: "theirs", who: "Priya", what: "numbers" }); R.addFollowUp({ direction: "others", who: "A", what: "A owes B" }); const w = R.whoOwesWhom({ now: NOW }); const p = w.people.find((x) => x.name === "Priya"); assert.ok(p.iOwe.length === 1 && p.theyOwe.length === 1); assert.strictEqual(w.between.length, 1); });

// ── syncMail ─────────────────────────────────────────────────────────────────
T("syncMail adds owed as mine and waiting as theirs", () => { const r = R.syncMail({ owed: [{ key: "k1", what: "reply A", who: "Boss", subject: "A" }], waiting: [{ key: "k2", what: "reply B", who: "Dev", subject: "B" }] }); assert.strictEqual(r.added, 2); const l = R.listFollowUps({ now: NOW }); assert.ok(l.some((f) => f.key === "k1" && f.direction === "mine")); assert.ok(l.some((f) => f.key === "k2" && f.direction === "theirs")); });
T("re-syncing the same thread updates, never duplicates", () => { R.syncMail({ owed: [{ key: "k1", what: "reply A", who: "Boss", subject: "A" }] }); const r = R.syncMail({ owed: [{ key: "k1", what: "reply A v2", who: "Boss", subject: "A" }] }); assert.strictEqual(r.added, 0); assert.ok(r.updated >= 1); });
T("a seen thread no longer owed is auto-closed (you replied in Outlook)", () => { R.syncMail({ owed: [{ key: "k1", what: "reply A", who: "Boss", subject: "A" }] }); const r = R.syncMail({ owed: [], seen: ["k1"] }); assert.strictEqual(r.closed, 1); });

// ── upsertTracker ────────────────────────────────────────────────────────────
T("re-importing a tracker row updates it instead of adding a copy", () => { const row = { key: "mob|m|ship", team: "MOB", theme: "m", what: "ship it", direction: "mine", owner: "me", timeline: null, note: "wip" }; R.upsertTracker([row]); const r = R.upsertTracker([{ ...row, note: "done soon", due: "2026-12-20" }]); assert.strictEqual(r.added, 0); assert.ok(r.updated >= 1); });

// ── editFollowUp ─────────────────────────────────────────────────────────────
T("editFollowUp fixes direction/who/what/due by hand", () => { const f = R.addFollowUp({ direction: "mine", who: "X", what: "wrong" }).followUp; const e = R.editFollowUp(f.id, { direction: "theirs", who: "Priya", what: "right", due: "2026-12-20" }).followUp; assert.strictEqual(e.direction, "theirs"); assert.strictEqual(e.owner, "Priya"); assert.strictEqual(e.what, "right"); assert.strictEqual(e.due, "2026-12-20"); });

// ── trash lifecycle ──────────────────────────────────────────────────────────
T("trashing a meeting removes its items; restore brings them back", () => { const rec = R.addFollowUp({ what: "note item" }).record; R.trashRecord(rec.id); assert.ok(!R.listFollowUps({ now: NOW }).some((f) => f.sourceId === rec.id)); R.restoreRecord(rec.id); assert.ok(R.listFollowUps({ now: NOW }).some((f) => f.sourceId === rec.id)); });

console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
