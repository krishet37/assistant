// Spreadsheet connector — Friday producing a REAL .xlsx file (the one Excel,
// Google Sheets and LibreOffice open), deterministically, with no model and no
// third-party dependency. An .xlsx is a ZIP of XML parts; this builds that ZIP
// itself (STORE method + CRC32) and writes valid OOXML. Pair it with
// src/work/tabular.js (which gives you rows) to turn data into a spreadsheet
// you can hand someone — a budget, a schedule, a result sheet.
//
// Honest scope: it WRITES .xlsx (the common ask — "make me a spreadsheet").
// Reading back an arbitrary .xlsx needs an unzip+parse and is out of scope here;
// to read tabular data, export it to CSV and use tabular.js. Everything here is
// pure (bytes in, bytes out), so it's fully testable.

const fs = require("fs");

// --- CRC32 (ZIP requires it even for stored/uncompressed entries) ---
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  return t;
})();
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

// --- minimal ZIP writer (STORE / no compression) ---
// entries: [{ name, data: Buffer }] -> a valid .zip Buffer.
function zip(entries) {
  const files = entries.map((e) => ({ name: Buffer.from(e.name, "utf8"), data: Buffer.isBuffer(e.data) ? e.data : Buffer.from(e.data, "utf8") }));
  const chunks = [];
  const central = [];
  let offset = 0;
  const DOS_TIME = 0, DOS_DATE = 0x21; // fixed 1980-01-01, so output is reproducible
  for (const f of files) {
    const crc = crc32(f.data);
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0); // local file header sig
    lh.writeUInt16LE(20, 4);         // version needed
    lh.writeUInt16LE(0, 6);          // flags
    lh.writeUInt16LE(0, 8);          // method 0 = store
    lh.writeUInt16LE(DOS_TIME, 10);
    lh.writeUInt16LE(DOS_DATE, 12);
    lh.writeUInt32LE(crc, 14);
    lh.writeUInt32LE(f.data.length, 18); // compressed size
    lh.writeUInt32LE(f.data.length, 22); // uncompressed size
    lh.writeUInt16LE(f.name.length, 26);
    lh.writeUInt16LE(0, 28);         // extra len
    chunks.push(lh, f.name, f.data);
    const cd = Buffer.alloc(46);
    cd.writeUInt32LE(0x02014b50, 0); // central dir header sig
    cd.writeUInt16LE(20, 4);         // version made by
    cd.writeUInt16LE(20, 6);         // version needed
    cd.writeUInt16LE(0, 8);
    cd.writeUInt16LE(0, 10);
    cd.writeUInt16LE(DOS_TIME, 12);
    cd.writeUInt16LE(DOS_DATE, 14);
    cd.writeUInt32LE(crc, 16);
    cd.writeUInt32LE(f.data.length, 20);
    cd.writeUInt32LE(f.data.length, 24);
    cd.writeUInt16LE(f.name.length, 28);
    cd.writeUInt16LE(0, 30); // extra
    cd.writeUInt16LE(0, 32); // comment
    cd.writeUInt16LE(0, 34); // disk #
    cd.writeUInt16LE(0, 36); // internal attrs
    cd.writeUInt32LE(0, 38); // external attrs
    cd.writeUInt32LE(offset, 42); // local header offset
    central.push(Buffer.concat([cd, f.name]));
    offset += lh.length + f.name.length + f.data.length;
  }
  const cdBuf = Buffer.concat(central);
  const cdOffset = offset;
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0); // end of central dir sig
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(cdBuf.length, 12);
  eocd.writeUInt32LE(cdOffset, 16);
  return Buffer.concat([...chunks, cdBuf, eocd]);
}

// --- OOXML helpers ---
const xmlEsc = (s) => String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const colName = (n) => { let s = ""; n++; while (n > 0) { const r = (n - 1) % 26; s = String.fromCharCode(65 + r) + s; n = Math.floor((n - 1) / 26); } return s; };
const isNumeric = (v) => typeof v === "number" ? Number.isFinite(v) : (typeof v === "string" && v.trim() !== "" && /^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(v.trim()));

// The displayable text of a cell (handles { f } formula / { v, fmt } objects).
function cellDisplay(v) {
  if (v && typeof v === "object" && !Array.isArray(v)) return String(v.f != null ? "=" + v.f : v.v != null ? v.v : "");
  return String(v == null ? "" : v);
}

