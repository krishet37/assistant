// File conversion hub — one capability that unlocks many everyday tasks:
// "turn this CSV into a spreadsheet", "export my notes as Word", "get the text out
// of this Word doc", "give me this data as JSON". It routes by extension across
// the format modules Friday already has (tabular, xlsx, docx, calendar, zip), so
// it's deterministic and free. Nothing here calls a model or touches the network.

const fs = require("fs");
const path = require("path");
const T = require("./tabular");
const xlsx = require("./xlsx");
const docx = require("./docx");
const cal = require("./calendar");
const { unzip } = require("./zip");

const ext = (p) => path.extname(p).toLowerCase().replace(/^\./, "");

// Read the rows out of a .xlsx — delegates to the proper reader (src/work/
// xlsxRead.js), which handles REAL Excel files (shared-strings table, multiple
// sheets, cell-ref column mapping), not just the inline-string files we write.
function xlsxToRows(file) {
  return require("./xlsxRead").readRows(file);
}

// convert(fromFile, toFile) — infers the conversion from the two extensions.
// Returns { ok, from, to, path, rows? }.
function convert(fromFile, toFile) {
  if (!fs.existsSync(fromFile)) throw new Error(`no such file: ${fromFile}`);
  const f = ext(fromFile), t = ext(toFile);
  const pair = `${f}->${t}`;
  const writeText = (p, s) => (fs.writeFileSync(p, s), { ok: true, from: f, to: t, path: p });

  switch (pair) {
    // tabular interconversions
    case "csv->xlsx": case "tsv->xlsx":
      { const rows = T.toJson(fs.readFileSync(fromFile, "utf8")); xlsx.writeXlsx(toFile, rows); return { ok: true, from: f, to: t, path: toFile, rows: rows.length }; }
    case "csv->json": case "tsv->json":
      return writeText(toFile, JSON.stringify(T.toJson(fs.readFileSync(fromFile, "utf8")), null, 2));
    case "json->csv":
      { const arr = JSON.parse(fs.readFileSync(fromFile, "utf8")); if (!Array.isArray(arr)) throw new Error("JSON must be an array of objects to become CSV"); return writeText(toFile, T.toCsv(arr)); }
    case "json->xlsx":
      { const arr = JSON.parse(fs.readFileSync(fromFile, "utf8")); if (!Array.isArray(arr)) throw new Error("JSON must be an array of objects"); xlsx.writeXlsx(toFile, arr); return { ok: true, from: f, to: t, path: toFile, rows: arr.length }; }
    case "xlsx->csv":
      return writeText(toFile, T.toCsv(xlsxToRows(fromFile)));
    case "xlsx->json":
      return writeText(toFile, JSON.stringify(xlsxToRows(fromFile), null, 2));
    // documents
    case "md->docx": case "txt->docx": case "text->docx":
      { docx.write(toFile, fs.readFileSync(fromFile, "utf8")); return { ok: true, from: f, to: t, path: toFile }; }
    case "docx->txt": case "docx->md":
      return writeText(toFile, docx.read(fromFile));
    case "html->txt": case "htm->txt":
      return writeText(toFile, require("../knowledge/extract").stripHtml(fs.readFileSync(fromFile, "utf8")));
    // calendar
    case "ics->json":
      return writeText(toFile, JSON.stringify(cal.parseIcs(fs.readFileSync(fromFile, "utf8")), null, 2));
    case "json->ics":
      { const ev = JSON.parse(fs.readFileSync(fromFile, "utf8")); cal.writeIcs(toFile, ev); return { ok: true, from: f, to: t, path: toFile }; }
    default:
      throw new Error(`I can't convert ${f} -> ${t} yet. Supported: csv/tsv<->xlsx/json, json->csv/xlsx/ics, xlsx->csv/json, md/txt->docx, docx->txt, html->txt, ics->json.`);
  }
}

// What conversions are available (for self-awareness / help).
const SUPPORTED = ["csv->xlsx", "csv->json", "json->csv", "json->xlsx", "xlsx->csv", "xlsx->json", "md->docx", "txt->docx", "docx->txt", "html->txt", "ics->json", "json->ics"];

module.exports = { convert, xlsxToRows, SUPPORTED };
