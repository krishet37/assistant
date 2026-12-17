// DEPTH battery for desktop/screenIntel — 13 scenarios. The FREE "read my screen"
// layer: pure over a uia.perceive() result, it extracts buttons, fields (+values),
// entities, and on-screen numbers, with a plain summary and basic stats. No vision
// model, no OS — just the accessibility tree passed in.
const assert = require("assert");
const SIn = require("../src/desktop/screenIntel");

let pass = 0, fail = 0;
const T = (name, fn) => { try { fn(); pass++; } catch (e) { fail++; console.log("FAIL ", name, "\n      ", String((e && e.message) || e).split("\n")[0]); } };

const perceived = {
  window: "Invoice - App",
  elements: [
    { type: "Button", name: "Save" },
    { type: "MenuItem", name: "File" },
    { type: "Edit", name: "Email", value: "priya@co.com" },
    { type: "CheckBox", name: "Paid", value: "On" },
    { type: "Text", name: "1200" },
    { type: "Text", name: "Total due by 2026-12-31" },
  ],
};

// ── read ─────────────────────────────────────────────────────────────────────
T("read counts controls", () => assert.strictEqual(SIn.read(perceived).controls, 6));
T("read collects buttons/menu items", () => { const r = SIn.read(perceived); assert.ok(r.buttons.includes("Save") && r.buttons.includes("File")); });
T("read collects fields with their values", () => { const r = SIn.read(perceived); const email = r.fields.find((f) => f.name === "Email"); assert.ok(email && email.value === "priya@co.com"); });
T("read includes a toggle's state as a field value", () => { const r = SIn.read(perceived); const paid = r.fields.find((f) => f.name === "Paid"); assert.strictEqual(paid.value, "On"); });
T("read extracts entities from names AND values (email picked up)", () => { const r = SIn.read(perceived); assert.ok(r.entities.total >= 1); });
T("read lists on-screen numbers", () => { const r = SIn.read(perceived); assert.ok(r.numbers.includes(1200)); });
T("read echoes the window title", () => assert.strictEqual(SIn.read(perceived).window, "Invoice - App"));
T("the summary mentions control + button + field counts", () => { const s = SIn.read(perceived).summary; assert.ok(/6 controls/.test(s) && /buttons/.test(s) && /fields/.test(s)); });
T("an empty screen reads safely", () => { const r = SIn.read({}); assert.ok(r.controls === 0 && r.buttons.length === 0 && r.numbers.length === 0); });
T("buttons are capped at 40", () => { const many = { elements: Array.from({ length: 60 }, (_, i) => ({ type: "Button", name: "B" + i })) }; assert.ok(SIn.read(many).buttons.length === 40); });

// ── numbersStats ─────────────────────────────────────────────────────────────
T("numbersStats runs stats over on-screen numbers", () => { const r = SIn.numbersStats({ elements: [{ type: "Text", name: "10" }, { type: "Text", name: "20" }, { type: "Text", name: "30" }] }); assert.ok(r.numbers.length === 3 && typeof r.sum === "number"); });
T("numbersStats errors when there are no numbers", () => { const r = SIn.numbersStats({ elements: [{ type: "Button", name: "Save" }] }); assert.ok(/no numbers/.test(r.error)); });
T("numbersStats de-duplicates identical numbers", () => { const r = SIn.numbersStats({ elements: [{ type: "Text", name: "5" }, { type: "Text", name: "5" }, { type: "Text", name: "9" }] }); assert.strictEqual(r.numbers.length, 2); });

console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
