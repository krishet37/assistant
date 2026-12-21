// DEPTH battery for meetingSeries (NEW feature) — 22 adversarial scenarios. Across a
// recurring meeting it must group occurrences by title (ignoring dates/issue numbers),
// detect an action item that CARRIES OVER (still open across >=2 meetings), flag
// SLIPPAGE when its due date is pushed later, compute cadence, and NOT flag an item
// that got resolved in the latest meeting. Deterministic, reuses records.similar. No model.
const assert = require("assert");
process.env.FRIDAY_ME_NAME = "Alex";
const MS = require("../src/work/meetingSeries");
const mtg = (title, date, actionItems) => ({ title, date, analysis: { title, actionItems } });

let pass = 0, fail = 0;
const T = (name, fn) => { try { fn(); pass++; } catch (e) { fail++; console.log("FAIL ", name, "\n      ", String((e && e.message) || e).split("\n")[0]); } };

// ── seriesKey ────────────────────────────────────────────────────────────────
T("series key drops a trailing ISO date", () => assert.strictEqual(MS.seriesKey("Weekly Standup 2026-12-17"), "weekly standup"));
T("series key drops an issue/number suffix", () => assert.strictEqual(MS.seriesKey("Standup #12"), "standup"));
T("two differently-dated occurrences share a key", () => assert.strictEqual(MS.seriesKey("Ops Sync - 2026-12-10"), MS.seriesKey("Ops Sync - 2026-12-17")));
T("empty title → empty key", () => assert.strictEqual(MS.seriesKey(""), ""));

// ── groupSeries ──────────────────────────────────────────────────────────────
T("meetings with the same title group into one series", () => { const g = MS.groupSeries([mtg("Standup", "2026-12-10", []), mtg("Standup", "2026-12-17", [])]); assert.strictEqual(g.length, 1); assert.strictEqual(g[0].count, 2); });
T("a one-off meeting is not a series", () => assert.strictEqual(MS.groupSeries([mtg("Board Review", "2026-12-10", [])]).length, 0));
T("meetings in a series are sorted oldest-first", () => { const g = MS.groupSeries([mtg("Sync", "2026-12-17", []), mtg("Sync", "2026-12-10", [])]); assert.strictEqual(g[0].meetings[0].date, "2026-12-10"); });
T("the series keeps the most recent title wording", () => { const g = MS.groupSeries([mtg("standup", "2026-12-10", []), mtg("Standup #13", "2026-12-17", [])]); assert.strictEqual(g[0].title, "Standup #13"); });
T("distinct meetings stay in separate series", () => assert.strictEqual(MS.groupSeries([mtg("Standup", "2026-12-10", []), mtg("Standup", "2026-12-17", []), mtg("Design Review", "2026-12-11", []), mtg("Design Review", "2026-12-18", [])]).length, 2));

// ── carryover / slippage ─────────────────────────────────────────────────────
const series2 = MS.groupSeries([
  mtg("Standup", "2026-12-03", [{ what: "finalize the vendor contract", owner: "Morgan" }]),
  mtg("Standup", "2026-12-10", [{ what: "finalize the vendor contract", owner: "Morgan", due: "2026-12-12" }]),
  mtg("Standup", "2026-12-17", [{ what: "finalize vendor contract", owner: "Morgan", due: "2026-12-20" }]),
])[0];
T("an item open across 3 meetings is a carryover", () => { const c = MS.carryover(series2); assert.ok(c.some((x) => /vendor contract/.test(x.what) && x.times === 3)); });
T("carryover records first-seen and last-seen dates", () => { const c = MS.carryover(series2)[0]; assert.strictEqual(c.firstSeen, "2026-12-03"); assert.strictEqual(c.lastSeen, "2026-12-17"); });
T("a slipped due date is flagged with from→to", () => { const c = MS.carryover(series2).find((x) => x.slipped); assert.strictEqual(c.dueFrom, "2026-12-12"); assert.strictEqual(c.dueTo, "2026-12-20"); });
T("the owner is carried through", () => assert.strictEqual(MS.carryover(series2)[0].owner, "Morgan"));
T("an item resolved in the LATEST meeting is NOT a carryover", () => { const s = MS.groupSeries([mtg("Sync", "2026-12-10", [{ what: "ship the build" }]), mtg("Sync", "2026-12-17", [{ what: "ship the build", done: true }])])[0]; assert.strictEqual(MS.carryover(s).length, 0); });
T("an item that appears only once is not a carryover", () => { const s = MS.groupSeries([mtg("Sync", "2026-12-10", [{ what: "one-off task" }]), mtg("Sync", "2026-12-17", [{ what: "different thing" }])])[0]; assert.strictEqual(MS.carryover(s).length, 0); });
T("a carryover with a stable due date is not marked slipped", () => { const s = MS.groupSeries([mtg("Sync", "2026-12-10", [{ what: "write the spec", due: "2026-12-30" }]), mtg("Sync", "2026-12-17", [{ what: "write the spec", due: "2026-12-30" }])])[0]; assert.strictEqual(MS.carryover(s)[0].slipped, false); });
T("two tasks with different numbers are not merged (invoice 4471 ≠ 4472)", () => { const s = MS.groupSeries([mtg("Sync", "2026-12-10", [{ what: "pay invoice 4471" }]), mtg("Sync", "2026-12-17", [{ what: "pay invoice 4472" }])])[0]; assert.strictEqual(MS.carryover(s).length, 0); });

// ── cadence ──────────────────────────────────────────────────────────────────
T("weekly cadence is ~7 days", () => { const s = MS.groupSeries([mtg("Sync", "2026-12-03", []), mtg("Sync", "2026-12-10", []), mtg("Sync", "2026-12-17", [])])[0]; assert.strictEqual(MS.cadenceDays(s), 7); });

// ── digest / render ──────────────────────────────────────────────────────────
T("digest surfaces only series that have carryover", () => { const d = MS.digest([mtg("Standup", "2026-12-10", [{ what: "finalize the vendor contract" }]), mtg("Standup", "2026-12-17", [{ what: "finalize vendor contract" }]), mtg("Clean", "2026-12-10", [{ what: "done thing", done: true }]), mtg("Clean", "2026-12-17", [{ what: "done thing", done: true }])]); assert.ok(d.length === 1 && /standup/i.test(d[0].title)); });
T("digest is empty when nothing is slipping", () => assert.deepStrictEqual(MS.digest([mtg("Sync", "2026-12-10", []), mtg("Sync", "2026-12-17", [])]), []));
T("render names the series and the slipped due dates", () => { const d = MS.digest([mtg("Standup", "2026-12-10", [{ what: "finalize the vendor contract", due: "2026-12-12" }]), mtg("Standup", "2026-12-17", [{ what: "finalize vendor contract", due: "2026-12-20" }])]); const txt = MS.render(d); assert.ok(/Standup/.test(txt) && /2026-12-12 → 2026-12-20/.test(txt)); });
T("render on an empty digest is reassuring, not blank", () => assert.ok(/keeping up/.test(MS.render([]))));

console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
