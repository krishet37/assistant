// DEPTH battery for convert — 10 scenarios over the text-backed conversions (the
// tabular csv/tsv/json paths) + the error contract. Hermetic temp files; the binary
// xlsx/docx/zip routes are exercised by their own modules, so this stays $0/offline.
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const C = require("../src/work/convert");

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fri-conv-"));
const p = (n) => path.join(dir, n);
let pass = 0, fail = 0;
const T = (name, fn) => { try { fn(); pass++; } catch (e) { fail++; console.log("FAIL ", name, "\n      ", String((e && e.message) || e).split("\n")[0]); } };

T("csv→json writes parsed rows", () => {
  fs.writeFileSync(p("in.csv"), "a,b\n1,2\n3,4");
  const r = C.convert(p("in.csv"), p("out.json"));
  assert.ok(r.ok);
  assert.deepStrictEqual(JSON.parse(fs.readFileSync(p("out.json"), "utf8")), [{ a: "1", b: "2" }, { a: "3", b: "4" }]);
});
T("tsv→json detects the tab delimiter", () => {
  fs.writeFileSync(p("in.tsv"), "a\tb\n1\t2");
  C.convert(p("in.tsv"), p("out2.json"));
  assert.deepStrictEqual(JSON.parse(fs.readFileSync(p("out2.json"), "utf8")), [{ a: "1", b: "2" }]);
});
T("json→csv round-trips the rows", () => {
  fs.writeFileSync(p("in2.json"), JSON.stringify([{ a: "1", b: "two" }]));
  C.convert(p("in2.json"), p("out.csv"));
  assert.strictEqual(fs.readFileSync(p("out.csv"), "utf8").trim(), "a,b\n1,two");
});
T("csv→json→csv is stable", () => {
  fs.writeFileSync(p("r.csv"), "x,y\n9,8");
  C.convert(p("r.csv"), p("r.json"));
  C.convert(p("r.json"), p("r2.csv"));
  assert.strictEqual(fs.readFileSync(p("r2.csv"), "utf8").trim(), "x,y\n9,8");
});
T("json→csv rejects non-array JSON", () => { fs.writeFileSync(p("obj.json"), '{"a":1}'); assert.throws(() => C.convert(p("obj.json"), p("x.csv")), /array of objects/); });
T("a missing source file throws", () => assert.throws(() => C.convert(p("nope.csv"), p("x.json")), /no such file/));
T("an unsupported pair throws with guidance", () => { fs.writeFileSync(p("a.foo"), "x"); assert.throws(() => C.convert(p("a.foo"), p("b.bar")), /can't convert/); });
T("the result reports from/to extensions", () => { fs.writeFileSync(p("e.csv"), "a\n1"); const r = C.convert(p("e.csv"), p("e.json")); assert.strictEqual(r.from, "csv"); assert.strictEqual(r.to, "json"); });
T("csv→json reports a row count", () => { fs.writeFileSync(p("c.csv"), "a\n1\n2\n3"); const r = C.convert(p("c.csv"), p("c.json")); assert.strictEqual(JSON.parse(fs.readFileSync(p("c.json"), "utf8")).length, 3); });
T("SUPPORTED advertises the known conversions", () => { assert.ok(Array.isArray(C.SUPPORTED) && C.SUPPORTED.includes("csv->json") && C.SUPPORTED.includes("json->ics")); });

console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
