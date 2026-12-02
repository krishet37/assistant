#!/usr/bin/env node
// Hermetic tests for document extraction (no real PDF needed — runner injected).
require("dotenv").config({ quiet: true });
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { extractText, stripHtml } = require("../src/knowledge/extract");

let pass = 0, fail = 0;
const t = (name, fn) => { try { fn(); pass++; console.log(`PASS  ${name}`); } catch (e) { fail++; console.log(`FAIL  ${name}\n      ${e.message}`); } };

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "friday-extract-"));
const write = (name, content) => { const p = path.join(dir, name); fs.writeFileSync(p, content); return p; };

try {
  t("stripHtml drops tags/scripts/styles and decodes entities", () => {
    const out = stripHtml('<html><head><style>b{}</style><script>x()</script></head><body><h1>Title</h1><p>Hello &amp; welcome</p></body></html>');
    assert(/Title/.test(out) && /Hello & welcome/.test(out) && !/<|script|style/i.test(out), out);
  });
  t("extractText reads .md and .txt directly", () => {
    assert(extractText(write("a.md", "# Heading\ntext")).includes("Heading"));
    assert(extractText(write("b.txt", "plain words")).includes("plain words"));
  });
  t("extractText strips an .html file", () => {
    const out = extractText(write("c.html", "<p>Para one.</p><p>Para two.</p>"));
    assert(/Para one/.test(out) && /Para two/.test(out) && !/<p>/.test(out), out);
  });
  t("extractText routes .pdf through the injected runner", () => {
    const out = extractText(write("d.pdf", "%PDF-1.4 fake"), { pdfRun: () => "Extracted PDF text about recursion." });
    assert(/recursion/.test(out), out);
  });
  t("a PDF yielding no text throws a clear error", () => {
    let threw = false;
    try { extractText(write("e.pdf", "x"), { pdfRun: () => "   " }); } catch (err) { threw = /could not extract/.test(err.message); }
    assert(threw);
  });
  t("unknown extension falls back to a utf-8 read", () => {
    assert(extractText(write("f.rst", "restructured text")).includes("restructured"));
  });
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}

console.log(`\n${fail === 0 ? "OK" : "FAILED"} — ${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
