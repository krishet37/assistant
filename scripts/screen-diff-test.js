#!/usr/bin/env node
// Hermetic tests for screen visual-diff. Pure over crafted snapshot rows.
require("dotenv").config({ quiet: true });
const assert = require("assert");
let pass = 0, fail = 0;
const t = (name, fn) => { try { fn(); pass++; console.log(`PASS  ${name}`); } catch (e) { fail++; console.log(`FAIL  ${name}\n      ${e.message}`); } };

const sd = require("../src/work/screenDiff");

t("diff: reports appeared / disappeared segments", () => {
  const d = sd.diff({ text: "File · Edit · Ready" }, { text: "File · Edit · Error: build failed" });
  assert.deepStrictEqual(d.added, ["Error: build failed"]);
  assert.deepStrictEqual(d.removed, ["Ready"]);
  assert.ok(d.changed);
});

t("diff: identical screens -> no change", () => {
  const d = sd.diff({ text: "A · B" }, { text: "A · B" });
  assert.ok(!d.changed && d.added.length === 0 && d.removed.length === 0);
});

t("sinceLookAway: compares newest vs a snapshot from before the away window", () => {
  const rows = [
    { at: 1000, window: "Build", text: "Compiling · 40%" },
    { at: 2000, window: "Build", text: "Compiling · 80%" },     // this is 'before' (<= cutoff)
    { at: 9000, window: "Build", text: "Build succeeded · Run" }, // newest = 'after'
  ];
  const d = sd.sinceLookAway(rows, { now: 10000, awayMs: 5000 }); // cutoff = 5000 -> before = at:2000
  assert.ok(d.changed);
  assert.ok(d.added.includes("Build succeeded") && d.removed.includes("Compiling"));
  assert.ok(d.before.at === 2000 && d.after.at === 9000);
});

t("sinceLookAway: not enough history -> clean note", () => {
  assert.ok(/not enough/.test(sd.sinceLookAway([{ at: 1, text: "x" }]).note));
});

t("render: lists appeared and gone", () => {
  const txt = sd.render(sd.diff({ text: "Ready" }, { text: "Error here" }));
  assert.ok(/Appeared:/.test(txt) && /\+ Error here/.test(txt) && /Gone:/.test(txt));
});

console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
