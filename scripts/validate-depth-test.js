// DEPTH battery for validate — 26 adversarial scenarios. Checksum validators that
// catch a mistyped identifier before it costs you: card (Luhn + brand), IBAN
// (mod-97), ISBN-10/13, email and URL shape, plus auto-detect. Each must say WHY it's
// invalid, and must not pass a number that merely looks right. Pure math, no network.
const assert = require("assert");
const V = require("../src/work/validate");

let pass = 0, fail = 0;
const T = (name, fn) => { try { fn(); pass++; } catch (e) { fail++; console.log("FAIL ", name, "\n      ", String((e && e.message) || e).split("\n")[0]); } };

// ── card ─────────────────────────────────────────────────────────────────────
T("a valid Visa passes and is branded", () => { const r = V.card("4111 1111 1111 1111"); assert.ok(r.valid && r.brand === "Visa"); });
T("a valid Mastercard is branded", () => assert.strictEqual(V.card("5555555555554444").brand, "Mastercard"));
T("a valid Amex is branded", () => assert.strictEqual(V.card("378282246310005").brand, "Amex"));
T("a valid Discover is branded", () => assert.strictEqual(V.card("6011111111111117").brand, "Discover"));
T("a one-digit typo fails Luhn with a helpful reason", () => { const r = V.card("4111111111111112"); assert.ok(!r.valid && /Luhn/.test(r.reason)); });
T("a too-short number is rejected on shape", () => assert.ok(/12-19 digits/.test(V.card("4111").reason)));

// ── IBAN ─────────────────────────────────────────────────────────────────────
T("a valid IBAN passes mod-97 and reports the country", () => { const r = V.iban("GB82 WEST 1234 5698 7654 32"); assert.ok(r.valid && r.country === "GB"); });
T("a corrupted IBAN fails mod-97", () => assert.ok(!V.iban("GB82WEST12345698765433").valid));
T("a non-IBAN shape is rejected", () => assert.ok(/IBAN shape/.test(V.iban("hello").reason)));

// ── ISBN ─────────────────────────────────────────────────────────────────────
T("a valid ISBN-10 passes", () => { const r = V.isbn("0306406152"); assert.ok(r.valid && r.kind === "ISBN-10"); });
T("an ISBN-10 ending in X is valid", () => assert.ok(V.isbn("097522980X").valid));
T("a valid ISBN-13 passes", () => { const r = V.isbn("9780306406157"); assert.ok(r.valid && r.kind === "ISBN-13"); });
T("a bad ISBN-10 checksum fails", () => assert.ok(!V.isbn("0306406153").valid));
T("a bad ISBN-13 checksum fails", () => assert.ok(!V.isbn("9780306406158").valid));

// ── email / url ──────────────────────────────────────────────────────────────
T("a well-formed email passes", () => assert.ok(V.email("priya@co.com").valid));
T("a double-dot email fails", () => assert.ok(!V.email("a..b@co.com").valid));
T("an email with no @ fails", () => assert.ok(!V.email("priya.co.com").valid));
T("an https URL passes with its host", () => { const r = V.url("https://example.com/x"); assert.ok(r.valid && r.host === "example.com"); });
T("an ftp URL is rejected (http/https only)", () => assert.ok(!V.url("ftp://example.com").valid));
T("garbage is not a URL", () => assert.ok(!V.url("not a url").valid));

// ── check() auto-detect ──────────────────────────────────────────────────────
T("check auto-detects an email", () => assert.strictEqual(V.check("a@b.com").type, "email"));
T("check auto-detects a URL", () => assert.strictEqual(V.check("https://x.com").type, "url"));
T("check auto-detects an IBAN", () => assert.strictEqual(V.check("GB82 WEST 1234 5698 7654 32").type, "iban"));
T("check auto-detects a card", () => assert.strictEqual(V.check("4111 1111 1111 1111").type, "card"));
T("check auto-detects an ISBN-13", () => assert.strictEqual(V.check("9780306406157").type, "isbn"));
T("an unrecognizable value asks for a type", () => { const r = V.check("just words"); assert.strictEqual(r.type, "unknown"); assert.ok(/pass a type/.test(r.reason)); });

// ── prototype-token type rejected (gap found + closed this pass) ─────────────
// check(value, "constructor") used to spread Object(value) into the result.
T("type 'constructor' falls through to auto-detect, not a prototype leak", () => { const r = V.check("a@b.com", "constructor"); assert.ok(r.type !== "constructor"); });
T("type 'toString' is not treated as a validator", () => { const r = V.check("x", "toString"); assert.ok(r.type !== "toString"); });
T("a real type still validates", () => { const r = V.check("a@b.com", "email"); assert.strictEqual(r.type, "email"); assert.strictEqual(r.valid, true); });

console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
