// DEPTH battery for extractEntities — 24 adversarial scenarios. Pull every email,
// URL, @handle, #hashtag, phone, money amount, date, IPv4 and (Luhn-checked) card
// out of a blob, deduped + counted. Adversarial: trailing punctuation on URLs, short
// number strings that aren't phones, long numbers that fail Luhn, type filtering,
// zero-width safety. No model.
const assert = require("assert");
const E = require("../src/work/extractEntities");

let pass = 0, fail = 0;
const T = (name, fn) => { try { fn(); pass++; } catch (e) { fail++; console.log("FAIL ", name, "\n      ", String((e && e.message) || e).split("\n")[0]); } };

// ── emails / urls ────────────────────────────────────────────────────────────
T("extracts an email", () => assert.deepStrictEqual(E.extract("ping priya@co.com now").email, ["priya@co.com"]));
T("dedupes repeated emails case-insensitively", () => assert.strictEqual(E.extract("a@x.com A@X.com").email.length, 1));
T("extracts an https URL", () => assert.ok(E.extract("see https://ex.com/p").url[0] === "https://ex.com/p"));
T("strips trailing punctuation off a URL", () => assert.strictEqual(E.extract("(see https://ex.com/p).").url[0], "https://ex.com/p"));
T("multiple distinct URLs are both kept", () => assert.strictEqual(E.extract("https://a.com and https://b.com").url.length, 2));

// ── handles / hashtags ───────────────────────────────────────────────────────
T("extracts an @handle with its @", () => assert.ok(E.extract("cc @madhav please").handle.includes("@madhav")));
T("an email is not misread as a handle", () => { const r = E.extract("a@co.com"); assert.ok(!(r.handle || []).length); });
T("extracts a #hashtag with its #", () => assert.ok(E.extract("ship it #launch2026").hashtag.includes("#launch2026")));

// ── phones ───────────────────────────────────────────────────────────────────
T("extracts a 10-digit phone", () => assert.ok(E.extract("call 98765 43210").phone.length >= 1));
T("a short number (e.g. a year) is not a phone", () => { const r = E.extract("in 2026 we grew"); assert.ok(!(r.phone || []).length); });
T("an international phone is captured", () => assert.ok(E.extract("+91 98765 43210").phone.length >= 1));

// ── money ────────────────────────────────────────────────────────────────────
T("extracts a rupee amount", () => assert.ok(E.extract("costs ₹1,200").money.some((m) => /1,200/.test(m))));
T("extracts a dollar amount with suffix", () => assert.ok(E.extract("$5k budget").money.some((m) => /5k/i.test(m))));
T("extracts a trailing-currency-word amount", () => assert.ok(E.extract("paid 500 rupees").money.length >= 1));

// ── dates / ipv4 ─────────────────────────────────────────────────────────────
T("extracts an ISO date", () => assert.ok(E.extract("due 2026-12-22").date.includes("2026-12-22")));
T("extracts a slash date", () => assert.ok(E.extract("on 22/12/2026").date.length >= 1));
T("extracts a month-name date", () => assert.ok(E.extract("by Dec 22, 2026").date.length >= 1));
T("extracts an IPv4", () => assert.ok(E.extract("host 192.168.0.1 down").ipv4.includes("192.168.0.1")));
T("a bad octet is not an IPv4", () => { const r = E.extract("v 999.1.1.1"); assert.ok(!(r.ipv4 || []).length); });

// ── cards (Luhn) ─────────────────────────────────────────────────────────────
T("a Luhn-valid card is extracted and normalized", () => { const r = E.extract("card 4111 1111 1111 1111"); assert.ok(r.card && r.card.includes("4111111111111111")); });
T("a long number that fails Luhn is NOT reported as a card", () => { const r = E.extract("ref 1234567890123456"); assert.ok(!(r.card || []).length); });

// ── counts / filtering ───────────────────────────────────────────────────────
T("counts and total reflect what was found", () => { const r = E.extract("a@x.com b@y.com #tag"); assert.strictEqual(r.counts.email, 2); assert.strictEqual(r.total, r.counts.email + r.counts.hashtag); });
T("type filtering returns only the asked kinds", () => { const r = E.extract("a@x.com https://y.com @z", { types: ["email"] }); assert.ok(r.email && !r.url && !r.handle); });
T("empty/whitespace input → total 0", () => assert.strictEqual(E.extract("   ").total, 0));

// ── India money markers + dotted cards (gaps found + closed this pass) ───────
const money = (t) => E.extract(t, { types: ["money"] }).money || [];
const card = (t) => E.extract(t, { types: ["card"] }).card || [];
T("'Rs 5,000' is extracted as money (was missed)", () => assert.deepStrictEqual(money("pay Rs 5,000 now"), ["Rs 5,000"]));
T("'Rs. 2,50,000' (dot + Indian grouping) is money", () => assert.deepStrictEqual(money("cost Rs. 2,50,000"), ["Rs. 2,50,000"]));
T("'Rs5k' shorthand is money", () => assert.deepStrictEqual(money("Rs5k budget"), ["Rs5k"]));
T("'Mrs 500' does NOT false-trigger the Rs marker", () => assert.strictEqual(money("Mrs 500 came").length, 0));
T("existing currency words still work", () => { assert.ok(money("500 INR").length && money("pay ₹5,000").length && money("5 dollars").length); });
T("a DOT-separated card is now extracted", () => assert.deepStrictEqual(card("4111.1111.1111.1111"), ["4111111111111111"]));
T("space and dot cards normalise to the same digits", () => assert.deepStrictEqual(card("4111 1111 1111 1111"), card("4111.1111.1111.1111")));
T("a non-Luhn 16-digit number is still not a card", () => assert.strictEqual(card("1234 5678 9012 3456").length, 0));

console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