// Auto column widths from the longest cell in each column (chars + padding).
function colWidths(matrix) {
  const widths = [];
  for (const row of matrix) row.forEach((v, c) => { const len = cellDisplay(v).length; if (!(c in widths) || len > widths[c]) widths[c] = len; });
  return widths.map((w) => Math.min(60, Math.max(8, (w || 8) + 2)));
}

// One worksheet XML from a matrix. opts.bold=true styles the header row (s="1"),
// opts.freeze=true freezes it, opts.widths sets column widths.
function sheetXml(matrix, opts = {}) {
  const bold = opts.bold !== false;
  const widths = opts.widths || (opts.autoWidth !== false ? colWidths(matrix) : null);
  const rows = matrix.map((row, r) => {
    const headerRow = r === 0 && bold;
    const cells = row.map((v, c) => {
      const ref = `${colName(c)}${r + 1}`;
      if (v == null || v === "") return "";
      // Rich cell: { f: "SUM(B2:B4)" } formula, or { v: value, fmt: "currency" }.
      if (typeof v === "object" && !Array.isArray(v)) {
        const sIdx = v.fmt && FMT_STYLE[v.fmt] != null ? FMT_STYLE[v.fmt] : (headerRow ? 1 : null);
        const sAttr = sIdx != null ? ` s="${sIdx}"` : "";
        if (v.f != null) return `<c r="${ref}"${sAttr}><f>${xmlEsc(String(v.f).replace(/^=/, ""))}</f></c>`;
        const val = v.v;
        if (isNumeric(val)) return `<c r="${ref}"${sAttr}><v>${Number(val)}</v></c>`;
        return `<c r="${ref}"${sAttr} t="inlineStr"><is><t xml:space="preserve">${xmlEsc(val)}</t></is></c>`;
      }
      const s = headerRow ? ' s="1"' : "";
      if (isNumeric(v)) return `<c r="${ref}"${s}><v>${Number(v)}</v></c>`;
      return `<c r="${ref}"${s} t="inlineStr"><is><t xml:space="preserve">${xmlEsc(v)}</t></is></c>`;
    }).join("");
    return `<row r="${r + 1}">${cells}</row>`;
  }).join("");
  const cols = widths && widths.length ? `<cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join("")}</cols>` : "";
  const views = opts.freeze !== false && matrix.length > 1
    ? `<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft"/></sheetView></sheetViews>`
    : "";
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${views}${cols}<sheetData>${rows}</sheetData></worksheet>`;
}

// Cell style indices (s="N"): 0 normal, 1 bold header, 2 number (#,##0.00),
// 3 currency, 4 percent, 5 date. Callers set a cell's format via { v, fmt }.
const FMT_STYLE = { number: 2, currency: 3, percent: 4, date: 5 };

// Styles: a normal + bold font, and custom number formats so a "proper" sheet
// shows money as money, percentages as %, dates as dates — and totals that were
// written as formulas recalculate in Excel. The currency symbol is configurable
// (FRIDAY_CURRENCY, default ₹) since the user is the audience.
function stylesXml(env = process.env) {
  const sym = String(env.FRIDAY_CURRENCY || "₹").replace(/"/g, "");
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="4"><numFmt numFmtId="164" formatCode="#,##0.00"/><numFmt numFmtId="165" formatCode="&quot;${sym}&quot;#,##0.00"/><numFmt numFmtId="166" formatCode="0.00%"/><numFmt numFmtId="167" formatCode="yyyy-mm-dd"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="1"><fill><patternFill patternType="none"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="6"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/><xf numFmtId="164" fontId="0" applyNumberFormat="1" xfId="0"/><xf numFmtId="165" fontId="0" applyNumberFormat="1" xfId="0"/><xf numFmtId="166" fontId="0" applyNumberFormat="1" xfId="0"/><xf numFmtId="167" fontId="0" applyNumberFormat="1" xfId="0"/></cellXfs></styleSheet>`;
}
const STYLES_XML = stylesXml();

