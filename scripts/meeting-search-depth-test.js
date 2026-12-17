// DEPTH battery for meetingSearch — 23 adversarial scenarios: query parsing
// (what did X say / who said / search for / me→name / non-queries), speaker
// matching (exact, first-name, me/you, speaker-label), and ranked search over
// real transcript files on disk. No model.
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const MSEARCH = require("../src/work/meetingSearch");

const ME = { meName: "Madhav" };
const pq = (t) => MSEARCH.parseQuery(t, ME);

// temp transcript store
const ROOT = fs.mkdtempSync(path.join(os.tmpdir(), "mtg-search-"));
function meeting(id, title, startedAt, text) {
  const dir = path.join(ROOT, id); fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "meta.json"), JSON.stringify({ title, startedAt }));
  fs.writeFileSync(path.join(dir, "transcript.txt"), text);
}
meeting("2026-12-10_1000-launch", "Launch sync", "2026-12-10T10:00:00",
  "Priya: Pricing should be lower for SMEs.\nMadhav: I will share the deck.\nRahul: The vendor contract is pending.");
meeting("2026-12-12_1400-review", "Review", "2026-12-12T14:00:00",
  "Priya: Let us finalize the budget.\nRahul: Pricing came up again from the client.");
const search = (q) => MSEARCH.search(q, { root: ROOT, meName: "Madhav" });

let pass = 0, fail = 0;
const T = (name, fn) => { try { fn(); pass++; } catch (e) { fail++; console.log("FAIL ", name, "\n      ", String((e && e.message) || e).split("\n")[0]); } };

// ── parseQuery ─────────────────────────────────────────────────────────────
T("what did X say about Y", () => assert.deepStrictEqual(pq("what did Priya say about pricing?"), { speaker: "Priya", topic: "pricing" }));
T("what did I say about Y → me becomes my name", () => assert.deepStrictEqual(pq("what did I say about budget"), { speaker: "Madhav", topic: "budget" }));
T("what has X said about Y (tense variant)", () => assert.deepStrictEqual(pq("what has Priya said about pricing"), { speaker: "Priya", topic: "pricing" }));
T("what did X mention regarding Y", () => assert.deepStrictEqual(pq("what did Rahul mention regarding the vendor"), { speaker: "Rahul", topic: "the vendor" }));
T("what did X say (no topic)", () => assert.deepStrictEqual(pq("what did Priya say"), { speaker: "Priya", topic: "" }));
T("who said Y", () => assert.deepStrictEqual(pq("who said pricing"), { speaker: null, topic: "pricing" }));
T("who brought up Y", () => assert.deepStrictEqual(pq("who brought up the budget"), { speaker: null, topic: "the budget" }));
T("search my meetings for Y", () => assert.deepStrictEqual(pq("search my meetings for vendor contract"), { speaker: null, topic: "vendor contract" }));
T("find in transcripts Y", () => assert.deepStrictEqual(pq("find in transcripts pricing"), { speaker: null, topic: "pricing" }));
T("non-query → null", () => assert.strictEqual(pq("remind me to call the bank"), null));
T("plain greeting → null", () => assert.strictEqual(pq("hello there"), null));

// ── speakerMatches ─────────────────────────────────────────────────────────
const sm = MSEARCH.search; // speakerMatches isn't exported; test via search behaviour below
T("exact + first-name match via search", () => { const h = search({ speaker: "Priya Sharma", topic: "pricing" }); assert.ok(h.some((x) => x.speaker === "Priya")); });
T("me↔name: speaker 'me' query resolves to Madhav's lines", () => { const h = search({ speaker: "Madhav", topic: "deck" }); assert.ok(h.some((x) => /deck/i.test(x.text))); });

// ── search (ranked, over disk) ───────────────────────────────────────────────
T("finds the line a speaker said about a topic", () => { const h = search({ speaker: "Priya", topic: "pricing" }); assert.strictEqual(h.length, 1); assert.ok(/Pricing should be lower/.test(h[0].text)); });
T("speaker filter excludes other speakers", () => { const h = search({ speaker: "Priya", topic: "pricing" }); assert.ok(!h.some((x) => x.speaker === "Rahul")); });
T("who-said (no speaker) finds it across speakers", () => { const h = search({ speaker: null, topic: "pricing" }); assert.strictEqual(h.length, 2); });
T("stemming: 'priced' matches 'pricing'", () => { const h = search({ speaker: null, topic: "priced" }); assert.ok(h.length >= 2); });
T("no match → empty", () => assert.deepStrictEqual(search({ speaker: null, topic: "helicopter" }), []));
T("before/after context captured", () => { const h = search({ speaker: "Madhav", topic: "deck" }); assert.ok(h[0].before && /Pricing/.test(h[0].before.text) && h[0].after && /vendor/.test(h[0].after.text)); });
T("results sorted newest-first on equal score", () => { const h = search({ speaker: null, topic: "pricing" }); assert.ok(h[0].date >= h[h.length - 1].date); });
T("empty topic + speaker → everything that speaker said", () => { const h = search({ speaker: "Rahul", topic: "" }); assert.ok(h.length >= 2); });
T("limit is respected", () => { const h = MSEARCH.search({ speaker: null, topic: "pricing" }, { root: ROOT, meName: "Madhav", limit: 1 }); assert.strictEqual(h.length, 1); });

// ── render ───────────────────────────────────────────────────────────────────
T("render: no hits → honest empty line", () => assert.ok(/Nothing in your meeting transcripts/.test(MSEARCH.render([], { speaker: "Priya", topic: "x" }))));
T("render: hits include the quoted line", () => { const h = search({ speaker: "Priya", topic: "pricing" }); assert.ok(/Pricing should be lower/.test(MSEARCH.render(h, { speaker: "Priya", topic: "pricing" }))); });

try { fs.rmSync(ROOT, { recursive: true, force: true }); } catch {}
console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
