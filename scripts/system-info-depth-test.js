// DEPTH battery for desktop/systemInfo — 17 scenarios. Live read-only machine sense
// (battery/disk/top-processes/RAM/uptime). The shell runner is injected, so the
// PowerShell/WMI parsing is tested with fake output — no real hardware. Parsers must
// survive empty output, non-Windows, and a throwing runner.
const assert = require("assert");
const SI = require("../src/desktop/systemInfo");

let pass = 0, fail = 0;
const T = (name, fn) => { try { fn(); pass++; } catch (e) { fail++; console.log("FAIL ", name, "\n      ", String((e && e.message) || e).split("\n")[0]); } };
const runWith = (out) => () => (typeof out === "function" ? out() : out);

// ── battery ──────────────────────────────────────────────────────────────────
T("battery parses percent and charging (status 2 = charging)", () => { const b = SI.battery({ run: runWith('{"EstimatedChargeRemaining":77,"BatteryStatus":2}'), platform: "win32" }); assert.ok(b.present && b.percent === 77 && b.charging === true); });
T("battery status != 2 is not charging", () => { const b = SI.battery({ run: runWith('{"EstimatedChargeRemaining":40,"BatteryStatus":1}'), platform: "win32" }); assert.strictEqual(b.charging, false); });
T("empty battery output => present:false (a desktop)", () => assert.strictEqual(SI.battery({ run: runWith("  "), platform: "win32" }).present, false));
T("non-Windows battery => present:null", () => assert.strictEqual(SI.battery({ run: runWith("x"), platform: "linux" }).present, null));
T("a throwing runner => present:null with a note", () => { const b = SI.battery({ run: () => { throw new Error("wmi down"); }, platform: "win32" }); assert.ok(b.present === null && /wmi down/.test(b.note)); });

// ── disks ────────────────────────────────────────────────────────────────────
T("disks compute GB totals and free percent", () => { const d = SI.disks({ run: runWith('[{"DeviceID":"C:","Size":500000000000,"FreeSpace":100000000000}]'), platform: "win32" }); assert.ok(d[0].drive === "C:" && d[0].totalGb === 500 && d[0].freeGb === 100 && d[0].freePct === 20); });
T("disks drop a drive with no Size", () => { const d = SI.disks({ run: runWith('[{"DeviceID":"Z:"},{"DeviceID":"C:","Size":1000000000,"FreeSpace":500000000}]'), platform: "win32" }); assert.ok(d.length === 1 && d[0].drive === "C:"); });
T("a single disk object (not array) is handled", () => { const d = SI.disks({ run: runWith('{"DeviceID":"C:","Size":1000000000,"FreeSpace":250000000}'), platform: "win32" }); assert.ok(d.length === 1 && d[0].freePct === 25); });
T("non-Windows disks => []", () => assert.deepStrictEqual(SI.disks({ run: runWith("x"), platform: "linux" }), []));
T("a throwing disks runner => []", () => assert.deepStrictEqual(SI.disks({ run: () => { throw new Error("x"); }, platform: "win32" }), []));

// ── topProcesses ─────────────────────────────────────────────────────────────
T("topProcesses maps name + memMb", () => { const p = SI.topProcesses({ run: runWith('[{"Name":"chrome","MB":800},{"Name":"node","MB":300}]'), platform: "win32" }); assert.ok(p[0].name === "chrome" && p[0].memMb === 800); });
T("non-Windows topProcesses => []", () => assert.deepStrictEqual(SI.topProcesses({ run: runWith("x"), platform: "linux" }), []));

// ── summarize (pure) ─────────────────────────────────────────────────────────
T("summarize names battery, RAM, disk, uptime, top app", () => { const s = { battery: { present: true, percent: 90, charging: true }, ramUsedPct: 40, ramTotalGb: 16, disks: [{ drive: "C:", freeGb: 300 }], uptimeHours: 10, topProcesses: [{ name: "chrome", memMb: 800 }] }; const out = SI.summarize(s); assert.ok(/battery 90% charging/.test(out) && /RAM 40% of 16GB/.test(out) && /C: 300GB free/.test(out) && /up 10h/.test(out) && /chrome \(800MB\)/.test(out)); });
T("summarize omits battery on a desktop", () => assert.ok(!/battery/.test(SI.summarize({ battery: { present: false }, ramUsedPct: 50, ramTotalGb: 8, disks: [], uptimeHours: 1, topProcesses: [] }))));

// ── snapshot (composes os + injected run) ────────────────────────────────────
T("snapshot includes live os fields and injected sources", () => { const s = SI.snapshot({ run: runWith('{"EstimatedChargeRemaining":50,"BatteryStatus":2}'), platform: "win32" }); assert.ok(typeof s.ramUsedPct === "number" && typeof s.cpuCount === "number" && s.battery.percent === 50); });
T("snapshot has a numeric uptime and RAM total", () => { const s = SI.snapshot({ platform: "linux" }); assert.ok(typeof s.uptimeHours === "number" && typeof s.ramTotalGb === "number"); });
T("snapshot on non-Windows still returns a shape", () => { const s = SI.snapshot({ platform: "linux" }); assert.ok(Array.isArray(s.disks) && Array.isArray(s.topProcesses)); });

console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