// Normalise input into a header row + data matrix.
//   rows = array of objects      -> headers from union of keys (or opts.headers)
//   rows = array of arrays       -> used as-is; opts.headers prepended if given
function toMatrix(rows, headers) {
  if (!Array.isArray(rows)) throw new Error("rows must be an array");
  if (rows.length && Array.isArray(rows[0])) return headers ? [headers, ...rows] : rows;
  const hs = headers || (() => { const seen = []; for (const r of rows) for (const k of Object.keys(r || {})) if (!seen.includes(k)) seen.push(k); return seen; })();
  return [hs, ...rows.map((r) => hs.map((h) => (r ? r[h] : "")))];
}

// Build the .xlsx bytes. Single sheet: toBuffer(rows, { headers, sheetName, bold,
// freeze, autoWidth }). Multiple sheets: toBuffer([{ name, rows, headers }], opts)
// — pass an array of sheet specs as the first argument.
function toBuffer(rows, opts = {}) {
  const specs = Array.isArray(rows) && rows.length && rows[0] && !Array.isArray(rows[0]) && rows[0].rows !== undefined
    ? rows // array of { name, rows, headers } sheet specs
    : [{ name: opts.sheetName || "Sheet1", rows, headers: opts.headers }];

  const sheetParts = specs.map((sp, i) => ({
    name: xmlEsc(String(sp.name || `Sheet${i + 1}`).slice(0, 31)),
    xml: sheetXml(toMatrix(sp.rows, sp.headers), { bold: opts.bold, freeze: opts.freeze, autoWidth: opts.autoWidth, widths: sp.widths }),
    file: `worksheets/sheet${i + 1}.xml`,
  }));

  const typeOverrides = sheetParts.map((s) => `<Override PartName="/xl/${s.file}" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("");
  const sheetEls = sheetParts.map((s, i) => `<sheet name="${s.name}" sheetId="${i + 1}" r:id="rId${i + 2}"/>`).join(""); // rId1 = styles
  const wbRels = [`<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>`]
    .concat(sheetParts.map((s, i) => `<Relationship Id="rId${i + 2}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="${s.file}"/>`)).join("");

  const parts = [
    { name: "[Content_Types].xml", data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${typeOverrides}</Types>` },
    { name: "_rels/.rels", data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>` },
    { name: "xl/workbook.xml", data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheetEls}</sheets></workbook>` },
    { name: "xl/_rels/workbook.xml.rels", data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${wbRels}</Relationships>` },
    { name: "xl/styles.xml", data: STYLES_XML },
    ...sheetParts.map((s) => ({ name: `xl/${s.file}`, data: s.xml })),
  ];
  return zip(parts);
}

// Build "proper" rows: format chosen columns (currency/number/percent/date) and
// append a TOTAL row with LIVE SUM formulas over the data — so Excel recalculates
// if the numbers change. opts: { sum:[colNames], fmt:{col:"currency"|...}, label }.
//   withTotals(rows, { sum:["amount"], fmt:{amount:"currency"} })
function withTotals(rows, { sum = [], fmt = {}, label = "Total" } = {}) {
  if (!Array.isArray(rows) || !rows.length) return rows || [];
  const headers = []; for (const r of rows) for (const k of Object.keys(r || {})) if (!headers.includes(k)) headers.push(k);
  const formatted = rows.map((r) => { const o = {}; for (const h of headers) o[h] = fmt[h] && r[h] !== "" && r[h] != null ? { v: r[h], fmt: fmt[h] } : r[h]; return o; });
  const lastRow = rows.length + 1; // header is Excel row 1, data rows 2..lastRow
  const total = {};
  headers.forEach((h, i) => {
    if (sum.includes(h)) total[h] = { f: `SUM(${colName(i)}2:${colName(i)}${lastRow})`, fmt: fmt[h] };
    else if (i === 0) total[h] = label;
    else total[h] = "";
  });
  return [...formatted, total];
}

// Write an .xlsx file. Returns the path. rows may be sheet specs for multi-sheet.
function writeXlsx(file, rows, opts = {}) {
  const path = /\.xlsx$/i.test(file) ? file : file + ".xlsx";
  fs.writeFileSync(path, toBuffer(rows, opts));
  return path;
}

module.exports = { toBuffer, writeXlsx, withTotals, zip, crc32, colName, sheetXml, toMatrix, colWidths, cellDisplay, stylesXml, STYLES_XML, FMT_STYLE };
