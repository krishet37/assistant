// DEPTH battery for meetingStats — 26 adversarial scenarios: transcript parsing
// (continuations, timestamps, URLs), talk-share/turns/questions, and the hard one —
// "asked of YOU, unanswered" vs questions addressed to someone else. No model.
const assert = require("assert");
const MS = require("../src/work/meetingStats");

const ME = { meName: "Alex" };
const lines = (t) => MS.parseLines(t);
const un = (t) => MS.unanswered(MS.parseLines(t), ME).map((x) => x.question);
const st = (t) => MS.stats(MS.parseLines(t), ME);

let pass = 0, fail = 0;
const T = (name, fn) => { try { fn(); pass++; } catch (e) { fail++; console.log("FAIL ", name, "\n      ", String((e && e.message) || e).split("\n")[0]); } };

// ── parseLines ─────────────────────────────────────────────────────────────
T("basic two speakers", () => assert.deepStrictEqual(lines("Dana: Hello\nAlex: Hi"), [{ speaker: "Dana", text: "Hello" }, { speaker: "Alex", text: "Hi" }]));
T("continuation line merges into previous", () => assert.strictEqual(lines("Dana: Hello\nand welcome")[0].text, "Hello and welcome"));
T("orphan text before any speaker is dropped", () => assert.deepStrictEqual(lines("just some noise\nDana: Hi"), [{ speaker: "Dana", text: "Hi" }]));
T("timestamp is not a speaker", () => { const r = lines("12: some caption text\nDana: Hi"); assert.ok(!r.some((l) => l.speaker === "12")); });
T("URL is not a speaker", () => { const r = lines("https: //x.com note\nDana: Hi"); assert.ok(!r.some((l) => /https/.test(l.speaker))); });
T("multi-word speaker label kept", () => assert.strictEqual(lines("Speaker B: hello")[0].speaker, "Speaker B"));
T("whitespace trimmed", () => assert.deepStrictEqual(lines("  Dana :  Hi there  ".replace(" :", ":"))[0], { speaker: "Dana", text: "Hi there" }));
T("empty input → []", () => assert.deepStrictEqual(lines(""), []));

// ── stats ──────────────────────────────────────────────────────────────────
T("shares sum to ~100", () => { const s = st("Dana: one two three four\nAlex: five six"); assert.ok(Math.abs(s.people.reduce((a, p) => a + p.share, 0) - 100) <= 1); });
T("me / you / name all merge to meName", () => { const s = st("Me: a b\nYou: c d\nAlex: e f"); assert.strictEqual(s.people.length, 1); assert.strictEqual(s.people[0].speaker, "Alex"); });
T("turns: consecutive same speaker is one turn", () => { const s = st("Dana: a\nDana: b\nAlex: c"); assert.strictEqual(s.people.find((p) => p.speaker === "Dana").turns, 1); });
T("turns: alternating counts each", () => { const s = st("Dana: a\nAlex: b\nDana: c"); assert.strictEqual(s.people.find((p) => p.speaker === "Dana").turns, 2); });
T("question counted via ?", () => { const s = st("Dana: Are we done?"); assert.strictEqual(s.people[0].questions, 1); });
T("question counted via 'can you' without ?", () => { const s = st("Dana: can you send it later"); assert.strictEqual(s.people[0].questions, 1); });
T("totalWords correct", () => assert.strictEqual(st("Dana: one two\nAlex: three").totalWords, 3));
T("speakers count", () => assert.strictEqual(st("A: x\nB: y\nA: z").speakers, 2));
T("empty → no people, zero total", () => { const s = st(""); assert.deepStrictEqual([s.people.length, s.totalWords], [0, 0]); });
T("sorted by words desc", () => { const s = st("A: one\nB: one two three"); assert.strictEqual(s.people[0].speaker, "B"); });

// ── unanswered: asked of YOU, not answered ──────────────────────────────────
T("to-me question, never answered → listed", () => assert.ok(un("Dana: Alex, can you send the deck?\nDana: Anyway, moving on.").some((q) => /deck/.test(q))));
T("answered in my next turn → not listed", () => assert.deepStrictEqual(un("Dana: Alex, can you send the deck?\nAlex: Sure."), []));
T("ADDRESSED TO ANOTHER NAMED speaker → not my unanswered question", () => assert.deepStrictEqual(un("Morgan: Morning everyone.\nDana: Morgan, can you book the room?\nDana: Also the agenda."), [], "a 'Morgan, can you…' question is not asked of me even though it contains 'you'"));
T("answered later about the same topic → not listed", () => assert.deepStrictEqual(un("Dana: Alex, what about pricing?\nMorgan: hmm\nAlex: pricing is finalized."), []));
T("my name used + someone else spoke next → still listed", () => assert.ok(un("Morgan: Morning.\nDana: Alex, what's your view on pricing?\nMorgan: I think it's fine.").length >= 1));
T("question text is just the '?' clause", () => { const q = MS.unanswered(MS.parseLines("Dana: Thanks. Alex, will you own this?"), ME)[0]; assert.ok(/will you own this\?/.test(q.question) && !/Thanks/.test(q.question)); });
T("a statement to me is not an unanswered question", () => assert.deepStrictEqual(un("Dana: Alex, thanks for the update."), []));
T("my OWN question is not 'asked of me'", () => assert.deepStrictEqual(un("Alex: can you all confirm?"), []));

// ── render / analyse ─────────────────────────────────────────────────────────
T("analyse returns stats + unanswered + text", () => { const a = MS.analyse("Dana: Alex, can you send the deck?\nDana: ok", ME); assert.ok(a.stats && Array.isArray(a.unanswered) && typeof a.text === "string" && /Asked of you/.test(a.text)); });
T("singleSpeaker flag true when voices weren't separated", () => assert.strictEqual(MS.analyse("Everything we discussed today about the budget and the timeline.", ME).stats.singleSpeaker, true));
T("singleSpeaker flag false with two or more speakers", () => assert.strictEqual(MS.analyse("Dana: hi everyone.\nAlex: hello all.", ME).stats.singleSpeaker, false));
T("single-speaker transcript shows no misleading 'who spoke' share", () => assert.ok(!/Who spoke/.test(MS.analyse("Just me talking here about the plan.", ME).text)));

console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
