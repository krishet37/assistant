// DEPTH battery for desktop/networkInfo — 15 scenarios. Read-only connectivity
// sense (WiFi SSID/signal, Bluetooth, online). The command runner is injected so
// the netsh/PowerShell/ping parsing is tested with fake output — no real network.
const assert = require("assert");
const NI = require("../src/desktop/networkInfo");

let pass = 0, fail = 0;
const T = (name, fn) => { try { fn(); pass++; } catch (e) { fail++; console.log("FAIL ", name, "\n      ", String((e && e.message) || e).split("\n")[0]); } };

const NETSH_CONNECTED = `
    Name                   : Wi-Fi
    State                  : connected
    SSID                   : HomeNet
    Signal                 : 86%
    Radio type             : 802.11ax
    Band                   : 5 GHz
`;
const NETSH_DISCONNECTED = `
    Name                   : Wi-Fi
    State                  : disconnected
`;

// ── wifi ─────────────────────────────────────────────────────────────────────
T("wifi parses SSID and signal when connected", () => { const w = NI.wifi({ run: () => NETSH_CONNECTED, platform: "win32" }); assert.ok(w.connected && w.ssid === "HomeNet" && w.signal === "86%"); });
T("wifi reports not-connected when disconnected", () => { const w = NI.wifi({ run: () => NETSH_DISCONNECTED, platform: "win32" }); assert.strictEqual(w.connected, false); });
T("wifi parses the radio type and band", () => { const w = NI.wifi({ run: () => NETSH_CONNECTED, platform: "win32" }); assert.ok(/802\.11ax/.test(w.radio) && /5 GHz/.test(w.band)); });
T("wifi falls back to interface inference when netsh throws", () => { const w = NI.wifi({ run: () => { throw new Error("no wlan service"); }, platform: "win32" }); assert.ok(w.inferred === true && /unavailable/.test(w.note)); });
T("wifi on a non-Windows platform notes it's not implemented", () => { const w = NI.wifi({ run: () => "", platform: "linux" }); assert.ok(/not implemented/.test(w.note)); });

// ── bluetooth ────────────────────────────────────────────────────────────────
T("bluetooth lists device friendly-names", () => { const b = NI.bluetooth({ run: () => "Intel Bluetooth\r\nSony WH-1000XM4\r\nLogi Mouse", platform: "win32" }); assert.ok(b.adapterPresent && b.devices.length === 3 && b.devices.includes("Sony WH-1000XM4")); });
T("no bluetooth devices => adapterPresent false", () => { const b = NI.bluetooth({ run: () => "   ", platform: "win32" }); assert.strictEqual(b.adapterPresent, false); });
T("bluetooth caps the device list at 25", () => { const many = Array.from({ length: 40 }, (_, i) => "Dev" + i).join("\n"); const b = NI.bluetooth({ run: () => many, platform: "win32" }); assert.ok(b.devices.length === 25); });
T("bluetooth error => adapterPresent null with a note", () => { const b = NI.bluetooth({ run: () => { throw new Error("pnp fail"); }, platform: "win32" }); assert.ok(b.adapterPresent === null && /unavailable/.test(b.note)); });
T("bluetooth non-Windows => null", () => assert.strictEqual(NI.bluetooth({ run: () => "", platform: "linux" }).adapterPresent, null));

// ── online ───────────────────────────────────────────────────────────────────
T("online true when ping succeeds", () => assert.strictEqual(NI.online({ run: () => "Reply from 1.1.1.1", platform: "win32" }), true));
T("online false when ping throws", () => assert.strictEqual(NI.online({ run: () => { throw new Error("timeout"); }, platform: "win32" }), false));

// ── interfaces + summarize ───────────────────────────────────────────────────
T("interfaces returns an array of non-internal addresses", () => { const ifs = NI.interfaces(); assert.ok(Array.isArray(ifs) && ifs.every((i) => i.name && i.family)); });
T("summarize states WiFi SSID, IP and online state", () => { const out = NI.summarize({ wifi: { connected: true, ssid: "HomeNet", signal: "86%" }, interfaces: [{ family: "IPv4", address: "192.168.1.5" }], bluetooth: { adapterPresent: true, devices: ["x"] }, online: true }); assert.ok(/HomeNet/.test(out) && /192\.168\.1\.5/.test(out) && /Bluetooth on \(1 device/.test(out) && /online/.test(out)); });
T("summarize says offline and WiFi-not-connected", () => { const out = NI.summarize({ wifi: { connected: false }, interfaces: [], bluetooth: { adapterPresent: false }, online: false }); assert.ok(/WiFi: not connected/.test(out) && /offline/.test(out)); });

console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
