#!/usr/bin/env node
// Hermetic tests for wave-D machine-power skills: whole-machine index (#16),
// maintenance engine (#17), machine time-machine (#20). Temp files / injected
// gatherers — no real disk scan, no hardware.
require("dotenv").config({ quiet: true });
const assert = require("assert");
const fs = require("fs"), os = require("os"), path = require("path");

let pass = 0, fail = 0;
const t = async (name, fn) => { try { await fn(); pass++; console.log(`PASS  ${name}`); } catch (e) { fail++; console.log(`FAIL  ${name}\n      ${e.message}`); } };

// ---- #16 machineIndex ----
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "friday-idx-"));
process.env.FRIDAY_INDEX_FILE = path.join(tmp, "index.json");
process.env.FRIDAY_FILE_ROOTS = tmp;
const mi = require("../src/work/machineIndex");

(async () => {
  fs.writeFileSync(path.join(tmp, "budget.md"), "The i2i foundation annual budget and quarterly report figures");
  fs.writeFileSync(path.join(tmp, "notes.txt"), "random meeting notes about the roadmap and timeline");
  fs.writeFileSync(path.join(tmp, "recipe.txt"), "tomato onion garlic pasta cooking steps");

  await t("index.build indexes file content, query recalls by content", () => {
    const b = mi.build({ roots: [tmp], exts: [".md", ".txt"] });
    assert.ok(b.indexedFiles === 3, JSON.stringify(b));
    const r = mi.query("budget figures");
    assert.ok(r.hits.length >= 1 && /budget\.md$/.test(r.hits[0].path), JSON.stringify(r.hits));
    assert.ok(/i2i foundation/.test(r.hits[0].snippet));
  });

  await t("index.query ranks by how many query tokens match", () => {
    const r = mi.query("roadmap timeline");
    assert.ok(/notes\.txt$/.test(r.hits[0].path), JSON.stringify(r.hits[0]));
  });

  await t("index.build is INCREMENTAL — unchanged files are reused, new ones added", () => {
    fs.writeFileSync(path.join(tmp, "new.txt"), "a brand new document about kubernetes");
    const b = mi.build({ roots: [tmp], exts: [".md", ".txt"] });
    assert.ok(b.reused >= 3 && b.indexedFiles === 1, JSON.stringify(b));
    assert.ok(mi.query("kubernetes").hits.length === 1);
  });

  await t("index.query DEEPENED — partial words and typos still find the file (fuzzy)", () => {
    const partial = mi.query("budg"); // prefix of "budget"
    assert.ok(partial.hits.some((h) => /budget\.md$/.test(h.path)), "partial 'budg' -> budget.md");
    const typo = mi.query("kubernetis"); // typo of kubernetes (edit distance 1)
    assert.ok(typo.hits.some((h) => /new\.txt$/.test(h.path)), "typo 'kubernetis' -> the kubernetes doc");
  });

  // ---- #17 maintenance ----
  const mnt = require("../src/work/maintenance");
  await t("maintenance.audit composes recommendations from reclaimable data", () => {
    const a = mnt.audit({ system: { ramUsedPct: 90 }, processes: [{ name: "chrome", ramMB: 1200, protected: false }], tempBytes: 300 * 1048576, duplicatesMB: 150, bigFiles: [{ mb: 800 }] });
    assert.ok(a.reclaimableMB === 450 && a.recommendations.length >= 3, JSON.stringify(a));
    assert.ok(/reclaimable/.test(a.summary));
  });
  await t("maintenance.audit on a tidy machine recommends nothing major", () => {
    const a = mnt.audit({ system: { ramUsedPct: 40 }, processes: [], tempBytes: 10 * 1048576 });
    assert.ok(a.recommendations.length === 0 && /tidy/.test(a.summary));
  });
  await t("maintenance.tempBytes sums file sizes (injected fs)", () => {
    const r = mnt.tempBytes({ dirs: ["/fake"], readdir: () => ["a", "b"], statSync: (p) => ({ isFile: () => true, size: 500 }) });
    assert.ok(r.bytes === 1000 && r.files === 2);
  });
  await t("SAFETY: cleanTemp is gated + only old files; declined deletes nothing", async () => {
    let deleted = 0;
    const old = Date.now() - 10 * 86400000, fresh = Date.now();
    const readdir = () => ["old.tmp", "fresh.tmp"];
    const statSync = (p) => ({ isFile: () => true, size: 100, mtimeMs: /old/.test(p) ? old : fresh });
    const r = await mnt.cleanTemp({ dirs: ["/t"], olderDays: 2, readdir, statSync, approve: async () => false, apply: () => deleted++ });
    assert.ok(r.declined && deleted === 0);
    const r2 = await mnt.cleanTemp({ dirs: ["/t"], olderDays: 2, readdir, statSync, approve: async () => true, apply: () => deleted++ });
    assert.ok(r2.ok && r2.removed === 1 && deleted === 1, "only the old file removed: " + JSON.stringify(r2));
  });
  await t("maintenance.startupApps parses the PowerShell output (injected)", () => {
    const r = mnt.startupApps({ run: () => JSON.stringify([{ Name: "Spotify", Command: "C:/spotify.exe", Location: "HKCU\\Run" }]) });
    assert.ok(r.count === 1 && r.apps[0].name === "Spotify");
  });

  // ---- #20 timeMachine ----
  process.env.FRIDAY_TIMELINE_FILE = path.join(tmp, "timeline.jsonl");
  delete require.cache[require.resolve("../src/work/timeMachine")];
  const tm = require("../src/work/timeMachine");
  await t("timeMachine.record + diff captures what changed between snapshots", () => {
    const s1 = tm.record(tm.gather({ system: { ramUsedPct: 50, disks: [{ freePct: 40 }] }, windows: ["Code", "Chrome"], processes: ["Code"] }));
    const s2 = tm.record(tm.gather({ system: { ramUsedPct: 80, disks: [{ freePct: 35 }] }, windows: ["Code", "Excel"], processes: ["Code"] }));
    const d = tm.diff(s1, s2);
    assert.ok(d.ramDelta === 30 && d.diskDelta === -5);
    assert.deepStrictEqual(d.windowsOpened, ["Excel"]);
    assert.deepStrictEqual(d.windowsClosed, ["Chrome"]);
  });
  await t("timeMachine.changesSince summarizes change since a time", () => {
    const d = tm.changesSince(0);
    assert.ok(/RAM \+?\d+%/.test(d.summary), d.summary);
  });
  await t("timeMachine.recallAround finds what was open near a time", () => {
    const r = tm.recallAround(Date.now());
    assert.ok(r.found && r.windows.includes("Code"));
  });
  await t("timeMachine.firstCrossed finds when a metric crossed a threshold", () => {
    const c = tm.firstCrossed("ramUsedPct", 75);
    assert.ok(c.value === 80);
  });

  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch {}
  console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
