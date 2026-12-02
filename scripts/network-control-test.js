#!/usr/bin/env node
// Hermetic tests for gated network control. Injected runner — NO real netsh, no
// real connection changes. Proves: gated (denies by default), and the WiFi
// PASSWORD is never journaled. Non-destructive to the gate journal.
require("dotenv").config({ quiet: true });
const assert = require("assert");
const fs = require("fs");
const nc = require("../src/desktop/netControl");
const { recentGates, LOG_PATH } = require("../src/safety/gateLog");

let pass = 0, fail = 0;
const t = async (name, fn) => { try { await fn(); pass++; console.log(`PASS  ${name}`); } catch (e) { fail++; console.log(`FAIL  ${name}\n      ${e.message}`); } };

(async () => {
  const saved = fs.existsSync(LOG_PATH) ? fs.readFileSync(LOG_PATH, "utf8") : null;
  if (fs.existsSync(LOG_PATH)) fs.rmSync(LOG_PATH);
  try {
    await t("connectWifi DENIES by default (nothing runs without an order)", async () => {
      const calls = [];
      const r = await nc.connectWifi({ ssid: "HomeNet", password: "secret123", run: (b, a) => (calls.push(a.join(" ")), "") });
      assert(r.declined === true && calls.length === 0, JSON.stringify({ r, calls }));
    });
    await t("approved connect runs netsh and reports success", async () => {
      const calls = [];
      const r = await nc.connectWifi({ ssid: "HomeNet", password: "secret123", approve: async () => true, run: (b, a) => (calls.push(`${b} ${a.join(" ")}`), "Connection request was completed successfully.") });
      assert(r.ok === true && calls.some((c) => /wlan connect/.test(c)) && calls.some((c) => /add profile/.test(c)), JSON.stringify(calls));
    });
    await t("the WiFi PASSWORD is never written to the gate journal", () => {
      const gates = recentGates(20);
      const serialized = JSON.stringify(gates);
      assert(/wifi_connect/.test(serialized), "a wifi_connect gate should be journaled");
      assert(!/secret123/.test(serialized), "the password must NOT appear in the journal");
      const g = gates.find((x) => x.kind === "wifi_connect");
      assert(g.detail.ssid === "HomeNet" && !("password" in g.detail), JSON.stringify(g.detail));
    });
    await t("the profile XML carries the password (so netsh can use it) but it's temp-only", () => {
      const xml = nc.profileXml("HomeNet", "secret123");
      assert(/<keyMaterial>secret123<\/keyMaterial>/.test(xml), "password must be in the profile for netsh");
    });
    await t("disconnect is gated", async () => {
      const r = await nc.disconnectWifi({});
      assert(r.declined === true);
    });
    await t("bluetooth toggle is gated", async () => {
      const r = await nc.setBluetooth({ on: true });
      assert(r.declined === true);
    });
    await t("listNetworks parses SSIDs (read-only)", () => {
      const sample = "Interface name : Wi-Fi\n\nSSID 1 : HomeNet\n    Network type : Infrastructure\nSSID 2 : CoffeeShop\n";
      const r = nc.listNetworks({ run: () => sample });
      assert(r.ssids.includes("HomeNet") && r.ssids.includes("CoffeeShop"), JSON.stringify(r));
    });
  } finally {
    if (saved === null) { if (fs.existsSync(LOG_PATH)) fs.rmSync(LOG_PATH); } else fs.writeFileSync(LOG_PATH, saved);
  }
  console.log(`\n${fail === 0 ? "OK — gated, and the password never leaks into the journal" : `${fail} FAILED`} — ${pass}/${pass + fail}`);
  process.exit(fail === 0 ? 0 : 1);
})();
