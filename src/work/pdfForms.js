// PDF forms (#10) — fill real PDF AcroForm fields from data, list a form's
// fields, and batch-fill one template from many rows (mail-merge to PDF forms).
// Deterministic, offline (pdf-lib) — no model, no network. This is true form
// filling (text fields, checkboxes, radios, dropdowns), not an image overlay.

const fs = require("fs");
const path = require("path");

const TYPES = { PDFTextField: "text", PDFCheckBox: "checkbox", PDFRadioGroup: "radio", PDFDropdown: "dropdown", PDFOptionList: "optionlist", PDFButton: "button", PDFSignature: "signature" };

function loadBytes(input) {
  if (input instanceof Uint8Array || Buffer.isBuffer(input)) return input;
  if (typeof input === "string") return fs.readFileSync(input);
  throw new Error("pass a PDF file path or its bytes");
}

const isTruthy = (v) => v === true || /^(y|yes|true|on|x|1|checked)$/i.test(String(v).trim());

// List a form's fillable fields: name, type, and (for choice fields) options.
async function fields(input) {
  const { PDFDocument } = require("pdf-lib");
  const doc = await PDFDocument.load(loadBytes(input));
  const form = doc.getForm();
  return form.getFields().map((f) => {
    const type = TYPES[f.constructor.name] || f.constructor.name;
    const out = { name: f.getName(), type };
    if (type === "dropdown" || type === "optionlist") { try { out.options = f.getOptions(); } catch {} }
    if (type === "radio") { try { out.options = f.getOptions(); } catch {} }
    return out;
  });
}

// fill(input, data, { flatten }) -> { bytes, filled, unmatched, skipped }.
// `data` keys are field names. Checkbox values accept booleans or yes/no/x/1.
// A value that isn't valid for its field (e.g. not a dropdown option) is skipped,
// not thrown. flatten:true bakes the values in (no longer editable).
async function fill(input, data = {}, { flatten = false } = {}) {
  const { PDFDocument } = require("pdf-lib");
  const doc = await PDFDocument.load(loadBytes(input));
  const form = doc.getForm();
  const filled = [], skipped = [];
  const remaining = new Set(Object.keys(data));
  for (const f of form.getFields()) {
    const name = f.getName();
    if (!(name in data)) continue;
    remaining.delete(name);
    const v = data[name];
    const kind = f.constructor.name;
    try {
      // For choice fields, only accept a value that is actually one of the
      // field's options — don't silently inject an off-list value.
      const inOptions = (field) => { try { return field.getOptions().includes(String(v)); } catch { return true; } };
      if (kind === "PDFTextField") form.getTextField(name).setText(v == null ? "" : String(v));
      else if (kind === "PDFCheckBox") { const cb = form.getCheckBox(name); isTruthy(v) ? cb.check() : cb.uncheck(); }
      else if (kind === "PDFDropdown") { const d = form.getDropdown(name); if (!inOptions(d)) { skipped.push({ name, reason: `"${v}" is not an option` }); continue; } d.select(String(v)); }
      else if (kind === "PDFRadioGroup") { const g = form.getRadioGroup(name); if (!inOptions(g)) { skipped.push({ name, reason: `"${v}" is not an option` }); continue; } g.select(String(v)); }
      else if (kind === "PDFOptionList") { const o = form.getOptionList(name); if (!inOptions(o)) { skipped.push({ name, reason: `"${v}" is not an option` }); continue; } o.select(String(v)); }
      else { skipped.push({ name, reason: `can't fill a ${TYPES[kind] || kind}` }); continue; }
      filled.push(name);
    } catch (e) {
      skipped.push({ name, reason: e.message });
    }
  }
  if (flatten) form.flatten();
  const bytes = await doc.save();
  return { bytes, filled, skipped, unmatched: [...remaining] };
}

// Fill and write to a file.
async function fillToFile(input, data, outPath, opts = {}) {
  const r = await fill(input, data, opts);
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, r.bytes);
  return { path: outPath, filled: r.filled, skipped: r.skipped, unmatched: r.unmatched };
}

// One template form + many rows -> many filled PDFs (flattened by default).
async function fillMany(input, rows, { outDir, name, flatten = true } = {}) {
  if (!outDir) throw new Error("outDir is required");
  const bytes = loadBytes(input); // read once
  const namer = name || ((row, i) => `filled-${i + 1}.pdf`);
  const out = [];
  for (let i = 0; i < rows.length; i++) {
    const dest = path.join(outDir, namer(rows[i], i));
    const r = await fillToFile(bytes, rows[i], dest, { flatten });
    out.push({ path: dest, filled: r.filled.length, unmatched: r.unmatched });
  }
  return out;
}

module.exports = { fields, fill, fillToFile, fillMany, loadBytes, TYPES };
