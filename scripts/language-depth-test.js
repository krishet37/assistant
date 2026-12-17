// DEPTH battery for language — 25 adversarial scenarios. English / Hindi / Hinglish
// detection must not over- or under-fire (one stray "yaar" in a long English line is
// NOT Hinglish; a Devanagari line IS Hindi), the reply-language preference must be
// honoured, and Hinglish/Hindi command phrasings must map to Friday's commands while
// ordinary chat is left untouched. No model.
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
process.env.FRIDAY_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "friday-lang-"));
const L = require("../src/friday/language");

let pass = 0, fail = 0;
const T = (name, fn) => { try { fn(); pass++; } catch (e) { fail++; console.log("FAIL ", name, "\n      ", String((e && e.message) || e).split("\n")[0]); } };

// ── detect ───────────────────────────────────────────────────────────────────
T("plain English → en", () => assert.strictEqual(L.detect("Can you send me the report by Friday?"), "en"));
T("Devanagari → hi", () => assert.strictEqual(L.detect("मुझे कल तक रिपोर्ट भेज देना है"), "hi"));
T("clear Hinglish → hinglish", () => assert.strictEqual(L.detect("kal tak deck bhej dena, client review Friday ko hai"), "hinglish"));
T("short Hinglish (1 cue, <=4 words) → hinglish", () => assert.strictEqual(L.detect("theek hai bhai"), "hinglish"));
T("one stray 'yaar' in a long English line is NOT hinglish", () => assert.strictEqual(L.detect("Please send the signed contract to the client by end of day today yaar"), "en"));
T("empty / whitespace → en", () => { assert.strictEqual(L.detect(""), "en"); assert.strictEqual(L.detect("   "), "en"); });
T("numbers and punctuation only → en", () => assert.strictEqual(L.detect("12/12 — 3:30 PM (Q4)"), "en"));
T("mostly English with a little Devanagari (<30%) → not hi", () => assert.notStrictEqual(L.detect("The agenda is ready ठीक"), "hi"));
T("heavy Hinglish command → hinglish", () => assert.strictEqual(L.detect("mujhe kisse kya milna hai"), "hinglish"));
T("null input → en (no throw)", () => assert.strictEqual(L.detect(null), "en"));

// ── preference / replyLanguage ───────────────────────────────────────────────
T("FRIDAY_LANG=hi forces hi", () => assert.strictEqual(L.preference({ FRIDAY_LANG: "hi" }), "hi"));
T("FRIDAY_LANG=auto → auto", () => assert.strictEqual(L.preference({ FRIDAY_LANG: "auto" }), "auto"));
T("an invalid FRIDAY_LANG falls back to auto", () => assert.strictEqual(L.preference({ FRIDAY_LANG: "klingon" }), "auto"));
T("unset preference defaults to auto", () => assert.strictEqual(L.preference({}), "auto"));
T("auto reply-language follows the input", () => { assert.strictEqual(L.replyLanguage("kal tak bhej dena bhai", { FRIDAY_LANG: "auto" }), "hinglish"); assert.strictEqual(L.replyLanguage("send the report", { FRIDAY_LANG: "auto" }), "en"); });
T("a fixed preference overrides the input language", () => assert.strictEqual(L.replyLanguage("send the report please", { FRIDAY_LANG: "hi" }), "hi"));

// ── instruction ──────────────────────────────────────────────────────────────
T("hi instruction names Hindi/Devanagari", () => assert.ok(/Hindi|Devanagari/.test(L.instruction("hi"))));
T("hinglish instruction names Roman/Hinglish", () => assert.ok(/Hinglish/.test(L.instruction("hinglish")) && /Roman|Latin/.test(L.instruction("hinglish"))));
T("unknown language → English instruction", () => assert.ok(/English/.test(L.instruction("xx"))));

// ── normalizeCommand ─────────────────────────────────────────────────────────
T("'kya pending hai' → followups", () => assert.strictEqual(L.normalizeCommand("kya pending hai"), "followups"));
T("'मुझे क्या करना है' → i owe", () => assert.strictEqual(L.normalizeCommand("मुझे क्या करना है"), "i owe"));
T("'mera din' / 'मेरा दिन' → my day", () => { assert.strictEqual(L.normalizeCommand("mera din"), "my day"); assert.strictEqual(L.normalizeCommand("मेरा दिन"), "my day"); });
T("'summary banao' → minutes; 'minutes banao report.txt' keeps the file", () => { assert.strictEqual(L.normalizeCommand("summary banao"), "minutes"); assert.strictEqual(L.normalizeCommand("minutes banao report.txt"), "minutes report.txt"); });
T("'meeting suno' → hear meeting; 'meri aadatein' → habits", () => { assert.strictEqual(L.normalizeCommand("meeting suno"), "hear meeting"); assert.strictEqual(L.normalizeCommand("meri aadatein"), "habits"); });
T("ordinary chat is left untouched (not a command)", () => { const s = "can you send me the budget deck"; assert.strictEqual(L.normalizeCommand(s), s); });

try { fs.rmSync(process.env.FRIDAY_DATA_DIR, { recursive: true, force: true }); } catch {}
console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
