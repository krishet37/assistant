// DEPTH battery for uia + visibleActor — 24 scenarios. UIA perceive/act (element
// tree read + invoke/set by name) with the runner injected, and the "watch it work"
// visible-automation layer (glide/narrate/act) with every dep injected. No real UI.
const assert = require("assert");
const UIA = require("../src/desktop/uia");
const VA = require("../src/desktop/visibleActor");

let pass = 0, fail = 0;
const seq = [];
const A = (name, fn) => seq.push([name, fn]);
const T = (name, fn) => seq.push([name, fn]);

// ── uia.perceive ─────────────────────────────────────────────────────────────
T("perceive parses elements and adds stable refs", () => { const p = UIA.perceive({ run: () => JSON.stringify({ window: "Notepad", elements: [{ type: "Button", name: "Save", x: 10, y: 20, w: 40, h: 12 }] }) }); assert.ok(p.elements[0].ref === "e1" && p.elements[0].name === "Save" && p.elements[0].x === 10); });
T("perceive keeps a non-empty value (field text / toggle state)", () => { const p = UIA.perceive({ run: () => JSON.stringify({ elements: [{ type: "Edit", name: "Qty", value: "7" }] }) }); assert.strictEqual(p.elements[0].value, "7"); });
T("perceive drops an empty value", () => { const p = UIA.perceive({ run: () => JSON.stringify({ elements: [{ type: "Edit", name: "Qty", value: "" }] }) }); assert.ok(!("value" in p.elements[0])); });
T("perceive surfaces a runner failure", () => { const p = UIA.perceive({ run: () => { throw new Error("uia down"); } }); assert.ok(/UIA perceive failed/.test(p.error)); });
T("perceive surfaces unparseable output", () => { const p = UIA.perceive({ run: () => "not json" }); assert.ok(/unparseable/.test(p.error)); });
T("perceive surfaces an error payload from the script", () => { const p = UIA.perceive({ run: () => '{"error":"window not found"}' }); assert.ok(/window not found/.test(p.error)); });

// ── uia.act ──────────────────────────────────────────────────────────────────
T("act rejects an unknown verb", () => { const r = UIA.act({ verb: "smash", name: "Save", run: () => "" }); assert.ok(/verb must be one of/.test(r.error)); });
T("act requires an element name", () => { const r = UIA.act({ verb: "invoke", run: () => "" }); assert.ok(/element name is required/.test(r.error)); });
T("act returns the script's ok result", () => { const r = UIA.act({ verb: "invoke", name: "Save", run: () => '{"ok":true}' }); assert.ok(r.ok); });
T("act surfaces a runner exception", () => { const r = UIA.act({ verb: "invoke", name: "Save", run: () => { throw new Error("boom"); } }); assert.ok(!r.ok && /UIA act failed/.test(r.error)); });
T("actScript builds setValue with the value", () => assert.ok(/SetValue\('hello'\)/.test(UIA.actScript("Win", { verb: "setValue", name: "Field", value: "hello" }))));
T("VERBS covers invoke/select/toggle/expand/setValue", () => assert.ok(["invoke", "select", "toggle", "expand", "setValue"].every((v) => UIA.VERBS.has(v))));

// ── visibleActor.findEl / center (pure) ──────────────────────────────────────
T("findEl matches an exact name first", () => { const el = VA.findEl([{ name: "Save As" }, { name: "Save" }], "Save"); assert.strictEqual(el.name, "Save"); });
T("findEl falls back to a substring match", () => { const el = VA.findEl([{ name: "Save As…" }], "save as"); assert.ok(el); });
T("findEl returns null when nothing matches", () => assert.strictEqual(VA.findEl([{ name: "Open" }], "Save"), null));
T("center computes the element midpoint", () => assert.deepStrictEqual(VA.center({ x: 10, y: 20, w: 40, h: 20 }), { x: 30, y: 30 }));

// ── visibleActor.guide ───────────────────────────────────────────────────────
A("guide points the cursor at a found element", async () => { const moves = []; const r = await VA.guide("Save", { perceive: async () => ({ elements: [{ name: "Save", x: 10, y: 20, w: 40, h: 10 }] }), move: async (x, y) => { moves.push([x, y]); return { ok: true }; } }); assert.ok(r.ok && r.element === "Save" && moves.length === 1); });
A("guide errors when the element is missing", async () => { const r = await VA.guide("Nope", { perceive: async () => ({ elements: [] }), move: async () => ({ ok: true }) }); assert.ok(!r.ok && /couldn't find/.test(r.error)); });
A("guide errors when an element has no coordinates", async () => { const r = await VA.guide("Save", { perceive: async () => ({ elements: [{ name: "Save" }] }), move: async () => ({ ok: true }) }); assert.ok(!r.ok && /no coordinates/.test(r.error)); });

// ── visibleActor.watchItWork ─────────────────────────────────────────────────
const fastSleep = async () => {};
A("watchItWork runs a sequence visibly", async () => { const acted = []; const r = await VA.watchItWork([{ verb: "invoke", name: "Save" }], { perceive: async () => ({ elements: [{ name: "Save", type: "Button", x: 1, y: 1, w: 2, h: 2 }] }), move: async () => ({ ok: true }), act: async (a) => { acted.push(a.verb); return { ok: true }; }, sleep: fastSleep }); assert.ok(r.ok && r.ran === 1 && acted[0] === "invoke"); });
A("watchItWork stops at the first failing step", async () => { const r = await VA.watchItWork([{ verb: "invoke", name: "A" }, { verb: "invoke", name: "B" }], { perceive: async () => ({ elements: [{ name: "A", x: 1, y: 1 }] }), move: async () => ({ ok: true }), act: async () => ({ ok: true }), sleep: fastSleep }); assert.ok(!r.ok && r.failedStep === 2); });
A("watchItWork handles a keyboard step with no element", async () => { let acted; const r = await VA.watchItWork([{ verb: "key", value: "^s" }], { perceive: async () => ({ elements: [] }), act: async (a) => { acted = a; return { ok: true }; }, sleep: fastSleep }); assert.ok(r.ok && acted.verb === "key"); });
A("watchItWork rejects an empty plan", async () => { const r = await VA.watchItWork([], {}); assert.ok(!r.ok && /no steps/.test(r.error)); });

// ── visibleActor.autoFill ────────────────────────────────────────────────────
A("autoFill fills each field and reports counts", async () => { const typed = []; const r = await VA.autoFill([{ field: "Name", value: "Madhav" }], { perceive: async () => ({ elements: [{ name: "Name", x: 1, y: 1, w: 2, h: 2 }] }), move: async () => ({ ok: true }), focus: async () => ({ ok: true }), type: async (v) => { typed.push(v); return { ok: true }; }, sleep: fastSleep }); assert.ok(r.ok && r.filled === 1 && typed[0] === "Madhav"); });
A("autoFill marks a missing field not-ok but continues", async () => { const r = await VA.autoFill([{ field: "Ghost", value: "x" }], { perceive: async () => ({ elements: [] }), type: async () => ({ ok: true }), sleep: fastSleep }); assert.ok(!r.ok && r.fields[0].ok === false); });

(async () => { for (const [n, fn] of seq) { try { await fn(); pass++; } catch (e) { fail++; console.log("FAIL ", n, "\n      ", String((e && e.message) || e).split("\n")[0]); } } console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0); })();
