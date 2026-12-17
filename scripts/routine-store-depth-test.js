// DEPTH battery for desktop/routineStore — 15 scenarios. Named "good morning" macros:
// a durable store of ordered plain-English sub-goals. parseSteps splits free text;
// save/get/list/forget/recordRun persist. Hermetic temp file (FRIDAY_ROUTINES_FILE).
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fri-rt-"));
process.env.FRIDAY_ROUTINES_FILE = path.join(dir, "routines.json");
const RS = require("../src/desktop/routineStore");

let pass = 0, fail = 0;
const T = (name, fn) => { try { fn(); pass++; } catch (e) { fail++; console.log("FAIL ", name, "\n      ", String((e && e.message) || e).split("\n")[0]); } };

// ── parseSteps ───────────────────────────────────────────────────────────────
T("parseSteps splits on commas", () => assert.deepStrictEqual(RS.parseSteps("open notepad, free up RAM"), ["open notepad", "free up RAM"]));
T("parseSteps splits on ' then '", () => assert.deepStrictEqual(RS.parseSteps("open notepad then free up RAM"), ["open notepad", "free up RAM"]));
T("parseSteps splits a trailing ' and '", () => assert.deepStrictEqual(RS.parseSteps("open notepad and free up RAM"), ["open notepad", "free up RAM"]));
T("parseSteps handles a three-part mix", () => assert.deepStrictEqual(RS.parseSteps("open notepad, set up my layout and free up RAM"), ["open notepad", "set up my layout", "free up RAM"]));
T("parseSteps of blank is empty", () => assert.deepStrictEqual(RS.parseSteps("   "), []));

// ── save ─────────────────────────────────────────────────────────────────────
T("save requires a name", () => assert.ok(/name is required/.test(RS.save("", "open notepad").error)));
T("save requires at least one step", () => assert.ok(/at least one step/.test(RS.save("empty", "   ").error)));
T("save stores parsed steps from a body", () => { const r = RS.save("start work", "open notepad, free up RAM"); assert.ok(r.ok && r.steps.length === 2); });
T("save accepts an explicit steps array", () => { const r = RS.save("arr", ["a", "b", "  "]); assert.deepStrictEqual(r.steps, ["a", "b"]); });

// ── get / list / forget / recordRun ──────────────────────────────────────────
T("get returns a saved routine (case-insensitive)", () => { RS.save("Morning", "open mail"); assert.ok(RS.get("morning").steps[0] === "open mail"); });
T("get of an unknown routine is null", () => assert.strictEqual(RS.get("nope"), null));
T("list returns all saved routines", () => { const names = RS.list().map((r) => r.name); assert.ok(names.includes("start work") && names.includes("Morning")); });
T("recordRun increments the run count", () => { RS.save("counted", "do x"); RS.recordRun("counted"); const r = RS.recordRun("counted"); assert.strictEqual(r.runs, 2); });
T("re-saving a routine preserves its run count", () => { RS.save("keep", "do x"); RS.recordRun("keep"); const r = RS.save("keep", "do y"); assert.ok(RS.get("keep").runs === 1 && r.steps[0] === "do y"); });
T("forget removes a routine and reports it existed", () => { RS.save("temp", "do x"); assert.ok(RS.forget("temp") === true && RS.get("temp") === null); });

console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
