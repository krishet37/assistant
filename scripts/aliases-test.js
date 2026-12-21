// Person aliases: resolve shorthand to real names, learn from corrections.
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");

process.env.FRIDAY_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "aliases-"));
const A = require("../src/work/aliases");

let pass = 0, fail = 0;
const T = (name, fn) => { try { fn(); pass++; } catch (e) { fail++; console.log("FAIL ", name, "\n      ", String((e && e.message) || e).split("\n")[0]); } };

T("an added alias resolves (case-insensitive)", () => {
  A.learn("AT", "Avery Taylor");
  assert.strictEqual(A.resolve("at"), "Avery Taylor");
  assert.strictEqual(A.resolve("Someone else"), "Someone else");
});

T("compound names resolve each part", () => {
  A.learn("RV", "Rahul Verma");
  assert.strictEqual(A.resolve("AT & RV"), "Avery Taylor & Rahul Verma");
});

T("auto-learn accepts initials / prefix, rejects a different person", () => {
  assert.ok(A.learn("pri", "Priya Shah", { auto: true }).ok); // prefix-ish (short)
  assert.ok(A.learn("DR", "Dana Rao", { auto: true }).ok);     // initials
  assert.ok(!A.learn("Morgan", "Priya Shah", { auto: true }).ok); // a real swap — not an alias
  assert.strictEqual(A.resolve("Morgan"), "Morgan");
});

T("self / placeholder names are never aliased", () => {
  assert.ok(!A.learn("me", "Avery Taylor").ok);
  assert.ok(!A.learn("Speaker B", "Avery Taylor").ok);
});

T("forget removes an alias", () => {
  A.learn("Xy", "Xavier Young");
  assert.strictEqual(A.forget("xy").removed, 1);
  assert.strictEqual(A.resolve("Xy"), "Xy");
});

T("list reports the mappings", () => {
  assert.ok(A.list().some((x) => x.from === "at" && x.to === "Avery Taylor"));
});

console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
