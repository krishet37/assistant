#!/usr/bin/env node
// Hermetic tests for named window layouts (src/desktop/layouts.js) — the Jarvis
// "save/restore my workspace" feature. Temp store + injected PowerShell runner,
// so there's no OS. Proves: save captures real windows, restore MOVES the
// matching live windows back (by title then process), a window that isn't open
// is skipped not errored, and list/forget work.
require("dotenv").config({ quiet: true });
const assert = require("assert");
const os = require("os"), path = require("path"), fs = require("fs");

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "friday-layouts-"));
process.env.FRIDAY_LAYOUTS_FILE = path.join(tmp, "layouts.json");
const layouts = require("../src/desktop/layouts");

let pass = 0, fail = 0;
const t = async (name, fn) => { try { await fn(); pass++; console.log(`PASS  ${name}`); } catch (e) { fail++; console.log(`FAIL  ${name}\n      ${e.message}`); } };

// A fake window list (what windowControl.list parses from PowerShell).
const WINS = (arr) => JSON.stringify(arr);
const SNAPSHOT = [
  { handle: 11, title: "VS Code", process: "Code", minimized: false, active: true, x: 0, y: 0, w: 900, h: 1040 },
  { handle: 22, title: "Chrome", process: "chrome", minimized: false, active: false, x: 900, y: 0, w: 1020, h: 1040 },
  { handle: 33, title: "Program Manager", process: "explorer", minimized: false, active: false, x: 0, y: 0, w: 1920, h: 1080 },
];

(async () => {
  await t("save: captures the real windows (excludes shell/minimized)", () => {
    const r = layouts.save("work", { run: (s) => (/Get-SgWindows \| ConvertTo/.test(s) ? WINS(SNAPSHOT) : "{}") });
    assert.ok(r.ok, r.error);
    assert.strictEqual(r.count, 2); // Program Manager excluded
  });

  await t("save: refuses an empty name / no windows", () => {
    assert.ok(/name is required/.test(layouts.save("", {}).error));
    assert.ok(/no open windows/.test(layouts.save("x", { run: (s) => (/Get-SgWindows/.test(s) ? "[]" : "{}") }).error));
  });

  await t("list: shows the saved layout with its window count", () => {
    const l = layouts.list();
    const work = l.find((x) => x.name === "work");
    assert.ok(work && work.windows === 2);
  });

  await t("restore: MOVES each matching live window back to saved coords", async () => {
    const moves = [];
    const run = (s) => {
      if (/Get-SgWindows \| ConvertTo/.test(s)) return WINS(SNAPSHOT.map((w) => ({ ...w, x: 5, y: 5, w: 400, h: 400 }))); // windows currently elsewhere
      const m = s.match(/MoveWindow\(\$hwnd, (-?\d+), (-?\d+), (\d+), (\d+)/);
      if (m) moves.push(m.slice(1, 5).map(Number));
      return '{"ok":true}';
    };
    const r = await layouts.restore("work", { run });
    assert.ok(r.ok, JSON.stringify(r));
    assert.strictEqual(r.restored.length, 2);
    // VS Code should be moved back to 0,0,900,1040
    assert.ok(moves.some((mv) => mv[0] === 0 && mv[2] === 900), "VS Code restored to its saved rect");
    assert.ok(moves.some((mv) => mv[0] === 900 && mv[2] === 1020), "Chrome restored to its saved rect");
  });

  await t("restore: a window that isn't open is SKIPPED and reported, not an error", async () => {
    const run = (s) => (/Get-SgWindows \| ConvertTo/.test(s) ? WINS([SNAPSHOT[0]]) : '{"ok":true}'); // only VS Code open now
    const r = await layouts.restore("work", { run });
    assert.ok(r.ok, JSON.stringify(r)); // VS Code still restored
    assert.deepStrictEqual(r.restored, ["VS Code"]);
    assert.deepStrictEqual(r.missing, ["Chrome"]); // Chrome gone -> reported
  });

  await t("restore: matches by PROCESS when the title changed", async () => {
    // Chrome's title changes with the active tab; match by process instead.
    const run = (s) => {
      if (/Get-SgWindows \| ConvertTo/.test(s)) return WINS([{ handle: 99, title: "New Tab - Google Chrome", process: "chrome", minimized: false, x: 0, y: 0, w: 100, h: 100 }]);
      return '{"ok":true}';
    };
    const r = await layouts.restore("work", { run });
    assert.ok(r.restored.includes("New Tab - Google Chrome"), "matched Chrome by process despite a different title");
  });

  await t("restore: unknown layout name gives a helpful error", async () => {
    const r = await layouts.restore("nope", {});
    assert.ok(/no layout called/.test(r.error) && /work/.test(r.error));
  });

  await t("forget: removes a saved layout", () => {
    assert.strictEqual(layouts.forget("work"), true);
    assert.strictEqual(layouts.list().length, 0);
  });

  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch {}
  console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
