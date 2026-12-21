// Mail → ledger: heuristic commitment/request extraction from email bodies.
const assert = require("assert");
const MA = require("../src/work/mailActions");

let pass = 0, fail = 0;
const T = (name, fn) => { try { fn(); pass++; } catch (e) { fail++; console.log("FAIL ", name, "\n      ", String((e && e.message) || e).split("\n")[0]); } };
const one = (text, opts) => MA.extract(text, opts)[0];

// ── direction logic ─────────────────────────────────────────────────────────
T("my promise in a sent mail → you owe (mine)", () => {
  const it = one("Hi Dana, I'll send the revised pricing deck by Friday.", { fromMe: true, other: "Dana" });
  assert.ok(it && it.direction === "mine" && it.who === "Dana");
});
T("their promise in an inbox mail → owed to you (theirs)", () => {
  const it = one("Hi, I will share the signed contract tomorrow.", { toMe: true, other: "Morgan" });
  assert.ok(it && it.direction === "theirs" && it.who === "Morgan");
});
T("a request in a mail TO me → you owe (mine)", () => {
  const it = one("Could you please send me the Q3 numbers?", { toMe: true, other: "Priya" });
  assert.ok(it && it.direction === "mine" && it.who === "Priya");
});
T("a request I sent to them → owed to you (theirs)", () => {
  const it = one("Can you share the deck with me by Monday?", { fromMe: true, other: "Rahul" });
  assert.ok(it && it.direction === "theirs" && it.who === "Rahul");
});

// ── dates + noise ───────────────────────────────────────────────────────────
T("a stated deadline is parsed", () => {
  const it = one("I'll send the report by 20 December.", { fromMe: true, other: "Dana" });
  assert.ok(it && (it.due || it.timeline));
});
T("a plain sentence with no commitment is ignored", () => {
  assert.strictEqual(MA.extract("Thanks for the update, looks good.", { toMe: true, other: "Dana" }).length, 0);
});
T("the same commitment isn't emitted twice", () => {
  const items = MA.extract("I'll send the deck.\nI'll send the deck.", { fromMe: true, other: "Dana" });
  assert.strictEqual(items.length, 1);
});

// ── scanning a whole cache ──────────────────────────────────────────────────
T("scan reads inbox (to me) and sent (from me)", () => {
  const cache = {
    inbox: [{ subject: "Numbers", fromName: "Priya", body: "Can you send me the Q3 numbers by Friday?", at: "2026-12-10" }],
    sent: [{ subject: "Deck", to: [{ name: "Dana", email: "dana@x.org" }], body: "I'll share the deck tomorrow.", at: "2026-12-11" }],
  };
  const items = MA.scan(cache, { isMe: () => false });
  assert.ok(items.some((x) => x.direction === "mine" && /Q3 numbers/.test(x.what)));
  assert.ok(items.some((x) => x.direction === "mine" && /share the deck/.test(x.what) && x.who === "Dana"));
});

console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
