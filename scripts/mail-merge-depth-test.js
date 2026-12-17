// DEPTH battery for mailMerge — 18 adversarial scenarios. One template + rows →
// personalized text. Fields are case-insensitive, support a default ({{name|there}})
// and filters ({{name|upper}}); missing required fields are reported per row so
// nothing goes out half-filled. Deterministic, no model.
const assert = require("assert");
const M = require("../src/work/mailMerge");

let pass = 0, fail = 0;
const T = (name, fn) => { try { fn(); pass++; } catch (e) { fail++; console.log("FAIL ", name, "\n      ", String((e && e.message) || e).split("\n")[0]); } };

// ── fields ───────────────────────────────────────────────────────────────────
T("fields lists distinct referenced names", () => assert.deepStrictEqual(M.fields("Hi {{name}}, inv {{number}} for {{name}}").sort(), ["name", "number"]));
T("fields lowercases names", () => assert.deepStrictEqual(M.fields("{{Name}}"), ["name"]));
T("a template with no tokens has no fields", () => assert.deepStrictEqual(M.fields("plain text"), []));

// ── lookup ───────────────────────────────────────────────────────────────────
T("lookup is case-insensitive", () => assert.strictEqual(M.lookup({ Name: "Priya" }, "name"), "Priya"));
T("lookup returns undefined for a missing field", () => assert.strictEqual(M.lookup({ a: 1 }, "b"), undefined));

// ── render ───────────────────────────────────────────────────────────────────
T("render substitutes a field", () => assert.strictEqual(M.render("Hi {{name}}", { name: "Priya" }).text, "Hi Priya"));
T("render matches fields case-insensitively", () => assert.strictEqual(M.render("Hi {{name}}", { Name: "Sam" }).text, "Hi Sam"));
T("a missing field is reported and blanked", () => { const r = M.render("Hi {{name}}", {}); assert.strictEqual(r.text, "Hi "); assert.deepStrictEqual(r.missing, ["name"]); });
T("a default is used for a missing field ({{x|there}})", () => { const r = M.render("Hi {{name|there}}", {}); assert.strictEqual(r.text, "Hi there"); assert.strictEqual(r.missing.length, 0); });
T("a present field ignores its default", () => assert.strictEqual(M.render("Hi {{name|there}}", { name: "Priya" }).text, "Hi Priya"));
T("the upper filter is applied", () => assert.strictEqual(M.render("{{code|upper}}", { code: "ab" }).text, "AB"));
T("the title filter is applied", () => assert.strictEqual(M.render("{{n|title}}", { n: "priya sharma" }).text, "Priya Sharma"));
T("a known filter on a missing field still reports missing", () => { const r = M.render("{{name|upper}}", {}); assert.ok(r.missing.includes("name")); });
T("whitespace inside the token is tolerated", () => assert.strictEqual(M.render("Hi {{ name }}", { name: "X" }).text, "Hi X"));

// ── merge ────────────────────────────────────────────────────────────────────
T("merge renders one output per row", () => { const r = M.merge("Hi {{name}}", [{ name: "A" }, { name: "B" }]); assert.strictEqual(r.outputs.length, 2); assert.strictEqual(r.outputs[1].text, "Hi B"); });
T("merge counts ready vs incomplete rows", () => { const r = M.merge("Hi {{name}}", [{ name: "A" }, {}]); assert.strictEqual(r.ready, 1); assert.strictEqual(r.incomplete, 1); });
T("merge requires a template", () => assert.ok(/template is required/.test(M.merge("", [{ a: 1 }]).error)));
T("merge requires a non-empty rows array", () => assert.ok(/rows/.test(M.merge("Hi {{n}}", []).error)));

console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
