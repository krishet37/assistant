#!/usr/bin/env node
// Hermetic tests for wave-E: event engine (#19) and command runner (#18).
// Pure/injected — no real file-watch, no shell execution.
require("dotenv").config({ quiet: true });
const assert = require("assert");
let pass = 0, fail = 0;
const t = async (name, fn) => { try { await fn(); pass++; console.log(`PASS  ${name}`); } catch (e) { fail++; console.log(`FAIL  ${name}\n      ${e.message}`); } };

// ---- #19 eventEngine ----
const ev = require("../src/work/eventEngine");
(async () => {
  await t("detectEvents: files added/removed, processes, windows, clipboard", () => {
    const prev = { files: { Downloads: ["a.txt"] }, processes: ["chrome"], windows: ["Chrome"], clipboard: "old" };
    const curr = { files: { Downloads: ["a.txt", "invoice.pdf"] }, processes: ["chrome", "excel"], windows: ["Chrome", "Excel"], clipboard: "new" };
    const e = ev.detectEvents(prev, curr);
    assert.ok(e.some((x) => x.type === "file_added" && x.name === "invoice.pdf"));
    assert.ok(e.some((x) => x.type === "process_started" && x.name === "excel"));
    assert.ok(e.some((x) => x.type === "window_opened" && x.title === "Excel"));
    assert.ok(e.some((x) => x.type === "clipboard_changed" && x.value === "new"));
  });

  await t("matchRules: fires only on matching trigger (where + regex match)", () => {
    const events = [{ type: "file_added", dir: "Downloads", name: "invoice_2026.pdf" }, { type: "file_added", dir: "Desktop", name: "notes.txt" }];
    const rules = [{ name: "file-invoices", on: { type: "file_added", where: "Downloads", match: "invoice.*\\.pdf" }, do: { type: "notify", message: "invoice arrived" } }];
    const fired = ev.matchRules(events, rules);
    assert.strictEqual(fired.length, 1);
    assert.strictEqual(fired[0].event.name, "invoice_2026.pdf");
  });

  await t("tick: combines detect + match in one step", () => {
    const r = ev.tick({ processes: [] }, { processes: ["notepad"] }, [{ on: { type: "process_started", match: "notepad" }, do: { type: "log" } }]);
    assert.ok(r.events.length === 1 && r.fired.length === 1);
  });

  await t("runFired: EXECUTES matched actions via injected handlers; reports unknown types", async () => {
    const fired = [
      { rule: "r1", event: { type: "file_added", name: "x.pdf" }, action: { type: "notify", message: "got it" } },
      { rule: "r2", event: { type: "process_started", name: "p" }, action: { type: "mystery" } },
    ];
    let notified = null;
    const r = await ev.runFired(fired, { notify: (a) => (notified = a.message, "done") });
    assert.ok(r[0].ran && notified === "got it" && r[0].result === "done");
    assert.ok(!r[1].ran && /no handler/.test(r[1].reason));
  });
  await t("runFired: a throwing handler is caught, not fatal", async () => {
    const r = await ev.runFired([{ rule: "r", event: {}, action: { type: "boom" } }], { boom: () => { throw new Error("nope"); } });
    assert.ok(!r[0].ran && /nope/.test(r[0].error));
  });

  await t("validateRule: rejects malformed rules", () => {
    assert.ok(!ev.validateRule({ on: { type: "nope" }, do: {} }).ok);
    assert.ok(!ev.validateRule({ on: { type: "file_added" } }).ok); // no do
    assert.ok(ev.validateRule({ on: { type: "file_added" }, do: { type: "notify" } }).ok);
  });

  // ---- #18 commandRunner ----
  const cr = require("../src/work/commandRunner");
  await t("classify: catastrophic commands are BLOCKED", () => {
    for (const bad of ["format C:", "diskpart", "rm -rf /", "shutdown /s", "Remove-Item -Recurse -Force C:\\", "Format-Volume -DriveLetter C", "netsh advfirewall set allprofiles state off"]) {
      assert.strictEqual(cr.classify(bad).level, "blocked", bad);
    }
  });
  await t("classify: state-changing commands are CAUTION", () => {
    for (const c of ["del notes.txt", "npm install left-pad", "move a.txt b.txt", "reg add HKCU\\x", "taskkill /im chrome.exe"]) {
      assert.strictEqual(cr.classify(c).level, "caution", c);
    }
  });
  await t("classify: read-only commands are SAFE", () => {
    for (const c of ["dir", "echo hi", "Get-Process", "ipconfig", "whoami"]) assert.strictEqual(cr.classify(c).level, "safe", c);
  });

  await t("SAFETY: run REFUSES a blocked command without any approval or exec", async () => {
    let ran = false;
    const r = await cr.run({ command: "format C:", approve: async () => true, exec: () => (ran = true, { code: 0 }) });
    assert.ok(r.blocked && !ran && /REFUSED/.test(r.message));
  });
  await t("SAFETY: run on a caution command is GATED; declined doesn't exec", async () => {
    let ran = false;
    const r = await cr.run({ command: "del x.txt", approve: async () => false, exec: () => (ran = true, { code: 0 }) });
    assert.ok(r.declined && !ran);
  });
  await t("run executes on approval and returns stdout/code", async () => {
    const r = await cr.run({ command: "echo hello", approve: async () => true, exec: () => ({ stdout: "hello\n", code: 0 }) });
    assert.ok(r.ok && r.code === 0 && /hello/.test(r.stdout) && r.level === "safe");
  });
  await t("preview describes what a command AFFECTS (DEEPENED)", () => {
    const p = cr.preview("Remove-Item C:\\temp\\old.log; reg add HKCU\\x; npm install left-pad");
    assert.ok(p.affects.some((a) => a.kind === "files/paths" && a.items.some((i) => /old\.log/.test(i))));
    assert.ok(p.affects.some((a) => a.kind === "registry") && p.affects.some((a) => /software/.test(a.kind)));
    assert.strictEqual(p.level, "caution");
  });
  await t("allowlist: a command not matching the allowlist is REFUSED (DEEPENED)", async () => {
    let ran = false;
    const no = await cr.run({ command: "npm install x", allow: ["^git (status|log)"], approve: async () => true, exec: () => (ran = true, {}) });
    assert.ok(no.blocked && /allowlist/.test(no.reason) && !ran);
    const yes = await cr.run({ command: "git status", allow: ["^git (status|log)"], approve: async () => true, exec: () => ({ stdout: "clean", code: 0 }) });
    assert.ok(yes.ok);
  });

  await t("run dryRun returns the command without executing", async () => {
    let ran = false;
    const r = await cr.run({ command: "npm install x", approve: async () => true, dryRun: true, exec: () => (ran = true, {}) });
    assert.ok(r.dryRun && !ran && /npm install x/.test(r.wouldRun));
  });

  console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
