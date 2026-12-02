#!/usr/bin/env node
// Hermetic tests for process control (free up RAM, safely) and the app launcher.
// The PowerShell runner is injected, so we prove the parsing, the by-name
// aggregation, the "safe to close" suggestion, and — critically — the SAFETY:
// protected processes (OS/shell/Friday) are never killed, and a kill is gated.
require("dotenv").config({ quiet: true });
const assert = require("assert");
const pc = require("../src/desktop/processControl");
const launcher = require("../src/desktop/launcher");

let pass = 0, fail = 0;
const t = async (name, fn) => { try { await fn(); pass++; console.log(`PASS  ${name}`); } catch (e) { fail++; console.log(`FAIL  ${name}\n      ${e.message}`); } };

const SAMPLE = JSON.stringify([
  { name: "chrome", pid: 1001, ramMB: 1800, hasWindow: true },
  { name: "svchost", pid: 1002, ramMB: 400, hasWindow: false },
  { name: "Code", pid: 1003, ramMB: 900, hasWindow: true },   // protected (IDE)
  { name: "explorer", pid: 1004, ramMB: 300, hasWindow: true }, // protected (shell)
  { name: "node", pid: 1005, ramMB: 250, hasWindow: false },    // protected (Friday host)
  { name: "notepad", pid: 1006, ramMB: 80, hasWindow: true },
]);

(async () => {
  await t("topMemory parses + flags protected processes", () => {
    const r = pc.topMemory({ run: () => SAMPLE });
    assert.strictEqual(r.processes.length, 6);
    const chrome = r.processes.find((p) => p.name === "chrome");
    assert.ok(chrome.ramMB === 1800 && chrome.protected === false);
    assert.ok(r.processes.find((p) => p.name === "explorer").protected, "explorer is protected");
    assert.ok(r.processes.find((p) => p.name === "node").protected, "node (Friday) is protected");
  });

  await t("topCpu parses per-process CPU% and flags protected (DEEPENED)", () => {
    const r = pc.topCpu({ run: () => JSON.stringify([{ name: "chrome", cpu: 45.2 }, { name: "System", cpu: 3.1 }]) });
    assert.ok(r.processes[0].name === "chrome" && r.processes[0].cpuPct === 45, JSON.stringify(r.processes[0]));
    assert.ok(r.processes.find((p) => p.name === "System").protected, "System flagged protected");
    assert.ok(/% Processor Time/.test(pc.topCpuScript(5)), "script reads the CPU counter");
  });

  await t("isProtected covers OS, shell, IDE, and Friday's own host", () => {
    for (const n of ["System", "csrss.exe", "explorer", "dwm", "node", "claude", "powershell", "Code"]) assert.ok(pc.isProtected(n), `${n} must be protected`);
    assert.ok(!pc.isProtected("chrome") && !pc.isProtected("notepad"));
  });

  await t("byName aggregates several instances into one line", () => {
    const procs = [{ name: "svchost", ramMB: 100, protected: true }, { name: "svchost", ramMB: 150, protected: true }, { name: "chrome", ramMB: 500, protected: false }];
    const agg = pc.byName(procs);
    const sv = agg.find((x) => x.name === "svchost");
    assert.ok(sv.ramMB === 250 && sv.count === 2);
    assert.strictEqual(agg[0].name, "chrome"); // sorted by RAM desc
  });

  await t("suggestClosable returns only non-protected, windowed, heavy apps", () => {
    const r = pc.suggestClosable({ run: () => SAMPLE, minMB: 150 });
    const names = r.suggestions.map((s) => s.name);
    assert.ok(names.includes("chrome"), "chrome (1800MB, window, not protected) is suggested");
    assert.ok(!names.includes("Code"), "a protected IDE is never suggested");
    assert.ok(!names.includes("svchost"), "a windowless service is not suggested");
    assert.ok(!names.includes("notepad"), "80MB is below the floor");
  });

  await t("suggestClosable AGGREGATES by name (Chrome's many small procs count as one app)", () => {
    // 20 chrome procs at 90MB each = 1800MB total, but none alone clears a 300MB
    // floor. Aggregated, chrome must be suggested (the live bug this fixes).
    const many = [];
    for (let i = 0; i < 20; i++) many.push({ name: "chrome", pid: 2000 + i, ramMB: 90, hasWindow: i === 0 });
    many.push({ name: "notepad", pid: 3000, ramMB: 80, hasWindow: true });
    const r = pc.suggestClosable({ run: () => JSON.stringify(many), minMB: 300 });
    const chrome = r.suggestions.find((s) => s.name === "chrome");
    assert.ok(chrome, "chrome (20×90=1800MB total) must be suggested");
    assert.strictEqual(chrome.ramMB, 1800);
    assert.ok(!r.suggestions.find((s) => s.name === "notepad"), "notepad (80MB) below floor");
  });

  await t("SAFETY: kill refuses a protected process outright (no gate, no run)", async () => {
    let ran = false;
    const r = await pc.kill({ name: "explorer", run: () => (ran = true, "{}"), approve: async () => true });
    assert.ok(r.refused && !ran, "protected process is never touched");
    assert.ok(/protected/.test(r.error));
  });

  await t("SAFETY: kill is gated — a declined approval does nothing", async () => {
    let ran = false;
    const r = await pc.kill({ name: "chrome", run: () => (ran = true, '{"ok":true}'), approve: async () => false });
    assert.ok(r.declined && !ran);
  });

  await t("kill proceeds on approval for a non-protected process", async () => {
    const r = await pc.kill({ name: "chrome", run: () => '{"ok":true}', approve: async () => true });
    assert.ok(r.ok);
  });

  await t("killScript targets by pid when given one, by name otherwise", () => {
    assert.ok(/-Id 1234/.test(pc.killScript("", 1234)));
    assert.ok(/-Name 'chrome'/.test(pc.killScript("chrome.exe", null)), "strips .exe, quotes name");
    assert.ok(!/-Force/.test(pc.killScript("chrome")), "graceful: no -Force");
  });

  // ---- launcher ----
  await t("launcher.open parses the launched process info + marks openedByUs", () => {
    const r = launcher.open("calc", { run: () => '{"ok":true,"pid":42,"name":"Calculator","title":"Calculator"}' });
    assert.ok(r.ok && r.pid === 42 && r.openedByUs === true);
  });

  await t("launcher.open requires an app and surfaces launch errors", () => {
    assert.ok(/required/.test(launcher.open("").error));
    assert.ok(/no output/.test(launcher.open("x", { run: () => "" }).error) || launcher.open("x", { run: () => "" }).error);
  });

  await t("openScript passes args safely (single-quote escaped)", () => {
    const s = launcher.openScript("notepad", ["C:/t/it's a file.txt"]);
    assert.ok(/-ArgumentList/.test(s) && /it''s a file/.test(s), "doubles the inner quote");
  });

  await t("launcher.close by handle closes only a matching open window (gated)", async () => {
    const listOut = JSON.stringify([{ handle: 77, title: "Calculator", process: "ApplicationFrameHost" }]);
    let closedHandle = null;
    const run = (script) => {
      if (/Get-SgWindows \| ConvertTo/.test(script)) return listOut; // the LIST call (not the WIN32 fn definition)
      const m = script.match(/\$hwnd=\[IntPtr\](\d+)/); if (m) closedHandle = +m[1];
      return '{"ok":true}';
    };
    const r = await launcher.close({ pid: 5, name: "ApplicationFrameHost", title: "Calculator" }, { run, approve: async () => true });
    assert.ok(r.ok && closedHandle === 77, "closed the resolved window handle");
  });

  console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
