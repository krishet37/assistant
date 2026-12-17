// DEPTH battery for workspaces — 19 adversarial scenarios. Separate streams of work
// (Walmart Vriddhi vs Initiatives) must never bleed into each other: classify by
// keyword, fall back to the catch-all, resolve a workspace by id/name/prefix,
// honour an item's own tag over keywords, and read custom workspaces from the
// profile. Over a temp data dir (defaults), with a seeded profile for custom. No model.
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "friday-ws-"));
process.env.FRIDAY_DATA_DIR = TMP;
const WS = require("../src/friday/workspaces");
const profile = require("../src/friday/profile");
const reset = () => { try { fs.writeFileSync(path.join(TMP, "profile.json"), "{}"); } catch {} };

let pass = 0, fail = 0;
const T = (name, fn) => { try { reset(); fn(); pass++; } catch (e) { fail++; console.log("FAIL ", name, "\n      ", String((e && e.message) || e).split("\n")[0]); } };

// ── defaults + classify ──────────────────────────────────────────────────────
T("defaults are Walmart Vriddhi + Initiatives, keywords lower-cased", () => { const l = WS.list(); assert.ok(l.find((w) => w.id === "walmart-vriddhi") && l.find((w) => w.id === "initiatives")); assert.ok(l[0].keywords.includes("walmart")); });
T("text mentioning Walmart classifies to walmart-vriddhi", () => assert.strictEqual(WS.classify("Walmart Vriddhi weekly sync"), "walmart-vriddhi"));
T("the keyword 'vriddhi' alone classifies there too", () => assert.strictEqual(WS.classify("vriddhi onboarding"), "walmart-vriddhi"));
T("keyword match is case-insensitive", () => assert.strictEqual(WS.classify("WALMART review"), "walmart-vriddhi"));
T("unrelated text falls to the catch-all", () => assert.strictEqual(WS.classify("quarterly board meeting"), "initiatives"));
T("empty text falls to the catch-all", () => assert.strictEqual(WS.classify(""), "initiatives"));
T("fallback is the first keyword-less workspace", () => assert.strictEqual(WS.fallback(), "initiatives"));

// ── find ─────────────────────────────────────────────────────────────────────
T("find by exact id", () => assert.strictEqual(WS.find("walmart-vriddhi").id, "walmart-vriddhi"));
T("find by full name (case-insensitive)", () => assert.strictEqual(WS.find("walmart vriddhi").id, "walmart-vriddhi"));
T("find by name prefix 'walmart'", () => assert.strictEqual(WS.find("walmart").id, "walmart-vriddhi"));
T("find by id prefix 'init'", () => assert.strictEqual(WS.find("init").id, "initiatives"));
T("find on nonsense → null", () => assert.strictEqual(WS.find("nope-xyz"), null));
T("name(id) returns the display name", () => assert.strictEqual(WS.name("walmart-vriddhi"), "Walmart Vriddhi"));

// ── of(item) ─────────────────────────────────────────────────────────────────
T("an item's own valid workspace tag wins", () => assert.strictEqual(WS.of({ workspace: "walmart-vriddhi", what: "unrelated text" }), "walmart-vriddhi"));
T("an item with no tag is classified by its fields", () => assert.strictEqual(WS.of({ subject: "Walmart PO follow-up" }), "walmart-vriddhi"));
T("an unknown tag is ignored and the item re-classified", () => assert.strictEqual(WS.of({ workspace: "ghost-ws", what: "board review" }), "initiatives"));

// ── current / setCurrent ─────────────────────────────────────────────────────
T("current defaults to the first workspace when none is set", () => assert.strictEqual(WS.current(), "walmart-vriddhi"));
T("setCurrent persists, and rejects an unknown id", () => { assert.strictEqual(WS.setCurrent("initiatives"), "initiatives"); assert.strictEqual(WS.current(), "initiatives"); assert.throws(() => WS.setCurrent("nope"), /no workspace/); });

// ── custom workspaces from the profile ───────────────────────────────────────
T("custom workspaces in the profile replace the defaults", () => { reset(); profile.save({ workspaces: [{ id: "ops", name: "Operations", keywords: ["logistics", "ops"] }, { id: "misc", name: "Misc", keywords: [] }] }); const l = WS.list(); assert.ok(l.length === 2 && l[0].id === "ops"); assert.strictEqual(WS.classify("logistics planning"), "ops"); assert.strictEqual(WS.classify("anything else"), "misc"); });

console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
