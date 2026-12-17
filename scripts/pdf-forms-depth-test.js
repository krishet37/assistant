// DEPTH battery for pdfForms — 18 adversarial scenarios. Real AcroForm filling via
// pdf-lib (no model, no network). A form template is BUILT in-test with pdf-lib
// (text + checkbox + dropdown), then listed, filled, flattened, written, and
// batch-filled. Hermetic temp dir. Off-list choice values must be skipped, not
// injected. Round-trips: fill → re-read the saved bytes' fields.
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const PF = require("../src/work/pdfForms");

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fri-pf-"));
let pass = 0, fail = 0;
const seq = [];
const A = (name, fn) => seq.push([name, fn]);

async function makeForm() {
  const { PDFDocument } = require("pdf-lib");
  const doc = await PDFDocument.create();
  const page = doc.addPage([300, 400]);
  const form = doc.getForm();
  const nf = form.createTextField("fullName"); nf.addToPage(page, { x: 20, y: 340, width: 200, height: 18 });
  const cb = form.createCheckBox("agree"); cb.addToPage(page, { x: 20, y: 300, width: 14, height: 14 });
  const dd = form.createDropdown("color"); dd.addOptions(["Red", "Green", "Blue"]); dd.addToPage(page, { x: 20, y: 260, width: 120, height: 18 });
  return Buffer.from(await doc.save());
}

// ── loadBytes / TYPES ────────────────────────────────────────────────────────
A("loadBytes rejects a non path/bytes input", () => { let threw = false; try { PF.loadBytes(42); } catch { threw = true; } assert.ok(threw); });
A("loadBytes passes a Buffer through", () => { const b = Buffer.from("x"); assert.strictEqual(PF.loadBytes(b), b); });
A("TYPES maps pdf-lib class names to friendly types", () => assert.strictEqual(PF.TYPES.PDFTextField, "text"));

// ── fields ───────────────────────────────────────────────────────────────────
A("fields lists every fillable field with its type", async () => { const f = await PF.fields(await makeForm()); const byName = Object.fromEntries(f.map((x) => [x.name, x.type])); assert.ok(byName.fullName === "text" && byName.agree === "checkbox" && byName.color === "dropdown"); });
A("a choice field reports its options", async () => { const f = await PF.fields(await makeForm()); const color = f.find((x) => x.name === "color"); assert.deepStrictEqual(color.options, ["Red", "Green", "Blue"]); });

// ── fill ─────────────────────────────────────────────────────────────────────
A("fill sets a text field", async () => { const r = await PF.fill(await makeForm(), { fullName: "Madhav" }); assert.ok(r.filled.includes("fullName")); });
A("fill checks a checkbox from a truthy value", async () => { const r = await PF.fill(await makeForm(), { agree: "yes" }); assert.ok(r.filled.includes("agree")); });
A("fill selects a valid dropdown option", async () => { const r = await PF.fill(await makeForm(), { color: "Green" }); assert.ok(r.filled.includes("color")); });
A("fill SKIPS an off-list dropdown value (no injection)", async () => { const r = await PF.fill(await makeForm(), { color: "Purple" }); assert.ok(!r.filled.includes("color") && r.skipped.some((s) => s.name === "color")); });
A("fill reports unmatched data keys", async () => { const r = await PF.fill(await makeForm(), { nope: "x" }); assert.deepStrictEqual(r.unmatched, ["nope"]); });
A("fill coerces a null text value to empty, not a crash", async () => { const r = await PF.fill(await makeForm(), { fullName: null }); assert.ok(r.filled.includes("fullName")); });
A("the filled bytes re-read with the same field set", async () => { const r = await PF.fill(await makeForm(), { fullName: "Z" }); const f = await PF.fields(Buffer.from(r.bytes)); assert.strictEqual(f.length, 3); });
A("flatten still returns saved bytes", async () => { const r = await PF.fill(await makeForm(), { fullName: "Z" }, { flatten: true }); assert.ok(r.bytes && r.bytes.length > 0); });

// ── fillToFile / fillMany ────────────────────────────────────────────────────
A("fillToFile writes a PDF", async () => { const out = path.join(dir, "one.pdf"); const r = await PF.fillToFile(await makeForm(), { fullName: "A" }, out); assert.ok(fs.existsSync(out) && r.filled.includes("fullName")); });
A("fillMany needs an outDir", async () => { let threw = false; try { await PF.fillMany(await makeForm(), [{}]); } catch { threw = true; } assert.ok(threw); });
A("fillMany produces one PDF per row", async () => { const outDir = path.join(dir, "many"); const out = await PF.fillMany(await makeForm(), [{ fullName: "A" }, { fullName: "B" }], { outDir }); assert.ok(out.length === 2 && fs.existsSync(out[0].path) && fs.existsSync(out[1].path)); });
A("fillMany honours a custom namer", async () => { const outDir = path.join(dir, "named"); const out = await PF.fillMany(await makeForm(), [{ fullName: "A" }], { outDir, name: (row) => `${row.fullName}.pdf` }); assert.ok(/A\.pdf$/.test(out[0].path)); });
A("fillMany reports filled counts per row", async () => { const outDir = path.join(dir, "cnt"); const out = await PF.fillMany(await makeForm(), [{ fullName: "A", agree: "yes" }], { outDir }); assert.ok(out[0].filled === 2); });

(async () => { for (const [n, fn] of seq) { try { await fn(); pass++; } catch (e) { fail++; console.log("FAIL ", n, "\n      ", String((e && e.message) || e).split("\n")[0]); } } console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0); })();
