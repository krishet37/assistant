#!/usr/bin/env node
// Hermetic tests for ambient awareness (src/desktop/ambient.js) — the proactive
// "notice things" layer. Injected snapshots, so thresholds are deterministic.
require("dotenv").config({ quiet: true });
const assert = require("assert");
const ambient = require("../src/desktop/ambient");

let pass = 0, fail = 0;
const t = (name, fn) => { try { fn(); pass++; console.log(`PASS  ${name}`); } catch (e) { fail++; console.log(`FAIL  ${name}\n      ${e.message}`); } };

const ok = { ramUsedPct: 50, ramTotalGb: 8, battery: { present: true, percent: 80, charging: true }, disks: [{ drive: "C:", totalGb: 436, freeGb: 200, freePct: 46 }], uptimeHours: 5, topProcesses: [] };

t("a healthy machine raises NO alerts", () => {
  assert.deepStrictEqual(ambient.check({ snapshot: ok }), []);
});

t("high RAM raises a warn and names the aggregated top hog", () => {
  const snap = { ...ok, ramUsedPct: 90, topProcesses: [{ name: "chrome", memMb: 400 }, { name: "chrome", memMb: 500 }, { name: "claude", memMb: 300 }] };
  const a = ambient.check({ snapshot: snap });
  const ram = a.find((x) => x.kind === "ram");
  assert.ok(ram && ram.level === "warn");
  assert.ok(/chrome is the biggest \(900MB\)/.test(ram.message), "aggregates chrome's two procs: " + ram.message);
});

t("low unplugged battery warns; charging or healthy does NOT", () => {
  assert.ok(ambient.check({ snapshot: { ...ok, battery: { present: true, percent: 15, charging: false } } }).some((x) => x.kind === "battery"));
  assert.ok(!ambient.check({ snapshot: { ...ok, battery: { present: true, percent: 15, charging: true } } }).some((x) => x.kind === "battery"), "charging -> no warn");
  assert.ok(!ambient.check({ snapshot: { ...ok, battery: { present: true, percent: 50, charging: false } } }).some((x) => x.kind === "battery"));
});

t("nearly-full disk warns with the drive and free amount", () => {
  const a = ambient.check({ snapshot: { ...ok, disks: [{ drive: "C:", totalGb: 436, freeGb: 20, freePct: 5 }] } });
  const disk = a.find((x) => x.kind === "disk");
  assert.ok(disk && /C: is nearly full/.test(disk.message) && /5% free/.test(disk.message));
});

t("very long uptime is an info nudge, not a warn", () => {
  const a = ambient.check({ snapshot: { ...ok, uptimeHours: 96 } });
  const up = a.find((x) => x.kind === "uptime");
  assert.ok(up && up.level === "info" && /4 days/.test(up.message));
});

t("thresholds are overridable", () => {
  assert.strictEqual(ambient.check({ snapshot: { ...ok, ramUsedPct: 70 }, thresholds: { ramPct: 65 } }).filter((x) => x.kind === "ram").length, 1);
});

t("brief() is a safe one-liner", () => {
  const b = ambient.brief(ok);
  assert.ok(/RAM 50%/.test(b) && /disk 46% free/.test(b) && /battery 80%/.test(b));
});

t("missing fields don't throw", () => {
  assert.deepStrictEqual(ambient.check({ snapshot: {} }), []);
  assert.strictEqual(typeof ambient.brief({}), "string");
});

console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
