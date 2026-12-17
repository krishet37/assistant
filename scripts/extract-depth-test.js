// DEPTH battery for knowledge/extract — 18 adversarial scenarios. Document ingestion
// dispatches by extension and must: strip HTML to readable text (dropping scripts/
// styles/comments, decoding entities, block tags → newlines), read plain/unknown
// files directly, and route PDFs through an injectable runner with a clear error on
// a scanned/empty PDF. stripHtml is pure; dispatch tested over temp files + fake run.
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const EX = require("../src/knowledge/extract");
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "friday-ext-"));
const f = (name, body) => { const p = path.join(TMP, name); fs.writeFileSync(p, body); return p; };

let pass = 0, fail = 0;
const T = (name, fn) => { try { fn(); pass++; } catch (e) { fail++; console.log("FAIL ", name, "\n      ", String((e && e.message) || e).split("\n")[0]); } };

// ── stripHtml ────────────────────────────────────────────────────────────────
T("tags are stripped to text", () => assert.ok(/Hello world/.test(EX.stripHtml("<p>Hello <b>world</b></p>"))));
T("a <script> block is dropped entirely", () => { const t = EX.stripHtml("<p>keep</p><script>alert('x')</script>"); assert.ok(/keep/.test(t) && !/alert/.test(t)); });
T("a <style> block is dropped entirely", () => { const t = EX.stripHtml("<style>.a{color:red}</style><p>text</p>"); assert.ok(/text/.test(t) && !/color:red/.test(t)); });
T("HTML comments are dropped", () => { const t = EX.stripHtml("<!-- secret --><p>shown</p>"); assert.ok(/shown/.test(t) && !/secret/.test(t)); });
T("block-closing tags become newlines", () => assert.ok(/one\s*\n\s*two/.test(EX.stripHtml("<p>one</p><p>two</p>"))));
T("named entities are decoded", () => assert.ok(/A & B <C> "D" 'E'/.test(EX.stripHtml("A &amp; B &lt;C&gt; &quot;D&quot; &#39;E&#39;"))));
T("&nbsp; becomes a space", () => assert.ok(/a b/.test(EX.stripHtml("a&nbsp;b"))));
T("runs of whitespace are collapsed", () => assert.ok(!/   /.test(EX.stripHtml("<p>a      b</p>"))));
T("stripHtml on null → empty string", () => assert.strictEqual(EX.stripHtml(null), ""));

// ── extractPdf (injected runner) ─────────────────────────────────────────────
T("the injected runner's text is returned", () => assert.strictEqual(EX.extractPdf("x.pdf", { run: () => "pdf body here" }), "pdf body here"));
T("an empty extraction → a clear scanned-PDF error", () => assert.throws(() => EX.extractPdf("scan.pdf", { run: () => "   " }), /scanned\/image PDF/));

// ── extractText dispatch ─────────────────────────────────────────────────────
T(".txt is read directly", () => assert.strictEqual(EX.extractText(f("a.txt", "plain text")), "plain text"));
T(".md is read directly", () => assert.strictEqual(EX.extractText(f("b.md", "# Heading")), "# Heading"));
T(".json is read directly (not parsed)", () => assert.strictEqual(EX.extractText(f("c.json", '{"k":1}')), '{"k":1}'));
T(".html is stripped to text", () => assert.ok(/body text/.test(EX.extractText(f("d.html", "<html><body><p>body text</p></body></html>")))));
T("an unknown extension is best-effort read as UTF-8", () => assert.strictEqual(EX.extractText(f("e.weirdext", "still readable")), "still readable"));
T("a .pdf is routed through the injected pdfRun", () => assert.strictEqual(EX.extractText(f("g.pdf", "%PDF-ignored"), { pdfRun: () => "extracted pdf text" }), "extracted pdf text"));
T("a file with no extension is treated as plain text", () => assert.strictEqual(EX.extractText(f("README", "no extension here")), "no extension here"));

try { fs.rmSync(TMP, { recursive: true, force: true }); } catch {}
console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
