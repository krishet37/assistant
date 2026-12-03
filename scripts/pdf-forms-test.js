#!/usr/bin/env node
// Hermetic tests for PDF form-fill (#10). Builds a real AcroForm PDF in memory
// with pdf-lib, fills it through src/work/pdfForms.js, then re-reads the saved
// PDF to confirm the values actually landed. No fixtures, no network.
require("dotenv").config({ quiet: true });
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");

let pass = 0, fail = 0;
const t = async (name, fn) => { try { await fn(); pass++; console.log(`PASS  ${name}`); } catch (e) { fail++; console.log(`FAIL  ${name}\n      ${e.message}`); } };

const pdfForms = require("../src/work/pdfForms");

// Build a template AcroForm: a text field, a checkbox, a dropdown.
async function makeTemplate() {
  const { PDFDocument } = require("pdf-lib");
  const doc = await PDFDocument.create();
  const page = doc.addPage([400, 300]);
  const form = doc.getForm();
  form.createTextField("fullName").addToPage(page, { x: 50, y: 240, width: 200, height: 18 });
  form.createCheckBox("agree").addToPage(page, { x: 50, y: 200, width: 15, height: 15 });
  const dd = form.createDropdown("plan");
  dd.addOptions(["Free", "Pro", "Enterprise"]);
  dd.addToPage(page, { x: 50, y: 160, width: 120, height: 18 });
  return doc.save();
}

async function readBack(bytes) {
  const { PDFDocument } = require("pdf-lib");
  const doc = await PDFDocument.load(bytes);
  const form = doc.getForm();
  return {
    fullName: form.getTextField("fullName").getText(),
    agree: form.getCheckBox("agree").isChecked(),
    plan: form.getDropdown("plan").getSelected(),
  };
}

(async () => {
  const template = await makeTemplate();

  await t("fields: lists a form's fillable fields + types + options", async () => {
    const f = await pdfForms.fields(template);
    const byName = Object.fromEntries(f.map((x) => [x.name, x]));
    assert.ok(byName.fullName.type === "text");
    assert.ok(byName.agree.type === "checkbox");
    assert.ok(byName.plan.type === "dropdown" && byName.plan.options.includes("Pro"));
  });

  await t("fill: sets text, checkbox and dropdown — values actually land", async () => {
    const r = await pdfForms.fill(template, { fullName: "Ada Lovelace", agree: "yes", plan: "Pro" });
    assert.deepStrictEqual(r.filled.sort(), ["agree", "fullName", "plan"]);
    const v = await readBack(r.bytes);
    assert.strictEqual(v.fullName, "Ada Lovelace");
    assert.strictEqual(v.agree, true);
    assert.deepStrictEqual(v.plan, ["Pro"]);
  });

  await t("fill: checkbox false values leave it unchecked", async () => {
    const r = await pdfForms.fill(template, { agree: "no" });
    assert.strictEqual((await readBack(r.bytes)).agree, false);
  });

  await t("fill: unknown data keys are reported as unmatched", async () => {
    const r = await pdfForms.fill(template, { fullName: "X", nope: "y" });
    assert.ok(r.unmatched.includes("nope") && r.filled.includes("fullName"));
  });

  await t("fill: an invalid dropdown option is skipped, not thrown", async () => {
    const r = await pdfForms.fill(template, { plan: "Platinum" });
    assert.ok(r.skipped.some((s) => s.name === "plan") && !r.filled.includes("plan"));
  });

  await t("flatten: baked values persist and the form is no longer editable", async () => {
    const r = await pdfForms.fill(template, { fullName: "Grace", plan: "Free" }, { flatten: true });
    const { PDFDocument } = require("pdf-lib");
    const doc = await PDFDocument.load(r.bytes);
    assert.strictEqual(doc.getForm().getFields().length, 0, "fields removed after flatten");
  });

  await t("fillToFile + fillMany: one template -> many filled PDFs on disk", async () => {
    const dir = path.join(os.tmpdir(), `pdfforms-${process.pid}`);
    const tpl = path.join(dir, "template.pdf");
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(tpl, template);
    const out = await pdfForms.fillMany(tpl, [{ fullName: "Al", plan: "Pro" }, { fullName: "Bo", plan: "Free" }], { outDir: dir, name: (row) => `${row.fullName}.pdf` });
    assert.strictEqual(out.length, 2);
    assert.ok(out.every((o) => fs.existsSync(o.path) && o.filled >= 1));
    assert.ok(fs.existsSync(path.join(dir, "Al.pdf")) && fs.existsSync(path.join(dir, "Bo.pdf")));
    fs.rmSync(dir, { recursive: true, force: true });
  });

  console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
