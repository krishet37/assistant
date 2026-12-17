// DEPTH battery for redact — 21 adversarial scenarios. A deterministic PII scrub you
// run before sharing text with a colleague, an AI, or a public log. It must catch
// every email/phone/SSN/IP/card EXACTLY, Luhn-validate cards so a plain 16-digit
// order id isn't flagged, keep URLs opt-in, and report what it removed so the scrub
// is trustworthy. No model.
const assert = require("assert");
const R = require("../src/work/redact");

let pass = 0, fail = 0;
const T = (name, fn) => { try { fn(); pass++; } catch (e) { fail++; console.log("FAIL ", name, "\n      ", String((e && e.message) || e).split("\n")[0]); } };
const has = (r, type) => r.report.some((x) => x.type === type);

// ── per-type detection ───────────────────────────────────────────────────────
T("an email is replaced with [EMAIL]", () => { const r = R.redact("ping me at priya@co.com"); assert.ok(/\[EMAIL\]/.test(r.redacted) && !/priya@co\.com/.test(r.redacted)); });
T("an SSN is replaced with [SSN]", () => { const r = R.redact("SSN 123-45-6789"); assert.ok(/\[SSN\]/.test(r.redacted)); });
T("an IPv4 is replaced with [IP]", () => { const r = R.redact("from 192.168.1.1 today"); assert.ok(/\[IP\]/.test(r.redacted)); });
T("a Luhn-valid card is replaced with [CARD]", () => { const r = R.redact("card 4111 1111 1111 1111"); assert.ok(/\[CARD\]/.test(r.redacted) && has(r, "card")); });
T("a phone number is replaced with [PHONE]", () => { const r = R.redact("call +1 415 555 0123 now"); assert.ok(/\[PHONE\]/.test(r.redacted)); });

// ── the Luhn guard (the machine-edge point) ──────────────────────────────────
T("a 16-digit order id that FAILS Luhn is NOT flagged as a card", () => { const r = R.redact("order 4111 1111 1111 1112"); assert.ok(!has(r, "card")); });
T("a short random 6-digit number is left alone", () => { const r = R.redact("code 123456"); assert.strictEqual(r.total, 0); });

// ── URL is opt-in ────────────────────────────────────────────────────────────
T("a URL is NOT redacted by default", () => { const r = R.redact("see https://example.com/x"); assert.ok(!has(r, "url") && /https:\/\/example\.com/.test(r.redacted)); });
T("a URL IS redacted when asked for", () => { const r = R.redact("see https://example.com/x", { types: ["url"] }); assert.ok(/\[URL\]/.test(r.redacted)); });

// ── report + totals ──────────────────────────────────────────────────────────
T("the report counts each type removed", () => { const r = R.redact("a@b.com and c@d.com"); assert.strictEqual(r.report.find((x) => x.type === "email").count, 2); });
T("total is the sum across types", () => { const r = R.redact("a@b.com SSN 123-45-6789"); assert.strictEqual(r.total, 2); });
T("nothing sensitive → total 0, text unchanged", () => { const r = R.redact("just a normal sentence"); assert.strictEqual(r.total, 0); assert.strictEqual(r.redacted, "just a normal sentence"); });

// ── type filtering ───────────────────────────────────────────────────────────
T("types:['email'] scrubs only emails, leaving an SSN", () => { const r = R.redact("a@b.com SSN 123-45-6789", { types: ["email"] }); assert.ok(/\[EMAIL\]/.test(r.redacted) && /123-45-6789/.test(r.redacted)); });
T("types:['ssn'] scrubs only the SSN, leaving the email", () => { const r = R.redact("a@b.com SSN 123-45-6789", { types: ["ssn"] }); assert.ok(/a@b\.com/.test(r.redacted) && /\[SSN\]/.test(r.redacted)); });

// ── multiplicity + order ─────────────────────────────────────────────────────
T("multiple occurrences are all removed", () => { const r = R.redact("a@b.com, a@b.com, a@b.com"); assert.ok(!/@/.test(r.redacted)); });
T("an email isn't half-eaten by the phone/URL pass", () => { const r = R.redact("mail x_y.z+1@sub.co.uk please"); assert.ok(/\[EMAIL\]/.test(r.redacted) && !has(r, "phone")); });
T("mixed PII in one line is fully scrubbed", () => { const r = R.redact("a@b.com, 192.168.0.1, 123-45-6789"); assert.ok(!/@/.test(r.redacted) && !/192\.168/.test(r.redacted) && !/123-45/.test(r.redacted)); });

// ── luhnOk unit ──────────────────────────────────────────────────────────────
T("luhnOk accepts a valid card number", () => assert.ok(R.luhnOk("4111111111111111")));
T("luhnOk rejects an invalid one", () => assert.ok(!R.luhnOk("4111111111111112")));
T("luhnOk rejects too-short digit strings", () => assert.ok(!R.luhnOk("12345")));

// ── null safety ──────────────────────────────────────────────────────────────
T("null input → empty redacted, total 0", () => { const r = R.redact(null); assert.strictEqual(r.redacted, ""); assert.strictEqual(r.total, 0); });

console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
