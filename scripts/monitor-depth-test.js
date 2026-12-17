// DEPTH battery for desktop/monitor — 18 adversarial scenarios. The proactive
// threshold watcher over the read-only senses (battery/disk/RAM/network). Pure, no
// side effects; snapshots are injected as plain objects. A missed low-battery or a
// false alarm both matter, so the boundaries get scrutiny. No hardware.
const assert = require("assert");
const MON = require("../src/desktop/monitor");

let pass = 0, fail = 0;
const T = (name, fn) => { try { fn(); pass++; } catch (e) { fail++; console.log("FAIL ", name, "\n      ", String((e && e.message) || e).split("\n")[0]); } };
const kinds = (alerts) => alerts.map((a) => a.kind);

// ── checkSystem: battery ─────────────────────────────────────────────────────
T("low + discharging battery warns", () => { const a = MON.checkSystem({ battery: { present: true, charging: false, percent: 15 } }); assert.ok(kinds(a).includes("battery")); });
T("low but CHARGING battery does not warn", () => { const a = MON.checkSystem({ battery: { present: true, charging: true, percent: 15 } }); assert.ok(!kinds(a).includes("battery")); });
T("a healthy battery does not warn", () => { const a = MON.checkSystem({ battery: { present: true, charging: false, percent: 80 } }); assert.ok(!kinds(a).includes("battery")); });
T("no battery (desktop) does not warn", () => { const a = MON.checkSystem({ battery: { present: false } }); assert.ok(!kinds(a).includes("battery")); });
T("exactly at the battery threshold warns (<=)", () => { const a = MON.checkSystem({ battery: { present: true, charging: false, percent: 20 } }); assert.ok(kinds(a).includes("battery")); });

// ── checkSystem: disk ────────────────────────────────────────────────────────
T("disk low by percent warns", () => { const a = MON.checkSystem({ disks: [{ drive: "C:", freePct: 5, freeGb: 50 }] }); assert.ok(kinds(a).includes("disk")); });
T("disk low by absolute GB warns even at ok percent", () => { const a = MON.checkSystem({ disks: [{ drive: "D:", freePct: 50, freeGb: 3 }] }); assert.ok(kinds(a).includes("disk")); });
T("a roomy disk does not warn", () => { const a = MON.checkSystem({ disks: [{ drive: "C:", freePct: 60, freeGb: 300 }] }); assert.ok(!kinds(a).includes("disk")); });
T("multiple low disks each warn", () => { const a = MON.checkSystem({ disks: [{ drive: "C:", freePct: 5, freeGb: 10 }, { drive: "D:", freePct: 2, freeGb: 1 }] }); assert.strictEqual(a.filter((x) => x.kind === "disk").length, 2); });

// ── checkSystem: RAM ─────────────────────────────────────────────────────────
T("high RAM pressure is an info alert", () => { const a = MON.checkSystem({ ramUsedPct: 95 }); const r = a.find((x) => x.kind === "ram"); assert.ok(r && r.level === "info"); });
T("normal RAM does not alert", () => { const a = MON.checkSystem({ ramUsedPct: 50 }); assert.ok(!kinds(a).includes("ram")); });
T("custom thresholds are honoured", () => { const a = MON.checkSystem({ ramUsedPct: 80 }, { ramHighPct: 75 }); assert.ok(kinds(a).includes("ram")); });
T("an empty snapshot yields no alerts", () => assert.deepStrictEqual(MON.checkSystem({}), []));

// ── checkNetwork ─────────────────────────────────────────────────────────────
T("offline warns", () => { const a = MON.checkNetwork({ online: false }); assert.ok(kinds(a).includes("offline")); });
T("a WiFi change is flagged against the previous snapshot", () => { const a = MON.checkNetwork({ online: true, wifi: { ssid: "Cafe" } }, { wifi: { ssid: "Home" } }); assert.ok(kinds(a).includes("wifi_change")); });
T("the same WiFi is not flagged", () => { const a = MON.checkNetwork({ online: true, wifi: { ssid: "Home" } }, { wifi: { ssid: "Home" } }); assert.ok(!kinds(a).includes("wifi_change")); });
T("no previous network means no change alert", () => { const a = MON.checkNetwork({ online: true, wifi: { ssid: "Home" } }, null); assert.ok(!kinds(a).includes("wifi_change")); });

// ── scan (combines, injected plain snapshots) ────────────────────────────────
T("scan combines system + network alerts from injected snapshots", () => { const r = MON.scan({ systemInfo: { battery: { present: true, charging: false, percent: 5 } }, networkInfo: { online: false } }); assert.ok(kinds(r.alerts).includes("battery") && kinds(r.alerts).includes("offline")); });

console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
