// DEPTH battery for maintenance — 20 adversarial scenarios. Audit what's reclaimable
// (temp/cache, duplicates, big files, RAM hogs) and GATED-clean the safe stuff
// (temp dirs only, protect-list, approval). audit/tempBytes/cleanTemp all take
// injected data/fs/gate -> fully hermetic, no disk, no deletion. No model.
const assert = require("assert");
const M = require("../src/work/maintenance");

let pass = 0, fail = 0;
const seq = [];
const A = (name, fn) => seq.push([name, fn]);
const T = (name, fn) => seq.push([name, fn]);

// ── audit ────────────────────────────────────────────────────────────────────
T("audit recommends clearing a large temp pile", () => { const r = M.audit({ tempBytes: 300 * 1048576 }); assert.ok(r.recommendations.some((x) => /Clear temp/.test(x)) && r.tempMB === 300); });
T("a small temp pile is not flagged", () => { const r = M.audit({ tempBytes: 10 * 1048576 }); assert.ok(!r.recommendations.some((x) => /Clear temp/.test(x))); });
T("duplicates add to reclaimable and a recommendation", () => { const r = M.audit({ duplicatesMB: 50 }); assert.ok(r.reclaimableMB >= 50 && r.recommendations.some((x) => /duplicate/.test(x))); });
T("big files produce a review recommendation", () => { const r = M.audit({ bigFiles: [{ mb: 900 }, { mb: 400 }] }); assert.ok(r.recommendations.some((x) => /2 big file/.test(x) && /900MB/.test(x))); });
T("a heavy, unprotected process is flagged", () => { const r = M.audit({ processes: [{ name: "chrome", ramMB: 1500 }] }); assert.ok(r.recommendations.some((x) => /chrome is using 1500MB/.test(x))); });
T("a protected process is NEVER suggested for closing", () => { const r = M.audit({ processes: [{ name: "System", ramMB: 2000, protected: true }] }); assert.ok(!r.recommendations.some((x) => /close it/.test(x))); });
T("a light process is not flagged", () => { const r = M.audit({ processes: [{ name: "notepad", ramMB: 50 }] }); assert.ok(!r.recommendations.some((x) => /notepad/.test(x))); });
T("high RAM pressure is flagged", () => { const r = M.audit({ system: { ramUsedPct: 92 } }); assert.ok(r.recommendations.some((x) => /RAM is at 92%/.test(x))); });
T("a tidy machine reports nothing major", () => { const r = M.audit({}); assert.ok(/tidy/.test(r.summary) && r.recommendations.length === 0); });
T("reclaimable combines temp + duplicates", () => { const r = M.audit({ tempBytes: 100 * 1048576, duplicatesMB: 25 }); assert.strictEqual(r.reclaimableMB, 125); });
T("bigFiles are capped at 5 in the report", () => { const r = M.audit({ bigFiles: Array.from({ length: 9 }, (_, i) => ({ mb: 100 - i })) }); assert.strictEqual(r.bigFiles.length, 5); });

// ── tempBytes ────────────────────────────────────────────────────────────────
T("tempBytes sums file sizes over injected dirs", () => {
  const r = M.tempBytes({ dirs: ["/t"], readdir: () => ["a", "b"], statSync: () => ({ isFile: () => true, size: 1024 }) });
  assert.ok(r.bytes === 2048 && r.files === 2);
});
T("tempBytes ignores subdirectories", () => {
  const r = M.tempBytes({ dirs: ["/t"], readdir: () => ["a", "sub"], statSync: (p) => ({ isFile: () => !/sub$/.test(p), size: 500 }) });
  assert.ok(r.files === 1 && r.bytes === 500);
});
T("tempBytes survives an unreadable dir", () => {
  const r = M.tempBytes({ dirs: ["/bad"], readdir: () => { throw new Error("EACCES"); } });
  assert.ok(r.bytes === 0 && r.files === 0);
});

// ── cleanTemp (gated) ────────────────────────────────────────────────────────
const fakeFs = (ages) => ({ dirs: ["/t"], readdir: () => Object.keys(ages), statSync: (p) => { const name = p.split(/[\\/]/).pop(); return { isFile: () => true, size: 1048576, mtimeMs: ages[name] }; } });
T("cleanTemp with nothing old says so", async () => {
  const r = await M.cleanTemp({ ...fakeFs({ "fresh.tmp": Date.now() }), olderDays: 2, approve: async () => true });
  assert.ok(r.ok && r.removed === 0 && /no old temp/.test(r.message));
});
T("cleanTemp declines when the gate says no", async () => {
  const r = await M.cleanTemp({ ...fakeFs({ "old.tmp": 0 }), olderDays: 2, approve: async () => false });
  assert.ok(r.declined && !r.ok && r.wouldFreeMB === 1);
});
T("cleanTemp deletes old files on approval (injected unlink)", async () => {
  const deleted = [];
  const r = await M.cleanTemp({ ...fakeFs({ "old.tmp": 0, "fresh.tmp": Date.now() }), olderDays: 2, approve: async () => true, apply: (f) => deleted.push(f) });
  assert.ok(r.ok && r.removed === 1 && /old\.tmp$/.test(deleted[0]));
});
T("cleanTemp skips a locked file without crashing", async () => {
  const r = await M.cleanTemp({ ...fakeFs({ "old.tmp": 0 }), olderDays: 2, approve: async () => true, apply: () => { throw new Error("locked"); } });
  assert.ok(r.ok && r.removed === 0 && r.attempted === 1);
});

// ── tempDirs ─────────────────────────────────────────────────────────────────
T("tempDirs returns a de-duplicated list of real temp roots", () => { const d = M.tempDirs(); assert.ok(Array.isArray(d) && d.length >= 1 && new Set(d).size === d.length); });

(async () => { for (const [n, fn] of seq) { try { await fn(); pass++; } catch (e) { fail++; console.log("FAIL ", n, "\n      ", String((e && e.message) || e).split("\n")[0]); } } console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0); })();
