// Text & line toolkit — the deterministic string chores (distinct from the model-
// based textStudio): change case, slugify, and operate on lines (sort, de-dupe,
// number, reverse, filter, cut columns, wrap). Free, exact, instant.

// --- case transforms ---------------------------------------------------------
const words = (s) => String(s).replace(/([a-z0-9])([A-Z])/g, "$1 $2").split(/[^A-Za-z0-9]+/).filter(Boolean);
const casing = {
  upper: (s) => String(s).toUpperCase(),
  lower: (s) => String(s).toLowerCase(),
  title: (s) => String(s).replace(/\w\S*/g, (w) => w[0].toUpperCase() + w.slice(1).toLowerCase()),
  sentence: (s) => String(s).toLowerCase().replace(/(^\s*\w|[.!?]\s+\w)/g, (c) => c.toUpperCase()),
  snake: (s) => words(s).map((w) => w.toLowerCase()).join("_"),
  constant: (s) => words(s).map((w) => w.toUpperCase()).join("_"),
  kebab: (s) => words(s).map((w) => w.toLowerCase()).join("-"),
  camel: (s) => words(s).map((w, i) => (i ? w[0].toUpperCase() + w.slice(1).toLowerCase() : w.toLowerCase())).join(""),
  pascal: (s) => words(s).map((w) => w[0].toUpperCase() + w.slice(1).toLowerCase()).join(""),
};
function changeCase(text, style) { const f = casing[String(style || "").toLowerCase()]; return f ? f(text) : { error: `unknown case "${style}" (try: ${Object.keys(casing).join(", ")})` }; }
function slugify(text, { sep = "-" } = {}) { return String(text).normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, sep).replace(new RegExp(`^${sep}+|${sep}+$`, "g"), ""); }

// --- line operations ---------------------------------------------------------
const toLines = (t) => String(t == null ? "" : t).split(/\r?\n/);

const lines = {
  sort(text, { numeric = false, desc = false, ci = true } = {}) {
    let ls = toLines(text);
    ls.sort((a, b) => numeric ? (parseFloat(a) || 0) - (parseFloat(b) || 0) : (ci ? a.toLowerCase().localeCompare(b.toLowerCase()) : a.localeCompare(b)));
    if (desc) ls.reverse();
    return ls.join("\n");
  },
  unique(text, { ci = false } = {}) { const seen = new Set(); return toLines(text).filter((l) => { const k = ci ? l.toLowerCase() : l; if (seen.has(k)) return false; seen.add(k); return true; }).join("\n"); },
  duplicates(text) { const seen = new Set(), dup = new Set(); for (const l of toLines(text)) { if (seen.has(l)) dup.add(l); seen.add(l); } return [...dup]; },
  reverse(text) { return toLines(text).reverse().join("\n"); },
  number(text, { start = 1, sep = ". " } = {}) { return toLines(text).map((l, i) => `${start + i}${sep}${l}`).join("\n"); },
  trim(text) { return toLines(text).map((l) => l.trim()).filter((l) => l !== "").join("\n"); },
  filter(text, { contains, regex, invert = false, ci = true } = {}) {
    let test;
    if (regex != null) { const re = new RegExp(regex, ci ? "i" : ""); test = (l) => re.test(l); }
    else if (contains != null) { const c = ci ? String(contains).toLowerCase() : String(contains); test = (l) => (ci ? l.toLowerCase() : l).includes(c); }
    else return { error: "give 'contains' or 'regex'" };
    return toLines(text).filter((l) => (invert ? !test(l) : test(l))).join("\n");
  },
  // cut: pick columns from delimited lines (1-based indices).
  cut(text, { delimiter = "\t", fields = [1], outSep } = {}) {
    const out = outSep || delimiter;
    return toLines(text).map((l) => { const parts = l.split(delimiter); return fields.map((f) => parts[f - 1] ?? "").join(out); }).join("\n");
  },
  count(text) { const ls = toLines(text); const nonEmpty = ls.filter((l) => l.trim()).length; return { lines: ls.length, nonEmpty, blank: ls.length - nonEmpty, chars: String(text).length, words: (String(text).match(/\S+/g) || []).length }; },
};

// wrap(text, width) -> hard-wrap at a word boundary.
function wrap(text, width = 80) {
  return toLines(text).map((line) => {
    if (line.length <= width) return line;
    const out = []; let cur = "";
    for (const w of line.split(/\s+/)) { if ((cur + " " + w).trim().length > width) { if (cur) out.push(cur); cur = w; } else cur = (cur ? cur + " " : "") + w; }
    if (cur) out.push(cur);
    return out.join("\n");
  }).join("\n");
}

module.exports = { changeCase, slugify, lines, wrap, casing };
