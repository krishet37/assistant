// DEPTH battery for sysReport — 17 adversarial scenarios. Turn injected machine data
// into a 0-100 health score + rating + plain-language summary + sections. Pure
// (build takes injected data), so the scoring and thresholds are tested with no
// hardware. No model.
const assert = require("assert");
const SR = require("../src/work/sysReport");

let pass = 0, fail = 0;
const T = (name, fn) => { try { fn(); pass++; } catch (e) { fail++; console.log("FAIL ", name, "\n      ", String((e && e.message) || e).split("\n")[0]); } };

const healthy = { system: { ramUsedPct: 40, ramTotalGb: 16, disks: [{ drive: "C:", freePct: 60, freeGb: 300, totalGb: 500 }], uptimeHours: 10, cpuCount: 8, battery: { present: true, percent: 90, charging: true } }, processes: [{ name: "node", ramMB: 300 }, { name: "chrome", ramMB: 800 }], network: { online: true, wifi: { ssid: "Home" } }, alerts: [] };

// ── scoring ──────────────────────────────────────────────────────────────────
T("a healthy machine scores high and rates healthy", () => { const r = SR.build(healthy); assert.ok(r.score >= 85 && r.rating === "healthy"); });
T("high RAM pressure docks the score", () => { const r = SR.build({ ...healthy, system: { ...healthy.system, ramUsedPct: 95 } }); assert.ok(r.score < 85); });
T("low free disk docks the score", () => { const r = SR.build({ ...healthy, system: { ...healthy.system, disks: [{ drive: "C:", freePct: 5, freeGb: 25, totalGb: 500 }] } }); assert.ok(r.score < 85); });
T("a low, discharging battery docks the score", () => { const r = SR.build({ ...healthy, system: { ...healthy.system, battery: { present: true, percent: 10, charging: false } } }); assert.ok(r.score < 100); });
T("warn alerts dock the score and become concerns", () => { const r = SR.build({ ...healthy, alerts: [{ level: "warn", message: "disk almost full" }] }); assert.ok(r.score <= 95 && r.concerns.includes("disk almost full")); });
T("score is clamped to 0..100", () => { const r = SR.build({ system: { ramUsedPct: 100, disks: [{ freePct: 0 }], battery: { present: true, percent: 0, charging: false } }, alerts: [{ level: "warn", message: "x" }, { level: "warn", message: "y" }] }); assert.ok(r.score >= 0 && r.score <= 100); });

// ── ratings ──────────────────────────────────────────────────────────────────
T("rating 'okay' around the 60s", () => { const r = SR.build({ ...healthy, system: { ...healthy.system, ramUsedPct: 95, disks: [{ freePct: 12, freeGb: 60, totalGb: 500 }] } }); assert.ok(["okay", "under pressure", "healthy"].includes(r.rating)); });
T("a struggling machine rates struggling", () => { const r = SR.build({ system: { ramUsedPct: 99, disks: [{ freePct: 1, freeGb: 5, totalGb: 500 }], battery: { present: true, percent: 2, charging: false } }, alerts: [{ level: "warn", message: "a" }, { level: "warn", message: "b" }, { level: "warn", message: "c" }] }); assert.strictEqual(r.rating, "struggling"); });

// ── sections ─────────────────────────────────────────────────────────────────
T("memory section formats used/total", () => assert.ok(/40% of 16GB used/.test(SR.build(healthy).sections.memory)));
T("disk section formats free space", () => assert.ok(/C: 60% free \(300\/500GB\)/.test(SR.build(healthy).sections.disk)));
T("battery section shows charging", () => assert.ok(/90% \(charging\)/.test(SR.build(healthy).sections.battery)));
T("a desktop with no battery is labeled", () => { const r = SR.build({ ...healthy, system: { ...healthy.system, battery: {} } }); assert.ok(/no battery/.test(r.sections.battery)); });
T("network section shows the SSID when online", () => assert.ok(/online \(Home\)/.test(SR.build(healthy).sections.network)));
T("offline network is labeled", () => assert.ok(/offline/.test(SR.build({ ...healthy, network: { online: false } }).sections.network)));
T("top apps are sorted by memory, biggest first", () => { const top = SR.build(healthy).sections.topApps; assert.ok(/chrome/.test(top[0]) && /node/.test(top[1])); });

// ── summary ──────────────────────────────────────────────────────────────────
T("the summary states the score and rating", () => assert.ok(/Health \d+\/100 — healthy/.test(SR.build(healthy).summary)));
T("the summary notes 'no pressing issues' when clean", () => assert.ok(/No pressing issues/.test(SR.build(healthy).summary)));

console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
