// DEPTH battery for clipboardSmart — 26 adversarial scenarios. Deterministic
// recognition of whatever you copied (URL, email, phone, tracking #, math, error/
// stack, JSON, foreign text, address, long passage, plain) and the right action,
// then act() runs the safe transforms via injected caps. Classification is pure/
// instant; only act() touches caps (which are faked). No model.
const assert = require("assert");
const CB = require("../src/work/clipboardSmart");

let pass = 0, fail = 0;
const seq = [];
const A = (name, fn) => seq.push([name, fn]);
const type = (s) => CB.classify(s).type;

// ── classify ─────────────────────────────────────────────────────────────────
A("empty string → empty", () => assert.strictEqual(type("   "), "empty"));
A("a URL → url/summarize", () => { const c = CB.classify("https://example.com/page"); assert.ok(c.type === "url" && c.action === "summarize" && c.canDo); });
A("an email → email/draft", () => { const c = CB.classify("priya@co.com"); assert.ok(c.type === "email" && c.action === "draft"); });
A("a phone number → phone/contact (can't act)", () => { const c = CB.classify("+1 415 555 1234"); assert.ok(c.type === "phone" && c.canDo === false); });
A("a UPS tracking number → tracking", () => assert.strictEqual(type("1Z999AA10123456784"), "tracking"));
A("a math expression → math/compute", () => { const c = CB.classify("2 + 3 * 4"); assert.ok(c.type === "math" && c.action === "compute"); });
A("a TypeError → error/explain", () => { const c = CB.classify("TypeError: x is not a function"); assert.ok(c.type === "error" && c.action === "explain"); });
A("a python traceback → error", () => assert.strictEqual(type("Traceback (most recent call last):\n  File ..."), "error"));
A("a stack frame line → error", () => assert.strictEqual(type("    at Object.<anonymous> (app.js:10:5)"), "error"));
A("valid JSON → json/inspect", () => { const c = CB.classify('{"a":1,"b":[2,3]}'); assert.ok(c.type === "json" && c.action === "inspect"); });
A("broken JSON is not classified as json", () => assert.notStrictEqual(type('{"a":}'), "json"));
A("foreign-script text → foreign/translate", () => { const c = CB.classify("こんにちは世界、元気ですか"); assert.ok(c.type === "foreign" && c.action === "translate"); });
A("mostly-ASCII text is NOT foreign", () => assert.notStrictEqual(type("hello world this is english"), "foreign"));
A("an address → address/map", () => { const c = CB.classify("42 Baker Street, London"); assert.ok(c.type === "address" && c.action === "map"); });
A("a long passage → passage/summarize", () => { const c = CB.classify(Array.from({ length: 45 }, () => "word").join(" ")); assert.ok(c.type === "passage" && c.action === "summarize"); });
A("a short plain phrase → text, no action", () => { const c = CB.classify("hi there"); assert.ok(c.type === "text" && c.action === null); });
A("a URL with trailing text is not a bare url", () => assert.notStrictEqual(type("see https://x.com now"), "url"));

// ── act (injected caps) ──────────────────────────────────────────────────────
const caps = { translate: async (t) => "EN:" + t, summarize: async (t) => "sum:" + t.length, compute: async (e) => "=" + e, explain: async () => "it means X" };
A("act translates foreign text", async () => { const r = await CB.act("こんにちは世界です", caps); assert.ok(r.done && /^EN:/.test(r.result)); });
A("act computes a math expression", async () => { const r = await CB.act("2 + 3", caps); assert.ok(r.done && r.result === "=2 + 3"); });
A("act explains an error", async () => { const r = await CB.act("ReferenceError: y is not defined", caps); assert.ok(r.done && r.result === "it means X"); });
A("act summarizes a URL", async () => { const r = await CB.act("https://example.com", caps); assert.ok(r.done && /^sum:/.test(r.result)); });
A("act inspects JSON without any caps", async () => { const r = await CB.act('{"a":1}', {}); assert.ok(r.done && /"a": 1/.test(r.result)); });
A("act does not act on a non-doable type (phone)", async () => { const r = await CB.act("+1 415 555 1234", caps); assert.strictEqual(r.done, false); });
A("act returns done:false when the needed cap is absent", async () => { const r = await CB.act("2 + 3", {}); assert.strictEqual(r.done, false); });
A("act catches a throwing capability", async () => { const r = await CB.act("2 + 3", { compute: async () => { throw new Error("nope"); } }); assert.ok(!r.done && /nope/.test(r.error)); });
A("act on empty text does nothing", async () => { const r = await CB.act("", caps); assert.strictEqual(r.done, false); });

(async () => { for (const [n, fn] of seq) { try { await fn(); pass++; } catch (e) { fail++; console.log("FAIL ", n, "\n      ", String((e && e.message) || e).split("\n")[0]); } } console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0); })();
