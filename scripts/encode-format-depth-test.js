// DEPTH battery for encodeFormat — 26 adversarial scenarios. Everyday developer
// conversions done exactly and offline: Base64 (std + url-safe), URL encode/decode/
// parse, hex<->text, HTML entities, JSON pretty/minify/validate, query parse/build,
// and a read-only JWT decoder (NO signature verification). Round-trips must be exact
// and bad input must return a clean error, never throw. No model.
const assert = require("assert");
const EF = require("../src/work/encodeFormat");

let pass = 0, fail = 0;
const T = (name, fn) => { try { fn(); pass++; } catch (e) { fail++; console.log("FAIL ", name, "\n      ", String((e && e.message) || e).split("\n")[0]); } };
const b64url = (obj) => Buffer.from(JSON.stringify(obj)).toString("base64url");

// ── Base64 ───────────────────────────────────────────────────────────────────
T("base64 round-trips", () => assert.strictEqual(EF.base64.decode(EF.base64.encode("hello ☕")).text, "hello ☕"));
T("url-safe base64 has no + or /", () => { const e = EF.base64.encode("???>>>", { urlSafe: true }); assert.ok(!/[+/]/.test(e)); });
T("base64 encodes to the expected value", () => assert.strictEqual(EF.base64.encode("Man"), "TWFu"));

// ── URL ──────────────────────────────────────────────────────────────────────
T("url encode/decode round-trips a space + ampersand", () => { const e = EF.url.encode("a b&c"); assert.strictEqual(e, "a%20b%26c"); assert.strictEqual(EF.url.decode(e).text, "a b&c"); });
T("bad percent-encoding → clean error", () => assert.ok(EF.url.decode("%E0%A4").error));
T("url.parse splits parts and the query into an object", () => { const p = EF.url.parse("https://x.com:8080/a/b?q=1&r=2#frag"); assert.strictEqual(p.hostname, "x.com"); assert.strictEqual(p.port, "8080"); assert.strictEqual(p.path, "/a/b"); assert.deepStrictEqual(p.query, { q: "1", r: "2" }); assert.strictEqual(p.hash, "frag"); });
T("url.parse on garbage → error", () => assert.ok(EF.url.parse("not a url").error));

// ── hex ──────────────────────────────────────────────────────────────────────
T("hex round-trips", () => assert.strictEqual(EF.hex.decode(EF.hex.encode("Hi!")).text, "Hi!"));
T("hex encodes 'Hi' to 4869", () => assert.strictEqual(EF.hex.encode("Hi"), "4869"));
T("hex tolerates spaces and 0x", () => assert.strictEqual(EF.hex.decode("0x48 69").text, "Hi"));
T("odd-length hex → error", () => assert.ok(EF.hex.decode("abc").error));
T("non-hex chars → error", () => assert.ok(EF.hex.decode("xyz!").error));

// ── HTML entities ────────────────────────────────────────────────────────────
T("html encode escapes the five specials", () => assert.strictEqual(EF.html.encode(`<a href="x">&'`), "&lt;a href=&quot;x&quot;&gt;&amp;&#39;"));
T("html decode reverses named + numeric entities", () => assert.strictEqual(EF.html.decode("&lt;a&gt; &amp; &#65;"), "<a> & A"));
T("html decode handles &apos; and &nbsp;", () => assert.strictEqual(EF.html.decode("it&apos;s&nbsp;here"), "it's here"));

// ── JSON ─────────────────────────────────────────────────────────────────────
T("json.pretty indents", () => assert.ok(/\n  "a"/.test(EF.json.pretty('{"a":1}').text)));
T("json.minify strips whitespace", () => assert.strictEqual(EF.json.minify('{ "a" : 1 }').text, '{"a":1}'));
T("json.validate accepts good JSON", () => assert.strictEqual(EF.json.validate('{"ok":true}').valid, true));
T("json.validate rejects bad JSON with a reason", () => { const v = EF.json.validate("{bad}"); assert.strictEqual(v.valid, false); assert.ok(v.error); });
T("json.pretty on invalid JSON → error, not throw", () => assert.ok(EF.json.pretty("{nope").error));

// ── query string ─────────────────────────────────────────────────────────────
T("query.parse decodes pairs", () => assert.deepStrictEqual(EF.query.parse("a=1&b=two%20words"), { a: "1", b: "two words" }));
T("query.parse tolerates a leading ?", () => assert.deepStrictEqual(EF.query.parse("?x=1"), { x: "1" }));
T("query.build encodes keys and values", () => assert.strictEqual(EF.query.build({ a: "1", b: "x y" }), "a=1&b=x%20y"));
T("query round-trips through build→parse", () => assert.deepStrictEqual(EF.query.parse(EF.query.build({ name: "a&b", v: "1" })), { name: "a&b", v: "1" }));

// ── JWT (decode only) ────────────────────────────────────────────────────────
T("decodeJwt returns header + payload and flags it unverified", () => { const tok = `${b64url({ alg: "HS256" })}.${b64url({ sub: "123", exp: 9999999999 })}.sig`; const d = EF.decodeJwt(tok); assert.strictEqual(d.header.alg, "HS256"); assert.strictEqual(d.payload.sub, "123"); assert.strictEqual(d.expired, false); assert.ok(/NOT verified/.test(d.note)); });
T("decodeJwt flags an expired token", () => { const tok = `${b64url({ alg: "HS256" })}.${b64url({ exp: 1 })}.sig`; assert.strictEqual(EF.decodeJwt(tok).expired, true); });
T("decodeJwt rejects a non-3-part token", () => assert.ok(EF.decodeJwt("a.b").error));

console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
