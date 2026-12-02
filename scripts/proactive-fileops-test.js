#!/usr/bin/env node
// Hermetic tests for proactive monitoring + gated file operations.
require("dotenv").config({ quiet: true });
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const monitor = require("../src/desktop/monitor");
const fileOps = require("../src/desktop/fileOps");

let pass = 0, fail = 0;
const t = async (name, fn) => { try { await fn(); pass++; console.log(`PASS  ${name}`); } catch (e) { fail++; console.log(`FAIL  ${name}\n      ${e.message}`); } };

(async () => {
  // ── monitoring ──
  await t("low battery (not charging) raises an alert; charging does not", () => {
    assert(monitor.checkSystem({ battery: { present: true, percent: 15, charging: false } }).some((a) => a.kind === "battery"));
    assert(monitor.checkSystem({ battery: { present: true, percent: 15, charging: true } }).length === 0);
  });
  await t("low disk raises an alert", () => {
    assert(monitor.checkSystem({ disks: [{ drive: "C:", freeGb: 3, freePct: 4 }] }).some((a) => a.kind === "disk"));
  });
  await t("offline and WiFi-change raise network alerts", () => {
    assert(monitor.checkNetwork({ online: false, wifi: {} }).some((a) => a.kind === "offline"));
    assert(monitor.checkNetwork({ wifi: { ssid: "Cafe" } }, { wifi: { ssid: "Home" } }).some((a) => a.kind === "wifi_change"));
  });
  await t("scan() composes alerts from injected snapshots", () => {
    const r = monitor.scan({ systemInfo: { battery: { present: true, percent: 10, charging: false }, disks: [] }, networkInfo: { online: true, wifi: {} } });
    assert(r.alerts.some((a) => a.kind === "battery"));
  });

  // ── file ops (temp dir made an allowed root; no real user files touched) ──
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "friday-fileops-"));
  const prev = process.env.FRIDAY_FILE_ROOTS;
  process.env.FRIDAY_FILE_ROOTS = fs.realpathSync(tmp);
  try {
    fs.writeFileSync(path.join(tmp, "a.jpg"), "x");
    fs.writeFileSync(path.join(tmp, "b.pdf"), "x");
    fs.writeFileSync(path.join(tmp, "notes.txt"), "x");

    await t("findFiles locates files inside an allowed root", () => {
      const r = fileOps.findFiles(tmp, "*.pdf");
      assert(r.ok && r.files.some((f) => f.endsWith("b.pdf")) && r.files.length === 1, JSON.stringify(r));
    });
    await t("findFiles refuses a path outside allowed roots", () => {
      const r = fileOps.findFiles("C:/Windows", "*.dll");
      assert(r.ok === false && /outside/.test(r.error));
    });
    await t("organizeByType DENIES by default (no moves)", async () => {
      let moved = 0;
      const r = await fileOps.organizeByType(tmp, { apply: () => { moved++; return true; } });
      assert(r.declined === true && moved === 0, JSON.stringify(r));
    });
    await t("approved organize groups files by type (never overwrites)", async () => {
      const applied = [];
      const r = await fileOps.organizeByType(tmp, { approve: async () => true, apply: (m) => (applied.push(m), true) });
      assert(r.ok && r.moved === 3, JSON.stringify(r));
      assert(applied.some((m) => m.group === "images" && m.from.endsWith("a.jpg")) && applied.some((m) => m.group === "documents"), JSON.stringify(applied.map((m) => m.group)));
    });
    await t("groupFor classifies extensions", () => {
      assert(fileOps.groupFor("png") === "images" && fileOps.groupFor("mp3") === "audio" && fileOps.groupFor("xyz") === "other");
    });
  } finally {
    if (prev === undefined) delete process.env.FRIDAY_FILE_ROOTS; else process.env.FRIDAY_FILE_ROOTS = prev;
    fs.rmSync(tmp, { recursive: true, force: true });
  }

  console.log(`\n${fail === 0 ? "OK" : "FAILED"} — ${pass} passed, ${fail} failed`);
  process.exit(fail === 0 ? 0 : 1);
})();
