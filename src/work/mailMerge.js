// Mail-merge — one template + a table of rows -> many personalized documents.
// "Dear {{name}}, your invoice {{number}} for {{amount}} is due {{due}}." across
// 500 rows in one pass. Free, deterministic. Fields are matched case-insensitively
// and support a default ({{name|there}}) and simple filters ({{name|upper}}).
// Reports any row missing a required field so nothing goes out half-filled.

const FILTERS = {
  upper: (s) => String(s).toUpperCase(),
  lower: (s) => String(s).toLowerCase(),
  title: (s) => String(s).replace(/\w\S*/g, (w) => w[0].toUpperCase() + w.slice(1).toLowerCase()),
  trim: (s) => String(s).trim(),
};

const TOKEN = /\{\{\s*([\w.\- ]+?)\s*(?:\|\s*([\w]+)\s*)?\}\}/g;

// fields(template) -> the distinct field names referenced.
function fields(template) {
  const out = new Set(); let m;
  const re = new RegExp(TOKEN.source, "g");
  while ((m = re.exec(String(template || ""))) !== null) out.add(m[1].toLowerCase());
  return [...out];
}

// Look up a field in a row, case-insensitively.
function lookup(row, field) {
  if (row == null) return undefined;
  if (field in row) return row[field];
  const lf = field.toLowerCase();
  for (const k of Object.keys(row)) if (k.toLowerCase() === lf) return row[k];
  return undefined;
}

// render(template, row) -> { text, missing:[fields] }
function render(template, row) {
  const missing = [];
  const text = String(template || "").replace(new RegExp(TOKEN.source, "g"), (_, rawField, filter) => {
    // allow "field|default" where default isn't a known filter
    let field = rawField, def = null;
    const val = lookup(row, field.toLowerCase());
    let v = val;
    if (v == null || v === "") {
      if (filter && !FILTERS[filter]) { return filter; } // treat as default text
      missing.push(field.toLowerCase());
      v = "";
    }
    if (filter && FILTERS[filter]) v = FILTERS[filter](v);
    return String(v);
  });
  return { text, missing: [...new Set(missing)] };
}

// merge(template, rows, { requireAll }) -> { outputs:[{row, text, missing}], ready,
//   incomplete, fields }. `ready` = outputs with no missing required fields.
function merge(template, rows, { } = {}) {
  if (!template) return { error: "a template is required" };
  if (!Array.isArray(rows) || !rows.length) return { error: "rows (an array) are required" };
  const flds = fields(template);
  const outputs = rows.map((row, i) => { const r = render(template, row); return { index: i, row, text: r.text, missing: r.missing }; });
  const ready = outputs.filter((o) => !o.missing.length).length;
  return { outputs, total: outputs.length, ready, incomplete: outputs.length - ready, fields: flds };
}

module.exports = { merge, render, fields, lookup, FILTERS };
