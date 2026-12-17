// DEPTH battery for passwords — 22 adversarial scenarios. Crypto-random password +
// passphrase generation with class control, ambiguous-char exclusion, and an honest
// entropy/strength meter. We assert invariants (length, class coverage, excluded
// chars, entropy math, rating thresholds), not exact random values. No network.
const assert = require("assert");
const P = require("../src/work/passwords");

let pass = 0, fail = 0;
const T = (name, fn) => { try { fn(); pass++; } catch (e) { fail++; console.log("FAIL ", name, "\n      ", String((e && e.message) || e).split("\n")[0]); } };

// ── generate ─────────────────────────────────────────────────────────────────
T("default length is 20", () => assert.strictEqual(P.generate().password.length, 20));
T("length is clamped to a minimum of 4", () => assert.strictEqual(P.generate({ length: 1 }).password.length, 4));
T("includes one of every selected class", () => { const p = P.generate({ length: 4, avoidAmbiguous: false }).password; assert.ok(/[a-z]/.test(p) && /[A-Z]/.test(p) && /[0-9]/.test(p) && /[^a-zA-Z0-9]/.test(p)); });
T("avoidAmbiguous excludes l o I O 0 1", () => { const p = P.generate({ length: 200, avoidAmbiguous: true }).password; assert.ok(!/[loIO01]/.test(p)); });
T("no character class selected → error", () => assert.ok(/at least one/.test(P.generate({ upper: false, lower: false, digits: false, symbols: false }).error)));
T("digits-only honours the restriction", () => { const p = P.generate({ lower: false, upper: false, symbols: false, avoidAmbiguous: false, length: 10 }).password; assert.ok(/^[0-9]{10}$/.test(p)); });
T("entropy bits scale with length", () => assert.ok(P.generate({ length: 40 }).entropyBits > P.generate({ length: 10 }).entropyBits));
T("count>1 returns an array of passwords", () => { const r = P.generate({ count: 3 }); assert.ok(Array.isArray(r.passwords) && r.passwords.length === 3 && !r.password); });
T("a long all-class password rates very strong", () => assert.strictEqual(P.generate({ length: 24 }).strength, "very strong"));

// ── passphrase ───────────────────────────────────────────────────────────────
T("passphrase has the requested number of words", () => assert.strictEqual(P.passphrase({ words: 5, number: false }).passphrase.split("-").length, 5));
T("a custom separator is used", () => assert.ok(P.passphrase({ words: 3, separator: ".", number: false }).passphrase.split(".").length === 3));
T("capitalize uppercases each word", () => { const parts = P.passphrase({ words: 3, capitalize: true, number: false }).passphrase.split("-"); assert.ok(parts.every((w) => /^[A-Z]/.test(w))); });
T("a number is inserted when asked", () => assert.ok(/\d/.test(P.passphrase({ words: 3, number: true }).passphrase)));
T("word count is clamped to a minimum of 2", () => assert.strictEqual(P.passphrase({ words: 1, number: false }).passphrase.split("-").length, 2));
T("passphrase reports entropy + strength", () => { const r = P.passphrase({ words: 6 }); assert.ok(r.entropyBits > 0 && typeof r.strength === "string"); });

// ── strength ─────────────────────────────────────────────────────────────────
T("an empty password is weak with 0 bits", () => { const r = P.strength(""); assert.deepStrictEqual([r.entropyBits, r.strength], [0, "weak"]); });
T("strength estimates pool from classes present", () => assert.strictEqual(P.strength("abcdef").poolSize, 26));
T("a mixed-class long password is strong+", () => { const r = P.strength("Abcd3fgh!jklmnop"); assert.ok(["strong", "very strong"].includes(r.strength)); });
T("a short lowercase password is weak", () => assert.strictEqual(P.strength("abc").strength, "weak"));

// ── rate thresholds ──────────────────────────────────────────────────────────
T("rate: <40 weak", () => assert.strictEqual(P.rate(39), "weak"));
T("rate: 40-59 fair, 60-79 strong", () => { assert.strictEqual(P.rate(40), "fair"); assert.strictEqual(P.rate(60), "strong"); });
T("rate: 80+ very strong", () => assert.strictEqual(P.rate(80), "very strong"));

console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
