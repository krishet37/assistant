// DEPTH battery for desktop/routines — 15 adversarial scenarios. The "always
// watching" agent: each tick scans the senses, fires an action for GENUINELY NEW
// alerts only (never nags), and forgets a cleared alert so it can fire again later.
// Action + sense snapshots injected -> no hardware, no timers. An action that
// throws must never break the watcher. No model.
const assert = require("assert");
const R = require("../src/desktop/routines");

let pass = 0, fail = 0;
const T = (name, fn) => { try { fn(); pass++; } catch (e) { fail++; console.log("FAIL ", name, "\n      ", String((e && e.message) || e).split("\n")[0]); } };

const lowBat = { battery: { present: true, charging: false, percent: 5 } };
const okBat = { battery: { present: true, charging: true, percent: 90 } };
const online = { online: true };

// ── tick: firing & dedup ─────────────────────────────────────────────────────
T("a new alert fires the action", () => { const fired = []; const r = R.tick({}, { action: (a) => fired.push(a.kind), systemInfo: lowBat, networkInfo: online }); assert.ok(fired.includes("battery") && r.fired.length === 1); });
T("the same alert does NOT fire twice across ticks", () => { const fired = []; let s = R.tick({}, { action: (a) => fired.push(a), systemInfo: lowBat, networkInfo: online }).state; R.tick(s, { action: (a) => fired.push(a), systemInfo: lowBat, networkInfo: online }); assert.strictEqual(fired.length, 1); });
T("tick still reports the standing alert even when it doesn't re-fire", () => { let s = R.tick({}, { systemInfo: lowBat, networkInfo: online }).state; const r = R.tick(s, { systemInfo: lowBat, networkInfo: online }); assert.ok(r.alerts.some((a) => a.kind === "battery") && r.fired.length === 0); });
T("a cleared alert is forgotten and can re-fire later", () => {
  const fired = [];
  let s = R.tick({}, { action: (a) => fired.push(a), systemInfo: lowBat, networkInfo: online }).state; // fire #1
  s = R.tick(s, { action: (a) => fired.push(a), systemInfo: okBat, networkInfo: online }).state;        // cleared
  R.tick(s, { action: (a) => fired.push(a), systemInfo: lowBat, networkInfo: online });                 // fire #2
  assert.strictEqual(fired.length, 2);
});
T("a throwing action never breaks the tick", () => { let r; assert.doesNotThrow(() => { r = R.tick({}, { action: () => { throw new Error("boom"); }, systemInfo: lowBat, networkInfo: online }); }); assert.ok(r.fired.length === 1); });
T("no alerts means nothing fires", () => { const fired = []; const r = R.tick({}, { action: (a) => fired.push(a), systemInfo: okBat, networkInfo: online }); assert.ok(fired.length === 0 && r.fired.length === 0); });
T("two distinct new alerts both fire", () => { const fired = []; R.tick({}, { action: (a) => fired.push(a.kind), systemInfo: lowBat, networkInfo: { online: false } }); assert.ok(fired.includes("battery") && fired.includes("offline")); });
T("tick returns the network snapshot as prevNetwork for next time", () => { const r = R.tick({}, { systemInfo: okBat, networkInfo: { online: true, wifi: { ssid: "Home" } } }); assert.ok(r.state.prevNetwork && r.state.prevNetwork.wifi.ssid === "Home"); });
T("a WiFi change fires using the carried prevNetwork", () => {
  const fired = [];
  let s = R.tick({}, { action: (a) => fired.push(a.kind), systemInfo: okBat, networkInfo: { online: true, wifi: { ssid: "Home" } } }).state;
  R.tick(s, { action: (a) => fired.push(a.kind), systemInfo: okBat, networkInfo: { online: true, wifi: { ssid: "Cafe" } } });
  assert.ok(fired.includes("wifi_change"));
});

// ── createWatcher (stateful stepping) ────────────────────────────────────────
T("createWatcher fires on the first step", () => { const fired = []; const w = R.createWatcher({ action: (a) => fired.push(a) }); const r = w.step({ systemInfo: lowBat, networkInfo: online }); assert.ok(r.fired.length === 1 && fired.length === 1); });
T("createWatcher remembers across steps (no re-nag)", () => { const fired = []; const w = R.createWatcher({ action: (a) => fired.push(a) }); w.step({ systemInfo: lowBat, networkInfo: online }); w.step({ systemInfo: lowBat, networkInfo: online }); assert.strictEqual(fired.length, 1); });
T("createWatcher re-fires after the condition clears and recurs", () => { const fired = []; const w = R.createWatcher({ action: (a) => fired.push(a) }); w.step({ systemInfo: lowBat, networkInfo: online }); w.step({ systemInfo: okBat, networkInfo: online }); w.step({ systemInfo: lowBat, networkInfo: online }); assert.strictEqual(fired.length, 2); });
T("custom thresholds flow through the watcher", () => { const fired = []; const w = R.createWatcher({ action: (a) => fired.push(a.kind), thresholds: { ramHighPct: 50 } }); w.step({ systemInfo: { ramUsedPct: 60 }, networkInfo: online }); assert.ok(fired.includes("ram")); });
T("createWatcher without an action still tracks state", () => { const w = R.createWatcher({}); const r = w.step({ systemInfo: lowBat, networkInfo: online }); assert.ok(r.fired.length === 1); });

console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
