// DEPTH battery for lifeLog — 15 adversarial scenarios. One search fusing files +
// meeting/mail records + follow-ups (via universalRecall) with on-screen history.
// Sources are injected (searchFiles, screenQuery) and the records store points at an
// empty temp file, so it's $0/offline/hermetic. We assert source filtering, the
// screen path's crash-safety, ranking (score then recency), limit, and render.
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fri-life-"));
process.env.FRIDAY_RECORDS_FILE = path.join(dir, "records.json"); // empty → no stored records
const LL = require("../src/work/lifeLog");

let pass = 0, fail = 0;
const T = (name, fn) => { try { fn(); pass++; } catch (e) { fail++; console.log("FAIL ", name, "\n      ", String((e && e.message) || e).split("\n")[0]); } };

const fileHit = () => [{ name: "pricing.md", path: "/docs/pricing.md", snippet: "the pricing table" }];
const screenHit = () => [{ window: "Chrome — pricing", text: "competitor pricing page", when: "2026-06-10", at: 2000 }];

// ── query guard ──────────────────────────────────────────────────────────────
T("an empty query returns a gentle note", () => { const r = LL.search("   ", {}); assert.ok(/give me something/.test(r.note) && r.results.length === 0); });

// ── file path (via universalRecall, injected searchFiles) ────────────────────
T("finds a file via the injected file searcher", () => { const r = LL.search("pricing", { sources: ["file"], searchFiles: fileHit }); assert.ok(r.results.some((x) => x.kind === "file" && /pricing\.md/.test(x.title))); });
T("does not call files when the source is excluded", () => { let called = false; LL.search("pricing", { sources: ["screen"], searchFiles: () => { called = true; return fileHit(); }, screenQuery: () => [] }); assert.strictEqual(called, false); });

// ── screen path (injected screenQuery) ───────────────────────────────────────
T("finds an on-screen memory via the injected screen query", () => { const r = LL.search("pricing", { sources: ["screen"], screenQuery: screenHit }); assert.ok(r.results.some((x) => x.kind === "screen" && /Chrome/.test(x.title))); });
T("a screen result carries a trimmed detail and a timestamp", () => { const r = LL.search("pricing", { sources: ["screen"], screenQuery: screenHit }); const s = r.results.find((x) => x.kind === "screen"); assert.ok(/competitor pricing/.test(s.detail) && s.at === 2000); });
T("a throwing screenQuery doesn't crash the search", () => { const r = LL.search("x", { sources: ["screen"], screenQuery: () => { throw new Error("no display"); } }); assert.deepStrictEqual(r.results, []); });
T("screenQuery receives the since/limit options", () => { let opts = null; LL.search("x", { sources: ["screen"], since: "2026-06-01", limit: 5, screenQuery: (q, o) => { opts = o; return []; } }); assert.strictEqual(opts.since, "2026-06-01"); assert.strictEqual(opts.limit, 5); });

// ── fusion + ranking ─────────────────────────────────────────────────────────
T("fuses file and screen hits in one result set", () => { const r = LL.search("pricing", { searchFiles: fileHit, screenQuery: screenHit }); const kinds = r.results.map((x) => x.kind); assert.ok(kinds.includes("file") && kinds.includes("screen")); });
T("within a score tier, a timestamped hit sorts ahead of one without", () => { const r = LL.search("pricing", { searchFiles: fileHit, screenQuery: screenHit }); assert.strictEqual(r.results[0].kind, "screen"); });
T("total reflects everything found", () => { const r = LL.search("pricing", { searchFiles: fileHit, screenQuery: screenHit }); assert.strictEqual(r.total, 2); });
T("limit caps the results", () => { const many = () => Array.from({ length: 10 }, (_, i) => ({ window: "w" + i, text: "t", when: "2026-06-10", at: i })); const r = LL.search("t", { sources: ["screen"], limit: 3, screenQuery: many }); assert.strictEqual(r.results.length, 3); });
T("no stored records means no meeting/mail noise", () => { const r = LL.search("anything", { searchFiles: () => [], screenQuery: () => [] }); assert.strictEqual(r.total, 0); });

// ── render ───────────────────────────────────────────────────────────────────
T("render reports an empty life-log search", () => assert.ok(/Nothing across your life-log/.test(LL.render(LL.search("zzz", { searchFiles: () => [], screenQuery: () => [] })))));
T("render tags each hit with its kind", () => { const r = LL.search("pricing", { searchFiles: fileHit, screenQuery: screenHit }); const txt = LL.render(r); assert.ok(/\[file\]/.test(txt) && /\[screen\]/.test(txt)); });
T("render includes the hit count headline", () => { const r = LL.search("pricing", { searchFiles: fileHit, screenQuery: screenHit }); assert.ok(/2 hit\(s\)/.test(LL.render(r))); });

console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
