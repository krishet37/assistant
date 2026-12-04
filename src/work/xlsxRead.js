// A PROPER .xlsx reader — reads the spreadsheets people actually have, which the
// quick reader in convert.js can't: real Excel stores text in a shared-strings
// table (cells say t="s" and hold an INDEX, not the text), and a workbook can
// have several sheets. This reader handles sharedStrings, inline strings, numbers,
// booleans and formula-result strings, maps cell refs (A1, AB12) to the right
// columns (so empty cells don't shift the data), and reads every sheet by name.
// Deterministic, dependency-free (uses the zip reader in src/work/zip.js). No model.

const fs = require("fs");
const { unzip } = require("./zip");

const xmlUnescape = (s) => String(s).replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&amp;/g, "&");

// "A1" / "AB12" -> zero-based column index.
function colIndex(ref) {
  const m = String(ref).match(/^([A-Z]+)\d+$/);
  if (!m) return 0;
  let n = 0;
  for (const ch of m[1]) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

// Parse sharedStrings.xml -> array of strings (concatenating rich-text <t> runs).
function parseSharedStrings(xml) {
  if (!xml) return [];
  return (xml.match(/<si\b[\s\S]*?<\/si>/g) || []).map((si) => {
    const ts = si.match(/<t[^>]*>([\s\S]*?)<\/t>/g) || [];
    return ts.map((t) => xmlUnescape(t.replace(/<t[^>]*>/, "").replace(/<\/t>/, ""))).join("");
  });
}

// Parse one worksheet XML into a dense matrix of cell values (strings/numbers).
function parseSheet(xml, shared) {
  const rowsXml = String(xml).replace(/<row\b[^>]*\/>/g, "").match(/<row\b[\s\S]*?<\/row>/g) || [];
  const matrix = [];
  for (const rx of rowsXml) {
    const cells = rx.match(/<c\b[\s\S]*?(?:\/>|<\/c>)/g) || [];
    const row = [];
    for (const c of cells) {
      const ref = (c.match(/\br="([A-Z]+\d+)"/) || [])[1];
      const type = (c.match(/\bt="([^"]+)"/) || [])[1] || "n";
      const col = ref ? colIndex(ref) : row.length;
      let val = "";
      if (type === "inlineStr") {
        const t = c.match(/<t[^>]*>([\s\S]*?)<\/t>/);
        val = t ? xmlUnescape(t[1]) : "";
      } else {
        const v = c.match(/<v>([\s\S]*?)<\/v>/);
        const raw = v ? v[1] : "";
        if (type === "s") val = shared[Number(raw)] != null ? shared[Number(raw)] : "";
        else if (type === "b") val = raw === "1";
        else if (type === "str") val = xmlUnescape(raw);
        else val = raw === "" ? "" : (Number.isNaN(Number(raw)) ? raw : Number(raw));
      }
      while (row.length < col) row.push(""); // pad gaps so columns line up
      row[col] = val;
    }
    matrix.push(row);
  }
  return matrix;
}

// readWorkbook(file|buffer) -> { sheetNames:[...], sheets: { name: matrix } }.
function readWorkbook(file) {
  const buf = Buffer.isBuffer(file) ? file : fs.readFileSync(file);
  const parts = unzip(buf);
  const shared = parseSharedStrings(parts["xl/sharedStrings.xml"] && parts["xl/sharedStrings.xml"].toString("utf8"));
  const wb = parts["xl/workbook.xml"] ? parts["xl/workbook.xml"].toString("utf8") : "";
  const sheetTags = wb.match(/<sheet\b[^>]*\/?>/g) || [];
  // Map each sheet to its file through workbook.xml.rels (sheet files aren't
  // always numbered in tab order — Excel online renumbers them).
  const rels = parts["xl/_rels/workbook.xml.rels"] ? parts["xl/_rels/workbook.xml.rels"].toString("utf8") : "";
  const target = {};
  for (const r of rels.match(/<Relationship\b[^>]*>/g) || []) {
    const id = (r.match(/\bId="([^"]+)"/) || [])[1], t = (r.match(/\bTarget="([^"]+)"/) || [])[1];
    if (id && t) target[id] = ("xl/" + t.replace(/^\/?xl\//, "").replace(/^\//, "")).replace(/\/\.\//g, "/");
  }
  const fallback = Object.keys(parts).filter((p) => /^xl\/worksheets\/sheet\d+\.xml$/.test(p)).sort((a, b) => (+a.match(/(\d+)\.xml/)[1]) - (+b.match(/(\d+)\.xml/)[1]));
  const sheets = {};
  const sheetNames = [];
  sheetTags.forEach((tag, i) => {
    const name = xmlUnescape((tag.match(/\bname="([^"]*)"/) || [])[1] || `Sheet${i + 1}`);
    const rid = (tag.match(/\br:id="([^"]+)"/) || [])[1];
    const file = (rid && target[rid] && parts[target[rid]] && target[rid]) || fallback[i];
    if (!file || !parts[file]) return;
    sheetNames.push(name);
    sheets[name] = parseSheet(parts[file].toString("utf8"), shared);
  });
  if (!sheetTags.length) fallback.forEach((f, i) => { sheetNames.push(`Sheet${i + 1}`); sheets[`Sheet${i + 1}`] = parseSheet(parts[f].toString("utf8"), shared); });
  return { sheetNames, sheets };
}

// readRows(file|buffer, sheet?) -> array of objects keyed by the header row.
function readRows(file, sheet) {
  const wb = readWorkbook(file);
  const name = sheet || wb.sheetNames[0];
  const matrix = wb.sheets[name] || [];
  if (!matrix.length) return [];
  const headers = matrix[0].map((h, i) => (String(h).trim() || `col${i + 1}`));
  return matrix.slice(1).map((r) => { const o = {}; headers.forEach((h, i) => (o[h] = r[i] == null ? "" : r[i])); return o; });
}

module.exports = { readWorkbook, readRows, parseSharedStrings, parseSheet, colIndex };
