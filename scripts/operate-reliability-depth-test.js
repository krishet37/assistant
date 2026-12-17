// DEPTH battery for desktop/operateReliability — 18 adversarial scenarios. The
// trust layer over GUI automation: verifyPresent (did the action actually land?),
// withVerify (run then verify end-state), withRetry (survive a flaky op), and
// planPreview (dry-run, touch nothing). `perceive`/op injected -> no UIA, no real
// windows. No model.
const assert = require("assert");
const OR = require("../src/desktop/operateReliability");

let pass = 0, fail = 0;
const seq = [];
const A = (name, fn) => seq.push([name, fn]);
const tree = (names) => async () => ({ elements: names.map((n) => ({ name: n })) });

// ── verifyPresent ────────────────────────────────────────────────────────────
A("all expected elements present -> ok", async () => { const r = await OR.verifyPresent("W", ["Save", "Cancel"], { perceive: tree(["Save", "Cancel", "Help"]) }); assert.ok(r.ok && r.missing.length === 0); });
A("a missing element is reported, not ok", async () => { const r = await OR.verifyPresent("W", ["Save", "Submit"], { perceive: tree(["Save", "Cancel"]) }); assert.ok(!r.ok && r.missing.includes("Submit")); });
A("matching is case-insensitive", async () => { const r = await OR.verifyPresent("W", ["save"], { perceive: tree(["SAVE"]) }); assert.ok(r.ok); });
A("a value (not just a name) can satisfy an expect", async () => { const r = await OR.verifyPresent("W", ["hello"], { perceive: async () => ({ elements: [{ name: "field", value: "hello world" }] }) }); assert.ok(r.ok); });
A("a perceive error fails closed with everything missing", async () => { const r = await OR.verifyPresent("W", ["Save"], { perceive: async () => ({ error: "no such window" }) }); assert.ok(!r.ok && r.missing.includes("Save")); });
A("no expectations trivially passes", async () => { const r = await OR.verifyPresent("W", [], { perceive: tree([]) }); assert.ok(r.ok); });
A("found list reports what matched", async () => { const r = await OR.verifyPresent("W", ["Save", "X"], { perceive: tree(["Save"]) }); assert.deepStrictEqual(r.found, ["Save"]); });

// ── withVerify ───────────────────────────────────────────────────────────────
A("a failed op short-circuits (verified:false)", async () => { const r = await OR.withVerify(async () => ({ ok: false }), { window: "W", expects: ["Save"], perceive: tree(["Save"]) }); assert.ok(r.ok === false && r.verified === false); });
A("no expects means verified:null (ran, nothing to check)", async () => { const r = await OR.withVerify(async () => ({ ok: true }), { window: "W", expects: [] }); assert.strictEqual(r.verified, null); });
A("a met expectation verifies true", async () => { const r = await OR.withVerify(async () => ({ ok: true }), { window: "W", expects: ["Done"], perceive: tree(["Done"]) }); assert.strictEqual(r.verified, true); });
A("a missed expectation verifies false with the missing list", async () => { const r = await OR.withVerify(async () => ({ ok: true }), { window: "W", expects: ["Done"], perceive: tree(["Nope"]) }); assert.ok(r.verified === false && r.verifyMissing.includes("Done")); });

// ── withRetry ────────────────────────────────────────────────────────────────
A("success on the first try -> attempts 1", async () => { const r = await OR.withRetry(async () => ({ ok: true })); assert.strictEqual(r.attempts, 1); });
A("retries a flaky op until it succeeds", async () => { let n = 0; const r = await OR.withRetry(async () => ({ ok: ++n >= 3 }), { max: 5 }); assert.ok(r.ok && r.attempts === 3); });
A("gives up after max and marks exhausted", async () => { const r = await OR.withRetry(async () => ({ ok: false }), { max: 2 }); assert.ok(r.exhausted && r.attempts === 3); });
A("onRetry is called before each retry", async () => { const calls = []; await OR.withRetry(async () => ({ ok: false }), { max: 2, onRetry: (a) => calls.push(a) }); assert.deepStrictEqual(calls, [1, 2]); });
A("a custom shouldRetry governs stopping", async () => { let n = 0; const r = await OR.withRetry(async () => ({ code: ++n }), { max: 5, shouldRetry: (res) => res.code < 2 }); assert.strictEqual(r.code, 2); });

// ── planPreview (dry-run, no execution) ──────────────────────────────────────
A("planPreview classifies a goal and touches nothing", async () => { const p = OR.planPreview("free up some RAM"); assert.ok(p.wouldDo && /Nothing done yet/.test(p.note)); });
A("planPreview echoes the goal and a kind", async () => { const p = OR.planPreview("close Spotify"); assert.ok(p.goal === "close Spotify" && typeof p.kind === "string"); });

(async () => { for (const [n, fn] of seq) { try { await fn(); pass++; } catch (e) { fail++; console.log("FAIL ", n, "\n      ", String((e && e.message) || e).split("\n")[0]); } } console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0); })();
