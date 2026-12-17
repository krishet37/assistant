// DEPTH battery for generators — 20 adversarial scenarios. The "make me data"
// toolkit: UUIDs, random tokens, number sequences (asc/desc/zero-pad), lorem-ipsum,
// and realistic test rows. Crypto-random, so we assert shape/invariants/bounds, not
// exact values. Clamps and the step-0 guard matter. No model.
const assert = require("assert");
const G = require("../src/work/generators");

let pass = 0, fail = 0;
const T = (name, fn) => { try { fn(); pass++; } catch (e) { fail++; console.log("FAIL ", name, "\n      ", String((e && e.message) || e).split("\n")[0]); } };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

// ── uuid ─────────────────────────────────────────────────────────────────────
T("a single uuid is a v4 string", () => { const u = G.uuid(); assert.ok(typeof u === "string" && UUID.test(u)); });
T("count>1 returns an array of that many unique uuids", () => { const a = G.uuid(3); assert.ok(Array.isArray(a) && a.length === 3 && new Set(a).size === 3); });
T("count is clamped to a sane max", () => assert.strictEqual(G.uuid(99999).length, 1000));

// ── token ────────────────────────────────────────────────────────────────────
T("default token is base64url", () => { const r = G.token(); assert.ok(r.encoding === "base64url" && !/[+/=]/.test(r.token)); });
T("hex token is hex of the right length", () => { const r = G.token({ bytes: 8, encoding: "hex" }); assert.ok(/^[0-9a-f]{16}$/.test(r.token)); });
T("byte count is clamped to a minimum", () => assert.strictEqual(G.token({ bytes: 1 }).bytes, 4));

// ── sequence ─────────────────────────────────────────────────────────────────
T("ascending sequence", () => assert.deepStrictEqual(G.sequence({ start: 1, end: 5, step: 2 }).values, [1, 3, 5]));
T("descending sequence with a negative step", () => assert.deepStrictEqual(G.sequence({ start: 5, end: 1, step: -2 }).values, [5, 3, 1]));
T("step 0 is rejected", () => assert.ok(/step can't be 0/.test(G.sequence({ step: 0 }).error)));
T("zero-pad formats values as strings", () => assert.deepStrictEqual(G.sequence({ start: 8, end: 10, pad: 3 }).values, ["008", "009", "010"]));
T("count reflects the number produced", () => assert.strictEqual(G.sequence({ start: 1, end: 10 }).count, 10));

// ── lorem ────────────────────────────────────────────────────────────────────
T("lorem by word count", () => assert.strictEqual(G.lorem({ words: 5 }).split(" ").length, 5));
T("lorem by sentence count ends each with a period", () => { const s = G.lorem({ sentences: 2 }); assert.strictEqual((s.match(/\./g) || []).length, 2); });
T("lorem paragraphs are separated by blank lines", () => assert.ok(/\n\n/.test(G.lorem({ paragraphs: 2 }))));

// ── testData ─────────────────────────────────────────────────────────────────
T("testData makes the requested number of rows", () => assert.strictEqual(G.testData({ count: 7 }).rows.length, 7));
T("an email field looks like an email", () => { const r = G.testData({ fields: { e: "email" }, count: 1 }); assert.ok(/.+@.+\..+/.test(r.rows[0].e)); });
T("an int field is a number", () => assert.strictEqual(typeof G.testData({ fields: { n: "int" }, count: 1 }).rows[0].n, "number"));
T("a uuid field is a v4", () => assert.ok(UUID.test(G.testData({ fields: { id: "uuid" }, count: 1 }).rows[0].id)));
T("an unknown field type yields empty string", () => assert.strictEqual(G.testData({ fields: { x: "wat" }, count: 1 }).rows[0].x, ""));
T("row count is clamped to a max", () => assert.strictEqual(G.testData({ count: 99999 }).count, 5000));

console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
