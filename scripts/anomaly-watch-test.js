#!/usr/bin/env node
// Hermetic tests for anomaly watch. Temp baseline file; pure learn/detect.
require("dotenv").config({ quiet: true });
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");

const TMP = path.join(os.tmpdir(), `friday-anomaly-${process.pid}.json`);
process.env.FRIDAY_ANOMALY_FILE = TMP;
try { fs.unlinkSync(TMP); } catch {}

let pass = 0, fail = 0;
const t = async (name, fn) => { try { await fn(); pass++; console.log(`PASS  ${name}`); } catch (e) { fail++; console.log(`FAIL  ${name}\n      ${e.message}`); } };

const aw = require("../src/desktop/anomalyWatch");

const normal = { processes: ["chrome.exe", "Code.exe", "explorer.exe"], windows: ["Inbox - Chrome", "friday - Code"] };

(async () => {
  await t("learn: builds a baseline of processes and apps", () => {
    const b = aw.learn([normal, normal, normal]);
    assert.ok(b.samples === 3 && b.processes["chrome"] === 3 && b.apps["chrome"] === 3 && b.apps["code"] === 3);
  });

  await t("detect: flags a never-seen process and a never-seen app", () => {
    const b = aw.learn([normal, normal, normal]);
    const r = aw.detect({ processes: ["chrome.exe", "mimikatz.exe"], windows: ["Inbox - Chrome", "secret - KeePass"] }, b);
    assert.ok(!r.learning);
    assert.ok(r.anomalies.some((a) => a.type === "new_process" && /mimikatz/.test(a.name)));
    assert.ok(r.anomalies.some((a) => a.type === "new_app" && a.app === "keepass"));
  });

  await t("detect: normal snapshot -> no anomalies", () => {
    const b = aw.learn([normal, normal, normal]);
    assert.strictEqual(aw.detect(normal, b).anomalies.length, 0);
  });

  await t("detect: stays in 'learning' until enough samples", () => {
    const b = aw.learn([normal]);
    const r = aw.detect({ processes: ["evil.exe"] }, b, { minSamples: 3 });
    assert.ok(r.learning && r.anomalies.length === 0);
  });

  await t("observe: reports vs baseline-so-far, then folds in (no repeat alert)", () => {
    aw.reset();
    aw.observe(normal); aw.observe(normal); aw.observe(normal); // build baseline (>=3)
    const first = aw.observe({ processes: ["newthing.exe"], windows: [] });
    assert.ok(first.anomalies.some((a) => /newthing/.test(a.name)), "first sighting flagged");
    const second = aw.observe({ processes: ["newthing.exe"], windows: [] });
    assert.ok(!second.anomalies.some((a) => /newthing/.test(a.name)), "now part of normal, not re-flagged");
  });

  await t("normProc/normApp: normalize .exe and 'doc - App' titles", () => {
    assert.strictEqual(aw.normProc("Chrome.exe"), "chrome");
    assert.strictEqual(aw.normApp("Quarterly Report - Excel"), "excel");
  });

  try { fs.unlinkSync(TMP); } catch {}
  console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
