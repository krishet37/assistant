// DEPTH battery for textStats — 18 adversarial scenarios. Deterministic facts about a
// piece of writing before you send it: counts, reading/speaking time, Flesch reading
// ease + grade level, and top keywords (stopwords filtered). The syllable heuristic
// and sentence/paragraph splitting are the fiddly bits. No model.
const assert = require("assert");
const TS = require("../src/work/textStats");

let pass = 0, fail = 0;
const T = (name, fn) => { try { fn(); pass++; } catch (e) { fail++; console.log("FAIL ", name, "\n      ", String((e && e.message) || e).split("\n")[0]); } };

// ── counts ───────────────────────────────────────────────────────────────────
T("words and sentences are counted", () => { const s = TS.stats("Hello world. This is a test."); assert.strictEqual(s.words, 6); assert.strictEqual(s.sentences, 2); });
T("paragraphs split on blank lines", () => assert.strictEqual(TS.stats("Para one.\n\nPara two.\n\nPara three.").paragraphs, 3));
T("chars counts the raw length", () => assert.strictEqual(TS.stats("abcde").chars, 5));
T("empty text → zero words, no crash", () => { const s = TS.stats(""); assert.strictEqual(s.words, 0); assert.strictEqual(s.sentences, 0); });
T("null text → zero words", () => assert.strictEqual(TS.stats(null).words, 0));
T("a run-on with no terminal punctuation still counts as 1 sentence", () => assert.strictEqual(TS.stats("no ending punctuation here").sentences, 1));
T("multiple terminators don't over-count sentences", () => assert.strictEqual(TS.stats("Really?! Yes...").sentences, 2));

// ── reading / speaking time ──────────────────────────────────────────────────
T("reading & speaking minutes are at least 1", () => { const s = TS.stats("short"); assert.ok(s.readingMinutes >= 1 && s.speakingMinutes >= 1); });
T("a long text scales reading minutes up", () => { const s = TS.stats(Array(600).fill("word").join(" ")); assert.ok(s.readingMinutes >= 3); });

// ── syllables ────────────────────────────────────────────────────────────────
T("'hello' = 2 syllables", () => assert.strictEqual(TS.syllables("hello"), 2));
T("silent trailing e: 'cake' = 1", () => assert.strictEqual(TS.syllables("cake"), 1));
T("'the' clamps to at least 1", () => assert.strictEqual(TS.syllables("the"), 1));
T("a non-alphabetic token → 0 syllables", () => assert.strictEqual(TS.syllables("1234"), 0));

// ── readability ──────────────────────────────────────────────────────────────
T("simple prose reads 'easy' with a high Flesch score", () => { const s = TS.stats("The cat sat on the mat. The dog ran."); assert.ok(s.fleschReadingEase >= 70 && s.readingEaseLabel === "easy"); });
T("dense prose reads harder (lower Flesch, higher grade)", () => { const easy = TS.stats("I go to the park. I see a dog."); const hard = TS.stats("The implementation necessitates comprehensive architectural reconsideration throughout."); assert.ok(hard.fleschReadingEase < easy.fleschReadingEase && hard.gradeLevel > easy.gradeLevel); });
T("grade level never goes negative", () => assert.ok(TS.stats("Hi. Go. Run.").gradeLevel >= 0));

// ── keywords ─────────────────────────────────────────────────────────────────
T("top keywords exclude stopwords and rank by frequency", () => { const s = TS.stats("budget budget budget review review meeting the the the and and"); const words = s.keywords.map((k) => k.word); assert.strictEqual(words[0], "budget"); assert.ok(!words.includes("the") && !words.includes("and")); });
T("keywords are capped at 10", () => { const s = TS.stats(Array.from({ length: 30 }, (_, i) => `term${i}`).join(" ")); assert.ok(s.keywords.length <= 10); });

console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
