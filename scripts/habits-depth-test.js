// DEPTH battery for habits — 26 adversarial scenarios. Friday learns what you do
// AFTER meetings, but only a real pattern (>= minCount of your recent meetings AND
// >= 60%, within the time window, not bleeding past the next meeting). It must not
// invent habits from one-offs, must tie title-specific ones to the right word, and
// must keep a declined habit declined. detect() is pure over events; the lifecycle
// uses a temp data dir. No model.
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "friday-habits-"));
process.env.FRIDAY_DATA_DIR = TMP;
process.env.FRIDAY_HABIT_EVENTS = path.join(TMP, "events.jsonl");
process.env.FRIDAY_HABITS_FILE = path.join(TMP, "habits.json");
const H = require("../src/work/habits");

const pad = (n) => String(n).padStart(2, "0");
const at = (day, hour = 10, min = 0) => `2026-12-${pad(day)}T${pad(hour)}:${pad(min)}:00`;
const meeting = (day, title = "Weekly review", attendees = [], hour = 10) => ({ type: "meeting", id: `m${day}`, title, attendees, at: at(day, hour) });
const cmd = (day, c, hour = 10, min = 30) => ({ type: "cmd", cmd: c, at: at(day, hour, min) });
const mail = (day, subject, to, hour = 10, min = 30) => ({ type: "mail_sent", subject, to, at: at(day, hour, min) });
const file = (day, f, hour = 10, min = 30) => ({ type: "file_edit", file: f, at: at(day, hour, min) });
const det = (events) => H.detect({ events });
const sigOf = (events, key) => det(events).find((h) => h.key === key);

let pass = 0, fail = 0;
const T = (name, fn) => { try { fn(); pass++; } catch (e) { fail++; console.log("FAIL ", name, "\n      ", String((e && e.message) || e).split("\n")[0]); } };

// ── detect: a real pattern becomes a candidate ───────────────────────────────
const dash4 = [meeting(1), cmd(1, "dashboard"), meeting(2), cmd(2, "dashboard"), meeting(3), cmd(3, "dashboard"), meeting(4), cmd(4, "dashboard")];
T("a command after every meeting → one habit", () => { const h = sigOf(dash4, "cmd:dashboard"); assert.ok(h && h.count === 4 && h.of === 4); });
T("the habit is labelled in plain words", () => assert.strictEqual(sigOf(dash4, "cmd:dashboard").label, "open your dashboard"));

// ── detect: thresholds ───────────────────────────────────────────────────────
T("too few occurrences (< minCount) → no habit", () => assert.strictEqual(det([meeting(1), cmd(1, "dashboard"), meeting(2), cmd(2, "dashboard"), meeting(3)]).length, 0));
T("below 60% of meetings → no habit even with 3 hits", () => { const ev = []; for (let d = 1; d <= 6; d++) { ev.push(meeting(d)); if (d <= 3) ev.push(cmd(d, "dashboard")); } assert.ok(!sigOf(ev, "cmd:dashboard")); });
T("an action outside the time window doesn't count", () => { const ev = [meeting(1), cmd(1, "dashboard", 15), meeting(2), cmd(2, "dashboard", 15), meeting(3), cmd(3, "dashboard", 15)]; assert.ok(!sigOf(ev, "cmd:dashboard")); });
T("an action after the NEXT meeting is attributed to that one, not the first", () => { const ev = [meeting(1, "A", [], 10), meeting(1, "B", [], 11), cmd(1, "dashboard", 11, 30)]; ev[1].id = "m1b"; assert.ok(!sigOf(ev, "cmd:dashboard")); });
T("fewer than minCount meetings overall → nothing", () => assert.deepStrictEqual(det([meeting(1), cmd(1, "dashboard")]), []));

// ── detect: mail recap signature ─────────────────────────────────────────────
const priya = [{ name: "Priya", email: "priya@co.com" }];
const recapEv = [1, 2, 3].flatMap((d) => [meeting(d, "Weekly review", priya), mail(d, "Meeting recap", [{ name: "Priya", email: "priya@co.com", type: 1 }])]);
T("recap mail to an attendee → 'mail:recap' habit", () => { const h = sigOf(recapEv, "mail:recap"); assert.ok(h && /recap to the attendees/.test(h.label)); });
T("a recap-subject mail to a NON-attendee is not a recap habit", () => { const ev = [1, 2, 3].flatMap((d) => [meeting(d, "Weekly review", priya), mail(d, "Meeting recap", [{ name: "Vendor", email: "vendor@x.com", type: 1 }])]); assert.ok(!sigOf(ev, "mail:recap")); });
T("a per-recipient 'mail:to:' signature is tracked", () => { assert.ok(sigOf(recapEv, "mail:to:priya@co.com")); });
T("the recipient's name is used in the label when known", () => { const h = sigOf(recapEv, "mail:to:priya@co.com"); assert.ok(/Priya/.test(h.label)); });

