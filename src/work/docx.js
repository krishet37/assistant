// Word (.docx) connector — read the text out of a Word document, and write a
// real .docx from text (e.g. turn a compose() draft into a Word file you can
// hand in). Deterministic, no model, no dependency: reading unzips the package
// (src/work/zip.js) and pulls the text from word/document.xml; writing reuses
// the STORE-zip engine in src/work/xlsx.js to assemble a valid OOXML package.

const fs = require("fs");
const { unzip } = require("./zip");
const { zip } = require("./xlsx");

const xmlEsc = (s) => String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

// --- read ---

// Turn WordprocessingML into plain text: paragraphs -> newlines, tabs/breaks
// preserved, tags stripped, entities decoded.
function xmlToText(xml) {
  return String(xml)
    .replace(/<w:tab\b[^>]*\/?>/g, "\t")
    .replace(/<w:br\b[^>]*\/?>/g, "\n")
    .replace(/<\/w:p>/g, "\n")        // end of paragraph
    .replace(/<[^>]+>/g, "")          // strip all remaining tags
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/\r\n?/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

// read(file) -> the document's text. Accepts a path or a Buffer.
function read(file) {
  const buf = Buffer.isBuffer(file) ? file : fs.readFileSync(file);
  const parts = unzip(buf);
  const docXml = parts["word/document.xml"];
  if (!docXml) throw new Error("not a Word document (no word/document.xml inside)");
  return xmlToText(docXml.toString("utf8"));
}

// --- write ---

const CONTENT_TYPES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`;
const RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`;

// One <w:p> paragraph; bold=true makes a simple heading-ish run.
function para(text, bold) {
  const runs = String(text).split(/\n/).map((line, i) =>
    `${i ? "<w:br/>" : ""}<w:r>${bold ? "<w:rPr><w:b/></w:rPr>" : ""}<w:t xml:space="preserve">${xmlEsc(line)}</w:t></w:r>`
  ).join("");
  return `<w:p>${runs}</w:p>`;
}

// documentXml(content): content is a string (blank-line-separated paragraphs) or
// an array of { text, bold } / strings.
function documentXml(content) {
  let blocks;
  if (Array.isArray(content)) blocks = content.map((b) => (typeof b === "string" ? { text: b } : b));
  else blocks = String(content).split(/\n{2,}/).map((t) => ({ text: t }));
  const body = blocks.map((b) => para(b.text, b.bold)).join("");
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}<w:sectPr/></w:body></w:document>`;
}

// toBuffer(content) -> .docx bytes.
function toBuffer(content) {
  return zip([
    { name: "[Content_Types].xml", data: CONTENT_TYPES },
    { name: "_rels/.rels", data: RELS },
    { name: "word/document.xml", data: documentXml(content) },
  ]);
}

// Write a .docx file. content: a string or an array of paragraphs/{text,bold}.
function write(file, content) {
  const path = /\.docx$/i.test(file) ? file : file + ".docx";
  fs.writeFileSync(path, toBuffer(content));
  return path;
}

module.exports = { read, write, toBuffer, xmlToText, documentXml };
