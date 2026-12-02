// Minimal PDF writer — turn text (a letter, an essay, notes, a compose() draft)
// into a real .pdf you can submit or print. No dependency: a PDF is a text-based
// object format, and this emits a valid multi-page text document (Helvetica) with
// a correct cross-reference table. Deterministic; bytes in, bytes out.
//
// Scope: text documents (the common "export this as a PDF" need), with word
// wrapping and pagination. Not a layout engine — no images, tables or fonts
// beyond the standard Helvetica. For spreadsheets/Word use xlsx.js / docx.js.

const fs = require("fs");

const PAGE_W = 612, PAGE_H = 792; // US Letter, points

// Escape a PDF literal string: backslash and parentheses.
const esc = (s) => String(s).replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");

// Wrap paragraphs to a character width and paginate into arrays of lines.
function layout(text, { maxChars, linesPerPage }) {
  const lines = [];
  for (const para of String(text == null ? "" : text).replace(/\r\n?/g, "\n").split("\n")) {
    if (para === "") { lines.push(""); continue; }
    let s = para;
    while (s.length > maxChars) {
      let cut = s.lastIndexOf(" ", maxChars);
      if (cut <= 0) cut = maxChars; // no space to break on — hard wrap
      lines.push(s.slice(0, cut));
      s = s.slice(cut).replace(/^\s+/, "");
    }
    lines.push(s);
  }
  const pages = [];
  for (let i = 0; i < lines.length; i += linesPerPage) pages.push(lines.slice(i, i + linesPerPage));
  return pages.length ? pages : [[""]];
}

// toBuffer(text, { fontSize, margin, title }) -> Buffer of a valid PDF.
function toBuffer(text, opts = {}) {
  const fontSize = opts.fontSize || 11;
  const margin = opts.margin || 54;
  const leading = Math.round(fontSize * 1.45 * 100) / 100;
  const maxChars = Math.max(10, Math.floor((PAGE_W - margin * 2) / (fontSize * 0.5)));
  const linesPerPage = Math.max(1, Math.floor((PAGE_H - margin * 2) / leading));
  const pages = layout(text, { maxChars, linesPerPage });

  // Object plan: 1=Catalog, 2=Pages, 3=Font, then per page: content obj + page obj.
  const objs = []; // objs[i] = string body of object (i+1)
  objs[0] = `<< /Type /Catalog /Pages 2 0 R >>`;
  objs[2] = `<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>`;

  const pageIds = [];
  let nextId = 4;
  for (const lines of pages) {
    const contentId = nextId++, pageId = nextId++;
    pageIds.push(pageId);
    const body = [`BT /F1 ${fontSize} Tf ${margin} ${PAGE_H - margin} Td ${leading} TL`];
    lines.forEach((ln, i) => { body.push(`${i ? "T* " : ""}(${esc(ln)}) Tj`); });
    body.push("ET");
    const stream = body.join("\n");
    objs[contentId - 1] = `<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`;
    objs[pageId - 1] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] /Resources << /Font << /F1 3 0 R >> >> /Contents ${contentId} 0 R >>`;
  }
  objs[1] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pageIds.length} >>`;

  // Assemble with a byte-accurate xref table.
  let pdf = "%PDF-1.4\n";
  const offsets = [];
  for (let i = 0; i < objs.length; i++) {
    offsets[i] = Buffer.byteLength(pdf);
    pdf += `${i + 1} 0 obj\n${objs[i]}\nendobj\n`;
  }
  const xrefPos = Buffer.byteLength(pdf);
  pdf += `xref\n0 ${objs.length + 1}\n`;
  pdf += `0000000000 65535 f \n`;
  for (let i = 0; i < objs.length; i++) pdf += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
  pdf += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`;
  return Buffer.from(pdf, "latin1");
}

// Write a .pdf file. content is a string (or an array of paragraphs joined by
// blank lines). Returns the path.
function write(file, content, opts = {}) {
  const path = /\.pdf$/i.test(file) ? file : file + ".pdf";
  const text = Array.isArray(content) ? content.join("\n\n") : content;
  fs.writeFileSync(path, toBuffer(text, opts));
  return path;
}

module.exports = { toBuffer, write, layout, PAGE_W, PAGE_H };