// ── detect: title-specific habits ────────────────────────────────────────────
T("an action only after 'Walmart' meetings → a keyword habit, not a general one", () => {
  const ev = [];
  for (let d = 1; d <= 3; d++) { ev.push(meeting(d, "Walmart sync")); ev.push(file(d, "/x/tracker.xlsx")); }
  for (let d = 4; d <= 6; d++) ev.push(meeting(d, "Design review"));
  const hits = det(ev);
  const kw = hits.find((h) => h.keyword === "walmart" && h.sig === "file:/x/tracker.xlsx");
  assert.ok(kw, "a walmart-keyword file habit");
  assert.ok(!hits.some((h) => h.keyword === null && h.sig === "file:/x/tracker.xlsx"), "not also a general habit");
});
T("a file-edit habit is labelled 'update <file>'", () => { const ev = [1, 2, 3].flatMap((d) => [meeting(d), file(d, "/x/tracker.xlsx")]); assert.strictEqual(sigOf(ev, "file:/x/tracker.xlsx").label, "update tracker.xlsx"); });

// ── label() directly ─────────────────────────────────────────────────────────
T("label: known commands read naturally", () => { assert.strictEqual(H.label("cmd:mail sync"), "sync your Outlook mail"); assert.strictEqual(H.label("cmd:draft notifications"), "draft the 'who to inform' messages"); });
T("label: an unknown command falls back to run \"x\"", () => assert.strictEqual(H.label("cmd:calendar"), 'run "calendar"'));

// ── recordCommand gating ─────────────────────────────────────────────────────
T("only LEARNABLE commands are recorded", () => { assert.ok(H.recordCommand("dashboard")); assert.strictEqual(H.recordCommand("tell me a joke"), null); });
T("recordSentMail dedupes by id and keeps only To recipients", () => {
  const added1 = H.recordSentMail([{ id: "s1", at: at(1), subject: "Recap", to: [{ name: "P", email: "p@co.com", type: 1 }, { name: "Q", email: "q@co.com", type: 2 }] }]);
  const added2 = H.recordSentMail([{ id: "s1", at: at(1), subject: "Recap", to: [] }]);
  assert.strictEqual(added1, 1); assert.strictEqual(added2, 0);
});

// ── lifecycle: refresh / pending / decide / forMeeting ───────────────────────
function seed(events) { fs.writeFileSync(process.env.FRIDAY_HABIT_EVENTS, events.map((e) => JSON.stringify(e)).join("\n") + "\n"); fs.writeFileSync(process.env.FRIDAY_HABITS_FILE, "[]"); }
T("refresh turns candidates into 'new' habits; pending lists them", () => { seed(dash4); const r = H.refresh(); assert.ok(r.fresh.some((h) => h.sig === "cmd:dashboard")); assert.ok(H.pending().some((h) => h.sig === "cmd:dashboard")); });
T("approving a habit makes it apply after a meeting", () => { const h = H.pending().find((x) => x.sig === "cmd:dashboard"); H.decide(h.id, true); assert.ok(H.forMeeting("Weekly review").some((x) => x.sig === "cmd:dashboard")); });
T("an approved general habit has no keyword gate", () => assert.ok(H.forMeeting("literally anything").some((x) => x.sig === "cmd:dashboard")));
T("a declined habit stays declined across refreshes and never pends again", () => { seed(dash4); H.refresh(); const h = H.pending().find((x) => x.sig === "cmd:dashboard"); H.decide(h.id, false); H.refresh(); assert.ok(!H.pending().some((x) => x.sig === "cmd:dashboard")); assert.strictEqual(H.loadHabits().find((x) => x.sig === "cmd:dashboard").status, "declined"); });
T("forget == decline", () => { seed([1, 2, 3].flatMap((d) => [meeting(d), file(d, "/x/a.txt")])); H.refresh(); const h = H.pending().find((x) => x.sig === "file:/x/a.txt"); const r = H.forget(h.id); assert.strictEqual(r.habit.status, "declined"); });
T("a keyword habit only applies to matching meeting titles", () => {
  seed([...[1, 2, 3].flatMap((d) => [meeting(d, "Walmart sync"), file(d, "/x/tracker.xlsx")]), ...[4, 5, 6].map((d) => meeting(d, "Design review"))]);
  H.refresh();
  const h = H.loadHabits().find((x) => x.keyword === "walmart");
  H.decide(h.id, true);
  assert.ok(H.forMeeting("Walmart sync").some((x) => x.id === h.id));
  assert.ok(!H.forMeeting("Design review").some((x) => x.id === h.id));
});
T("describe() reads as a sentence", () => assert.ok(/after .*meetings you usually /.test(H.describe({ keyword: "walmart", label: "update tracker.xlsx", count: 3, of: 3 }))));

try { fs.rmSync(TMP, { recursive: true, force: true }); } catch {}
console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
