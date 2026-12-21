// Priority ranking: a single ordered "do these first" list across open
// follow-ups. Urgency (overdue > today > soon > later > undated) dominates;
// within a tier, direction (you owe > decide > chase), who it's owed to (VIPs),
// project weight, and age nudge the order. Pure + deterministic.
const assert = require("assert");
const P = require("../src/work/priority");

const TODAY = "2026-12-14";
let pass = 0, fail = 0;
const T = (name, fn) => { try { fn(); pass++; } catch (e) { fail++; console.log("FAIL ", name, "\n      ", String((e && e.message) || e).split("\n")[0]); } };

// a minimal open follow-up (as records.listFollowUps yields)
const fu = (o = {}) => ({ id: o.id || "fu_" + Math.random().toString(36).slice(2, 7), status: "open", direction: "mine", what: "do a thing", who: null, owner: "me", counterpart: null, workspace: "acme-program", due: null, dueEnd: null, timelineKind: null, daysOpen: 0, ...o });

const names = (list) => list.map((x) => x.what);

// ── urgency ordering ─────────────────────────────────────────────────────────
T("overdue > today > soon > later > undated", () => {
  const items = [
    fu({ what: "undated" }),
    fu({ what: "later", due: "2026-12-30" }),
    fu({ what: "soon", due: "2026-12-17" }),
    fu({ what: "today", due: TODAY }),
    fu({ what: "overdue", due: "2026-12-10" }),
  ];
  assert.deepStrictEqual(names(P.rank(items, { today: TODAY })), ["overdue", "today", "soon", "later", "undated"]);
});

T("more-overdue outranks less-overdue", () => {
  const items = [fu({ what: "3d", due: "2026-12-11" }), fu({ what: "10d", due: "2026-12-04" })];
  assert.deepStrictEqual(names(P.rank(items, { today: TODAY })), ["10d", "3d"]);
});

T("a date range counts overdue only once it has fully passed", () => {
  // starts in the past but still running today → not overdue
  const running = fu({ what: "running", due: "2026-12-12", dueEnd: TODAY });
  assert.strictEqual(P.scoreItem(running, { today: TODAY }).bucket, "today");
});

// ── direction within the same urgency tier ────────────────────────────────────
T("you-owe outranks chase outranks fyi(excluded) at equal urgency", () => {
  const items = [
    fu({ what: "chase", direction: "theirs", who: "Dana", owner: "Dana", due: TODAY }),
    fu({ what: "mine", direction: "mine", due: TODAY }),
    fu({ what: "decide", direction: "unassigned", due: TODAY }),
  ];
  assert.deepStrictEqual(names(P.rank(items, { today: TODAY })), ["mine", "decide", "chase"]);
});

T("FYI (others) items are excluded from the priority list", () => {
  const items = [fu({ what: "fyi", direction: "others", due: "2026-12-01" }), fu({ what: "mine", due: "2026-12-30" })];
  assert.deepStrictEqual(names(P.rank(items, { today: TODAY })), ["mine"]);
});

T("done / snoozed items never appear", () => {
  const items = [fu({ what: "done", status: "done", due: "2026-12-01" }), fu({ what: "open", due: "2026-12-30" })];
  assert.deepStrictEqual(names(P.rank(items, { today: TODAY })), ["open"]);
});

// ── who it's owed to (VIPs) and project weight ────────────────────────────────
T("an item for a VIP outranks a peer item at the same urgency", () => {
  const items = [fu({ what: "peer", who: "Dana", due: TODAY }), fu({ what: "boss", who: "Morgan", due: TODAY })];
  const out = names(P.rank(items, { today: TODAY, vips: ["Morgan"] }));
  assert.deepStrictEqual(out, ["boss", "peer"]);
});

T("VIP match is by first name and case-insensitive", () => {
  const f = fu({ who: "morgan hayes", due: TODAY });
  assert.ok(P.scoreItem(f, { today: TODAY, vips: ["Morgan"] }).factors.some((x) => /vip|for /i.test(x.label)));
});

T("a heavier project weight lifts its items within a tier", () => {
  const items = [fu({ what: "lowproj", workspace: "initiatives", due: TODAY }), fu({ what: "hiproj", workspace: "acme-program", due: TODAY })];
  const out = names(P.rank(items, { today: TODAY, projectWeights: { "acme-program": 80 } }));
  assert.deepStrictEqual(out, ["hiproj", "lowproj"]);
});

// ── urgency always dominates the nudges ───────────────────────────────────────
T("an overdue peer item still beats a VIP item due later", () => {
  const items = [fu({ what: "vip-later", who: "Morgan", due: "2026-12-30" }), fu({ what: "overdue-peer", due: "2026-12-10" })];
  const out = names(P.rank(items, { today: TODAY, vips: ["Morgan"] }));
  assert.deepStrictEqual(out, ["overdue-peer", "vip-later"]);
});

// ── explanation string ────────────────────────────────────────────────────────
T("each ranked item carries a human 'why'", () => {
  const [top] = P.rank([fu({ what: "x", due: "2026-12-10", direction: "mine" })], { today: TODAY });
  assert.ok(typeof top.why === "string" && /overdue/i.test(top.why) && /\bpriority\b|score/i.test(JSON.stringify(top)) !== undefined);
  assert.ok(typeof top.priority === "number" && top.priority > 0);
});

T("ongoing items sink to the bottom like undated", () => {
  const items = [fu({ what: "ongoing", timelineKind: "ongoing", due: "2026-12-10" }), fu({ what: "later", due: "2026-12-30" })];
  assert.deepStrictEqual(names(P.rank(items, { today: TODAY })), ["later", "ongoing"]);
});

// ── at-risk & blocker-aware (power upgrade) ─────────────────────────────────
T("a due-soon item that has sat open for a while is marked at risk and ranks higher", () => {
  const items = [fu({ what: "fresh", due: "2026-12-16", daysOpen: 0 }), fu({ what: "aged", due: "2026-12-16", daysOpen: 12 })];
  const out = P.rank(items, { today: TODAY });
  assert.deepStrictEqual(out.map((x) => x.what), ["aged", "fresh"]);
  assert.ok(out[0].factors.some((f) => /at risk/.test(f.label)));
});
T("a late item owed to you is flagged as blocking you", () => {
  const f = fu({ what: "their deck", direction: "theirs", who: "Dana", owner: "Dana", due: "2026-12-10" });
  const s = P.scoreItem(f, { today: TODAY });
  assert.ok(s.factors.some((x) => /blocking you/.test(x.label)));
});

console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
