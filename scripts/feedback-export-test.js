// Feedback export: a meeting + its corrected items -> an eval case.
const assert = require("assert");
const FE = require("../src/work/feedbackExport");

let pass = 0, fail = 0;
const T = (name, fn) => { try { fn(); pass++; } catch (e) { fail++; console.log("FAIL ", name, "\n      ", String((e && e.message) || e).split("\n")[0]); } };

const record = { date: "2026-12-14", title: "Pricing sync", transcript: "…the transcript…" };
const fus = [
  { kind: "action", direction: "mine", what: "send the deck", who: "Dana", due: "2026-12-20T00:00:00" },
  { kind: "action", direction: "theirs", what: "the invoice", owner: "Morgan" },
  { kind: "notify", direction: "mine", what: "Inform Legal: x" },
  { kind: "action", direction: "mine", what: "deleted one", status: "deleted" },
];

T("maps my items to owner 'me' and slices the date", () => {
  const c = FE.toEvalCase(record, fus);
  const deck = c.expected.find((e) => e.what === "send the deck");
  assert.ok(deck && deck.owner === "me" && deck.due === "2026-12-20");
});

T("keeps the other party's name for owed-to-you items", () => {
  const c = FE.toEvalCase(record, fus);
  assert.ok(c.expected.some((e) => e.what === "the invoice" && e.owner === "Morgan"));
});

T("excludes notifications and deleted items", () => {
  const c = FE.toEvalCase(record, fus);
  assert.ok(!c.expected.some((e) => /Inform Legal/.test(e.what)));
  assert.ok(!c.expected.some((e) => e.what === "deleted one"));
  assert.strictEqual(c.expected.length, 2);
});

T("carries the transcript and date for the harness", () => {
  const c = FE.toEvalCase(record, fus);
  assert.strictEqual(c.transcript, "…the transcript…");
  assert.strictEqual(c.today, "2026-12-14");
});

console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
