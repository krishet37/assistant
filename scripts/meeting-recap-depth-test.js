// DEPTH battery for meetingRecap — 22 adversarial scenarios: direction→sides
// mapping (mine/theirs/others/unassigned, both ledger shapes), per-person grouping
// (theyOwe/iOwe/involves, deleted skipped, split owners), and per-person drafts
// (unnamed blocked, missing address, due formatting, done marker, sorting). No model.
const assert = require("assert");
const MR = require("../src/work/meetingRecap");

const fu = (o) => ({ what: "do the thing", status: "open", ...o });
let pass = 0, fail = 0;
const T = (name, fn) => { try { fn(); pass++; } catch (e) { fail++; console.log("FAIL ", name, "\n      ", String((e && e.message) || e).split("\n")[0]); } };

// ── sides ──────────────────────────────────────────────────────────────────
T("mine → I owe, owedTo the counterpart", () => assert.deepStrictEqual(MR.sides(fu({ direction: "mine", counterpart: "Priya" })), { owners: ["me"], owedTo: "Priya" }));
T("theirs → they owe me", () => assert.deepStrictEqual(MR.sides(fu({ direction: "theirs", owner: "Rahul" })), { owners: ["Rahul"], owedTo: "me" }));
T("others → owners owe a third party", () => assert.deepStrictEqual(MR.sides(fu({ direction: "others", owner: "Rahul", counterpart: "Deepa" })), { owners: ["Rahul"], owedTo: "Deepa" }));
T("unassigned → no owners", () => assert.deepStrictEqual(MR.sides(fu({ direction: "unassigned", who: "Priya" })).owners, []));
T("mine with counterpart 'me' falls back to who", () => assert.strictEqual(MR.sides(fu({ direction: "mine", counterpart: "me", who: "Priya" })).owedTo, "Priya"));
T("theirs splits multiple owners", () => assert.deepStrictEqual(MR.sides(fu({ direction: "theirs", owner: "Amit & Priya" })).owners.sort(), ["Amit", "Priya"]));

// ── byPerson ───────────────────────────────────────────────────────────────
T("theirs lands in that person's theyOwe", () => { const m = MR.byPerson([fu({ direction: "theirs", owner: "Rahul", what: "send report" })]); assert.strictEqual(m.get("Rahul").theyOwe.length, 1); });
T("mine lands in the counterpart's iOwe", () => { const m = MR.byPerson([fu({ direction: "mine", counterpart: "Priya", what: "send deck" })]); assert.strictEqual(m.get("Priya").iOwe.length, 1); });
T("others lands in involves", () => { const m = MR.byPerson([fu({ direction: "others", owner: "Rahul", counterpart: "Deepa", what: "x" })]); assert.ok(m.get("Rahul").involves.length === 1 && m.get("Deepa").involves.length === 1); });
T("deleted follow-ups are skipped", () => { const m = MR.byPerson([fu({ direction: "theirs", owner: "Rahul", status: "deleted" })]); assert.strictEqual(m.size, 0); });
T("split owners each get the item", () => { const m = MR.byPerson([fu({ direction: "theirs", owner: "Amit, Priya", what: "x" })]); assert.ok(m.get("Amit").theyOwe.length === 1 && m.get("Priya").theyOwe.length === 1); });

// ── drafts ─────────────────────────────────────────────────────────────────
const D = (fus, opts) => MR.drafts(fus, { meName: "Madhav", title: "Launch sync", date: "14 Dec", ...opts });
T("draft for someone who owes me has a 'From you' section", () => { const d = D([fu({ direction: "theirs", owner: "Rahul", what: "send report" })]); assert.ok(/From you:/.test(d[0].body) && /send report/.test(d[0].body)); });
T("draft for someone I owe has a 'From me' section", () => { const d = D([fu({ direction: "mine", counterpart: "Priya", what: "send deck" })]); assert.ok(/From me:/.test(d.find((x) => x.name === "Priya").body)); });
T("unnamed Speaker is blocked, not drafted", () => { const d = D([fu({ direction: "theirs", owner: "Speaker B", what: "x" })]); assert.ok(d[0].blocked && /who is Speaker B/i.test(d[0].blocked)); });
T("no address lookup → missingAddress flagged", () => { const d = D([fu({ direction: "theirs", owner: "Rahul", what: "x" })]); assert.strictEqual(d[0].missingAddress, true); });
T("lookup provides an address → 'to' set, no missingAddress", () => { const d = D([fu({ direction: "theirs", owner: "Rahul", what: "x" })], { lookup: () => "rahul@x.com" }); assert.ok(d[0].to === "rahul@x.com" && !d[0].missingAddress); });
T("subject names the meeting", () => { const d = D([fu({ direction: "theirs", owner: "Rahul", what: "x" })]); assert.ok(/Launch sync/.test(d[0].subject)); });
T("due date is formatted in the line", () => { const d = D([fu({ direction: "theirs", owner: "Rahul", what: "send report", due: "2026-12-18" })]); assert.ok(/by .*Dec/.test(d[0].body)); });
T("done items are marked (done)", () => { const d = D([fu({ direction: "theirs", owner: "Rahul", what: "send report", status: "done" })]); assert.ok(/\(done\)/.test(d[0].body)); });
T("blocked drafts sort last", () => { const d = D([fu({ direction: "theirs", owner: "Speaker B" }), fu({ direction: "theirs", owner: "Rahul", what: "x" })]); assert.ok(!d[0].blocked && d[d.length - 1].blocked); });
T("greeting + signature use first names", () => { const d = D([fu({ direction: "theirs", owner: "Rahul Verma", what: "x" })]); assert.ok(/^Hi Rahul,/m.test(d[0].body) && /Madhav\s*$/.test(d[0].body)); });
T("empty follow-ups → no drafts", () => assert.deepStrictEqual(D([]), []));

console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
