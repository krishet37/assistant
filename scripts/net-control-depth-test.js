// DEPTH battery for desktop/netControl — 18 scenarios. WiFi list/connect/disconnect
// and Bluetooth toggle, all gated, with the password confined to a temp profile XML
// that is deleted after use and NEVER put in the gate detail or a log. Runner +
// approve injected. Security-sensitive, so the SSID validation and password handling
// get the adversary.
const assert = require("assert");
const NC = require("../src/desktop/netControl");

let pass = 0, fail = 0;
const seq = [];
const A = (name, fn) => seq.push([name, fn]);
const T = (name, fn) => seq.push([name, fn]);

// ── listNetworks ─────────────────────────────────────────────────────────────
const NETSH_LIST = `
Interface name : Wi-Fi
There are 3 networks currently visible.

    SSID 1 : HomeNet
    SSID 2 : CafeWiFi
    SSID 3 : HomeNet
`;
T("listNetworks parses and de-duplicates SSIDs", () => { const r = NC.listNetworks({ run: () => NETSH_LIST }); assert.deepStrictEqual(r.ssids, ["HomeNet", "CafeWiFi"]); });
T("listNetworks survives a runner failure", () => { const r = NC.listNetworks({ run: () => { throw new Error("no wlan"); } }); assert.ok(r.ssids.length === 0 && /no wlan/.test(r.note)); });

// ── profileXml (pure, escaping) ──────────────────────────────────────────────
T("profileXml declares WPA2PSK/AES", () => assert.ok(/WPA2PSK/.test(NC.profileXml("Net", "pw")) && /AES/.test(NC.profileXml("Net", "pw"))));
T("profileXml puts the passphrase in keyMaterial", () => assert.ok(/<keyMaterial>s3cret<\/keyMaterial>/.test(NC.profileXml("Net", "s3cret"))));
T("profileXml XML-escapes an ampersand in the SSID", () => assert.ok(/<name>A &amp; B<\/name>/.test(NC.profileXml("A & B", "pw"))));
T("profileXml XML-escapes angle brackets in the password", () => { const x = NC.profileXml("Net", "p<a>&q"); assert.ok(/p&lt;a&gt;&amp;q/.test(x)); });

// ── connectWifi (gated, SSID-validated, password confined) ───────────────────
A("connectWifi rejects an unsafe SSID (control chars)", async () => { const r = await NC.connectWifi({ ssid: "bad\x00ssid", approve: async () => true, run: () => "connected" }); assert.ok(!r.ok && /unsafe SSID/.test(r.error)); });
A("connectWifi rejects an over-long SSID", async () => { const r = await NC.connectWifi({ ssid: "x".repeat(40), approve: async () => true, run: () => "" }); assert.ok(!r.ok && /unsafe SSID/.test(r.error)); });
A("connectWifi is declined by default", async () => { const r = await NC.connectWifi({ ssid: "HomeNet", run: () => "connected" }); assert.ok(r.declined && !r.ok); });
A("connectWifi connects when approved (no password)", async () => { const r = await NC.connectWifi({ ssid: "HomeNet", approve: async () => true, run: () => "Connection request was completed successfully." }); assert.ok(r.ok && r.ssid === "HomeNet"); });
A("connectWifi reports failure text from netsh", async () => { const r = await NC.connectWifi({ ssid: "HomeNet", approve: async () => true, run: () => "There is no such wireless network." }); assert.ok(!r.ok); });
A("the gate detail carries the SSID but NEVER the password", async () => { let detail; await NC.connectWifi({ ssid: "HomeNet", password: "topsecret", approve: async (d) => { detail = d; return false; }, run: () => "" }); assert.ok(detail.ssid === "HomeNet" && !JSON.stringify(detail).includes("topsecret")); });
A("connectWifi with a password writes a profile then connects (approved)", async () => { const scripts = []; const r = await NC.connectWifi({ ssid: "HomeNet", password: "pw12345", approve: async () => true, run: (_b, args) => { scripts.push(args.join(" ")); return "completed successfully"; } }); assert.ok(r.ok && scripts.some((s) => /add profile/.test(s)) && scripts.some((s) => /connect/.test(s))); });

// ── disconnectWifi / setBluetooth ────────────────────────────────────────────
A("disconnectWifi declined by default", async () => { const r = await NC.disconnectWifi({ run: () => "" }); assert.strictEqual(r.declined, true); });
A("disconnectWifi runs when approved", async () => { const r = await NC.disconnectWifi({ approve: async () => true, run: () => "Disconnection request was completed." }); assert.ok(r.ok); });
A("setBluetooth declined by default", async () => { const r = await NC.setBluetooth({ on: true, run: () => "" }); assert.strictEqual(r.declined, true); });
A("setBluetooth gate names the on/off intent", async () => { let detail; await NC.setBluetooth({ on: false, approve: async (d) => { detail = d; return false; }, run: () => "" }); assert.ok(/Bluetooth off/.test(detail.action)); });

(async () => { for (const [n, fn] of seq) { try { await fn(); pass++; } catch (e) { fail++; console.log("FAIL ", n, "\n      ", String((e && e.message) || e).split("\n")[0]); } } console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0); })();
