// The eval scorer: precision/recall + owner/date accuracy against gold items.
const assert = require("assert");
const E = require("../src/work/evalExtraction");

let pass = 0, fail = 0;
const T = (name, fn) => { try { fn(); pass++; } catch (e) { fail++; console.log("FAIL ", name, "\n      ", String((e && e.message) || e).split("\n")[0]); } };

T("perfect extraction scores 1.0 across the board", () => {
  const gold = [{ what: "send the pricing deck", owner: "me", due: "2026-12-20" }, { what: "book the venue", owner: "Dana", due: "2026-12-18" }];
  const got = [{ what: "send the pricing deck", owner: "me", due: "2026-12-20" }, { what: "book the venue", owner: "Dana Shah", due: "2026-12-18" }];
  const s = E.score(gold, got);
  assert.strictEqual(s.precision, 1);
  assert.strictEqual(s.recall, 1);
  assert.strictEqual(s.ownerAccuracy, 1); // first-name match counts
  assert.strictEqual(s.dateAccuracy, 1);
});

T("a missed item lowers recall; a hallucinated extra lowers precision", () => {
  const gold = [{ what: "send the pricing deck" }, { what: "book the venue" }];
  const got = [{ what: "send the pricing deck" }, { what: "migrate the database" }];
  const s = E.score(gold, got);
  assert.strictEqual(s.recall, 0.5);
  assert.strictEqual(s.precision, 0.5);
  assert.deepStrictEqual(s.misses, ["book the venue"]);
  assert.deepStrictEqual(s.extra, ["migrate the database"]);
});

T("a wrong owner is counted against owner-accuracy", () => {
  const s = E.score([{ what: "send the deck", owner: "Priya" }], [{ what: "send the deck", owner: "Rahul" }]);
  assert.strictEqual(s.ownerAccuracy, 0);
  assert.strictEqual(s.matched, 1);
});

T("a wrong date is counted against date-accuracy", () => {
  const s = E.score([{ what: "send the deck", due: "2026-12-20" }], [{ what: "send the deck", due: "2026-12-22" }]);
  assert.strictEqual(s.dateAccuracy, 0);
});

T("aggregate averages per-case scores", () => {
  const a = E.aggregate([{ precision: 1, recall: 1, f1: 1, ownerAccuracy: 1, dateAccuracy: 1 }, { precision: 0.5, recall: 0.5, f1: 0.5, ownerAccuracy: 0, dateAccuracy: 1 }]);
  assert.strictEqual(a.cases, 2);
  assert.strictEqual(a.precision, 0.75);
  assert.strictEqual(a.ownerAccuracy, 0.5);
});

console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
