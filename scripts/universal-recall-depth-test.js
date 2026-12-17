// DEPTH battery for universalRecall — 16 adversarial scenarios. One search bar across
// files + meeting/mail records + follow-ups. Hermetic: the records store points at a
// temp file seeded via the records API; the file searcher is injected. We assert the
// query guard, each source path, kinds filtering, title-match scoring/ranking, limit,
// and render. No model, no real index.
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fri-ur-"));
process.env.FRIDAY_RECORDS_FILE = path.join(dir, "records.json");
process.env.FRIDAY_ME_NAME = "Madhav";
const UR = require("../src/work/universalRecall");
const records = require("../src/work/records");

// seed: a meeting whose title matches "Acme", and an open follow-up about "Acme"
records.saveMeeting({ title: "Acme pricing review", summary: "we discussed the Acme pricing", actionItems: [] }, { title: "Acme pricing review", date: "2026-06-10" });
records.addFollowUp({ what: "send the Acme contract", who: "Priya", direction: "mine" });

const fileHit = (q) => (/acme/i.test(q) ? [{ name: "acme-notes.md", path: "/docs/acme-notes.md", snippet: "pricing table for Acme" }] : []);
let pass = 0, fail = 0;
const T = (name, fn) => { try { fn(); pass++; } catch (e) { fail++; console.log("FAIL ", name, "\n      ", String((e && e.message) || e).split("\n")[0]); } };

// ── query guard ──────────────────────────────────────────────────────────────
T("an empty query returns a gentle note", () => { const r = UR.search("  ", {}); assert.ok(/give me something/.test(r.note) && r.results.length === 0); });

// ── source paths ─────────────────────────────────────────────────────────────
T("finds a meeting record by title", () => { const r = UR.search("Acme", { searchFiles: () => [] }); assert.ok(r.results.some((x) => x.kind === "meeting" && /Acme pricing/.test(x.title))); });
T("finds an open follow-up", () => { const r = UR.search("Acme", { searchFiles: () => [] }); assert.ok(r.results.some((x) => x.kind === "follow-up" && /contract/.test(x.title))); });
T("finds a file via the injected searcher", () => { const r = UR.search("Acme", { searchFiles: fileHit }); assert.ok(r.results.some((x) => x.kind === "file" && /acme-notes/.test(x.title))); });
T("a non-matching query finds nothing", () => { const r = UR.search("zebra", { searchFiles: fileHit }); assert.strictEqual(r.total, 0); });

// ── kinds filtering ──────────────────────────────────────────────────────────
T("kinds=['file'] searches only files", () => { const r = UR.search("Acme", { kinds: ["file"], searchFiles: fileHit }); assert.ok(r.results.every((x) => x.kind === "file")); });
T("kinds=['meeting'] excludes follow-ups and files", () => { const r = UR.search("Acme", { kinds: ["meeting"], searchFiles: fileHit }); assert.ok(r.results.every((x) => x.kind === "meeting")); });
T("kinds=['follow-up'] returns only follow-ups", () => { const r = UR.search("Acme", { kinds: ["follow-up"], searchFiles: fileHit }); assert.ok(r.results.length >= 1 && r.results.every((x) => x.kind === "follow-up")); });

// ── scoring / ranking ────────────────────────────────────────────────────────
T("a title-match meeting scores higher than a file", () => { const r = UR.search("Acme", { searchFiles: fileHit }); const mtg = r.results.find((x) => x.kind === "meeting"); const file = r.results.find((x) => x.kind === "file"); assert.ok(mtg.score > file.score); });
T("higher-scored results sort first", () => { const r = UR.search("Acme", { searchFiles: fileHit }); assert.ok(r.results[0].score >= r.results[r.results.length - 1].score); });
T("an open follow-up scores 2", () => { const r = UR.search("Acme", { kinds: ["follow-up"], searchFiles: () => [] }); assert.strictEqual(r.results[0].score, 2); });

// ── limit ────────────────────────────────────────────────────────────────────
T("limit caps the results", () => { const many = () => Array.from({ length: 10 }, (_, i) => ({ name: "acme" + i + ".txt", path: "/x/acme" + i + ".txt", snippet: "" })); const r = UR.search("Acme", { kinds: ["file"], limit: 3, searchFiles: many }); assert.strictEqual(r.results.length, 3); });
T("a throwing file searcher doesn't crash the search", () => { const r = UR.search("Acme", { kinds: ["file"], searchFiles: () => { throw new Error("no index"); } }); assert.deepStrictEqual(r.results, []); });

// ── render ───────────────────────────────────────────────────────────────────
T("render reports an empty search", () => assert.ok(/Nothing found/.test(UR.render(UR.search("zebra", { searchFiles: () => [] })))));
T("render tags a meeting hit", () => { const r = UR.search("Acme", { kinds: ["meeting"], searchFiles: () => [] }); assert.ok(/\[meeting\]/.test(UR.render(r))); });
T("render includes the total count", () => { const r = UR.search("Acme", { searchFiles: fileHit }); assert.ok(new RegExp(`Found ${r.total}`).test(UR.render(r))); });

console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
