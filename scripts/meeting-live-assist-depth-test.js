// DEPTH battery for meetingLiveAssist — 18 adversarial scenarios. The during-meeting
// companion: pull salient names/terms from streaming text and surface a cue only
// when the life-log has past context — never twice. lookup()/listen() are injected,
// so the term-extraction + de-dup + loop logic is tested with no mic and no index.
const assert = require("assert");
const LA = require("../src/work/meetingLiveAssist");

let pass = 0, fail = 0;
const seq = [];
const A = (name, fn) => seq.push([name, fn]);

// ── extractTerms ─────────────────────────────────────────────────────────────
A("extracts a capitalized name run", () => assert.deepStrictEqual(LA.extractTerms("We met Priya Sharma yesterday"), ["Priya Sharma"]));
A("extracts an org/product token", () => assert.ok(LA.extractTerms("discussed the Acme deal").includes("Acme")));
A("skips sentence-start stopwords", () => assert.deepStrictEqual(LA.extractTerms("The Monday review was fine"), []));
A("skips weekday/month words", () => { const t = LA.extractTerms("meeting Friday in December"); assert.ok(!t.includes("Friday") && !t.includes("December")); });
A("dedups repeated terms", () => assert.deepStrictEqual(LA.extractTerms("Acme and Acme again"), ["Acme"]));
A("ignores lowercase words", () => assert.deepStrictEqual(LA.extractTerms("just some lowercase words"), []));
A("ignores 2-letter capitals (needs 3+)", () => assert.ok(!LA.extractTerms("Hi AI folks").includes("AI")));
A("caps a run at three words", () => { const t = LA.extractTerms("the New York City Council met"); assert.ok(t.some((x) => x === "New York City")); });

// ── assist ───────────────────────────────────────────────────────────────────
A("emits a cue for a term with past context", async () => { const r = await LA.assist("about Acme billing", { lookup: async () => [{ kind: "meeting", title: "Acme sync" }] }); assert.ok(r.cues.some((c) => c.term === "Acme")); });
A("emits no cue for a term with no context", async () => { const r = await LA.assist("about Acme", { lookup: async () => [] }); assert.strictEqual(r.cues.length, 0); });
A("accepts a {results:[...]} lookup shape", async () => { const r = await LA.assist("about Acme", { lookup: async () => ({ results: [{ kind: "file", title: "x" }] }) }); assert.strictEqual(r.cues.length, 1); });
A("never emits the same term twice (shared seen)", async () => { const seen = new Set(); const look = async () => [{ kind: "meeting", title: "t" }]; await LA.assist("Acme here", { lookup: look, seen }); const r2 = await LA.assist("Acme again", { lookup: look, seen }); assert.strictEqual(r2.cues.length, 0); });
A("respects the max number of lookups", async () => { let calls = 0; const r = await LA.assist("Acme Beta Gamma Delta", { lookup: async () => { calls++; return [{ kind: "x", title: "t" }]; }, max: 2 }); assert.strictEqual(calls, 2); assert.strictEqual(r.cues.length, 2); });
A("a throwing lookup is swallowed (no cue, no crash)", async () => { const r = await LA.assist("Acme", { lookup: async () => { throw new Error("no index"); } }); assert.deepStrictEqual(r.cues, []); });
A("a cue carries up to three hit titles", async () => { const r = await LA.assist("Acme", { lookup: async () => [1, 2, 3, 4].map((n) => ({ kind: "meeting", title: "m" + n })) }); assert.strictEqual(r.cues[0].hits.length, 3); });

// ── createLiveAssist ─────────────────────────────────────────────────────────
A("createLiveAssist needs listen() and lookup()", () => assert.throws(() => LA.createLiveAssist({ lookup: async () => [] }), /listen\(\) and lookup\(\)/));
A("run loops over listen, emits cues, stops on end-of-stream", async () => {
  const heard = [{ text: "met Acme today" }, { ok: false }];
  let i = 0; const cues = [];
  const la = LA.createLiveAssist({ listen: async () => heard[i++], lookup: async () => [{ kind: "meeting", title: "Acme sync" }], onCue: (c) => cues.push(c) });
  const r = await la.run({ maxSeconds: 600 });
  assert.ok(r.stopped && cues.some((c) => c.term === "Acme"));
});
A("stop() halts a running assist", () => { const la = LA.createLiveAssist({ listen: async () => ({ ok: false }), lookup: async () => [] }); la.stop(); assert.strictEqual(la.isRunning(), false); });

(async () => { for (const [n, fn] of seq) { try { await fn(); pass++; } catch (e) { fail++; console.log("FAIL ", n, "\n      ", String((e && e.message) || e).split("\n")[0]); } } console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0); })();
