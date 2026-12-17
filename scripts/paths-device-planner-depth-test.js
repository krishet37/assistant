// DEPTH battery for friday/paths + desktop/deviceInfo.summarize + desktop/planner —
// 18 scenarios. paths: one place that decides where data lives (env override, atomic
// JSON write, cross-process lock). deviceInfo.summarize: pure spec line. planner:
// goal -> model-proposed desktop plan (llm injected). Hermetic temp + injected model.
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fri-pa-"));
process.env.FRIDAY_DATA_DIR = dir;
const P = require("../src/friday/paths");
const DI = require("../src/desktop/deviceInfo");
const PL = require("../src/desktop/planner");

let pass = 0, fail = 0;
const seq = [];
const A = (name, fn) => seq.push([name, fn]);
const T = (name, fn) => seq.push([name, fn]);

// ── paths ────────────────────────────────────────────────────────────────────
T("dataDir honours FRIDAY_DATA_DIR", () => assert.strictEqual(P.dataDir({ FRIDAY_DATA_DIR: dir }), path.resolve(dir)));
T("dataDir defaults under the repo when unset", () => assert.ok(/[\\/]data$/.test(P.dataDir({}))));
T("dataPath joins under the data dir and creates the parent", () => { const p = P.dataPath("records", "followups.json"); assert.ok(p.startsWith(dir) && fs.existsSync(path.dirname(p))); });
T("outDir creates and returns an output folder", () => { const o = P.outDir(); assert.ok(fs.existsSync(o)); });
T("writeJson + readJson round-trip", () => { const f = path.join(dir, "x.json"); P.writeJson(f, { a: 1, b: [2, 3] }); assert.deepStrictEqual(P.readJson(f), { a: 1, b: [2, 3] }); });
T("writeJson is atomic — no stray .tmp left behind", () => { const f = path.join(dir, "atomic.json"); P.writeJson(f, { ok: true }); const leftovers = fs.readdirSync(dir).filter((n) => /atomic\.json\.\d+\.tmp$/.test(n)); assert.strictEqual(leftovers.length, 0); });
T("readJson returns the fallback for a missing file", () => assert.deepStrictEqual(P.readJson(path.join(dir, "nope.json"), { d: 1 }), { d: 1 }));
T("readJson returns the fallback for corrupt JSON", () => { const f = path.join(dir, "bad.json"); fs.writeFileSync(f, "{not json"); assert.strictEqual(P.readJson(f, null), null); });
T("withLock runs the function and returns its value", () => { const f = path.join(dir, "locked.json"); const v = P.withLock(f, () => 42); assert.strictEqual(v, 42); });
T("withLock releases the lock afterwards (re-lockable)", () => { const f = path.join(dir, "relock.json"); P.withLock(f, () => 1); const v = P.withLock(f, () => 2); assert.strictEqual(v, 2); });

// ── deviceInfo.summarize (pure) ──────────────────────────────────────────────
const INFO = { osName: "Windows 11", arch: "x64", cpu: { cores: 8, model: "Ryzen 5" }, ram: { totalGib: 16 }, gpus: [{ name: "RTX 2050", vramGib: 4 }], disks: [{ drive: "C:", freeGib: 300, sizeGib: 500 }], batteryPct: 90 };
T("summarize names OS, CPU, RAM", () => { const s = DI.summarize(INFO); assert.ok(/Windows 11 \(x64\)/.test(s) && /8-core Ryzen 5/.test(s) && /16 GiB RAM/.test(s)); });
T("summarize includes the GPU with VRAM", () => assert.ok(/GPU: RTX 2050 4GiB/.test(DI.summarize(INFO))));
T("summarize includes disks and battery", () => { const s = DI.summarize(INFO); assert.ok(/C: 300\/500GiB free/.test(s) && /battery 90%/.test(s)); });
T("summarize omits optional sections when absent", () => { const s = DI.summarize({ platform: "linux", arch: "x64", cpu: { cores: 4, model: "x" }, ram: { totalGib: 8 } }); assert.ok(!/GPU/.test(s) && !/battery/.test(s)); });

// ── planner (llm injected) ───────────────────────────────────────────────────
A("planDesktop passes the goal to the model and returns its plan", async () => { let prompt; const r = await PL.planDesktop({ goal: "open chrome and search weather", screen: { width: 1920, height: 1080 }, llm: { structured: async (a) => { prompt = a.prompt; return { feasible: true, plan: [{ action: "launch", app: "chrome" }], note: "ok" }; } } }); assert.ok(/open chrome/.test(prompt) && r.feasible && r.plan.length === 1); });
A("planDesktop names the desktop_plan schema", async () => { let schemaName; await PL.planDesktop({ goal: "x", screen: { width: 1920, height: 1080 }, llm: { structured: async (a) => { schemaName = a.schemaName; return { feasible: false, plan: [], note: "n" }; } } }); assert.strictEqual(schemaName, "desktop_plan"); });
A("planDesktop surfaces an infeasible verdict", async () => { const r = await PL.planDesktop({ goal: "click the red button at a pixel I can't see", screen: { width: 1920, height: 1080 }, llm: { structured: async () => ({ feasible: false, plan: [], note: "need to see the screen" }) } }); assert.ok(r.feasible === false && /see the screen/.test(r.note)); });

(async () => { for (const [n, fn] of seq) { try { await fn(); pass++; } catch (e) { fail++; console.log("FAIL ", n, "\n      ", String((e && e.message) || e).split("\n")[0]); } } console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0); })();
