#!/usr/bin/env node
// Hermetic tests for gaze/attention. Injected samples + clock — no webcam.
require("dotenv").config({ quiet: true });
const assert = require("assert");

let pass = 0, fail = 0;
const t = (name, fn) => { try { fn(); pass++; console.log(`PASS  ${name}`); } catch (e) { fail++; console.log(`FAIL  ${name}\n      ${e.message}`); } };

const { createAttention } = require("../src/desktop/attention");

t("stuck: fires once after staring at the same thing too long", () => {
  const a = createAttention({ stuckMs: 120000 });
  assert.strictEqual(a.sample({ onScreen: true, context: "Error dialog", at: 0 }).events.length, 0);
  assert.strictEqual(a.sample({ onScreen: true, context: "Error dialog", at: 60000 }).events.length, 0, "1 min < 2 min");
  const r = a.sample({ onScreen: true, context: "Error dialog", at: 125000 });
  assert.ok(r.events.some((e) => e.type === "stuck" && e.context === "Error dialog"));
  const again = a.sample({ onScreen: true, context: "Error dialog", at: 200000 });
  assert.ok(!again.events.some((e) => e.type === "stuck"), "doesn't re-fire for the same episode");
});

t("stuck resets when attention moves to a new context", () => {
  const a = createAttention({ stuckMs: 100000 });
  a.sample({ onScreen: true, context: "A", at: 0 });
  a.sample({ onScreen: true, context: "B", at: 90000 }); // switched before stuck
  const r = a.sample({ onScreen: true, context: "B", at: 150000 }); // only 60s on B
  assert.ok(!r.events.some((e) => e.type === "stuck"));
});

t("away: fires after not looking for a while, then 'returned'", () => {
  const a = createAttention({ awayMs: 30000 });
  a.sample({ onScreen: true, context: "Doc", at: 0 });
  a.sample({ onScreen: false, at: 1000 });                 // looked away
  const away = a.sample({ onScreen: false, at: 40000 });   // 39s away
  assert.ok(away.events.some((e) => e.type === "away"));
  const back = a.sample({ onScreen: true, context: "Doc", at: 50000 });
  assert.ok(back.events.some((e) => e.type === "returned"));
});

t("no spurious events on a normal, shifting session", () => {
  const a = createAttention({ stuckMs: 120000, awayMs: 30000 });
  let evs = 0;
  for (let i = 0; i < 10; i++) evs += a.sample({ onScreen: true, context: "win" + (i % 4), at: i * 5000 }).events.length;
  assert.strictEqual(evs, 0);
});

console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
