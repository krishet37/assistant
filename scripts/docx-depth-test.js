// DEPTH battery for docx — 16 adversarial scenarios. Read text out of a .docx and
// write a real .docx from text. Strongest tests are write→read round-trips. Also
// WordprocessingML→text (paragraphs→newlines, tabs/breaks, entity decode) and the
// not-a-Word-doc guard. Dependency-free (own zip reader/writer). No model.
const assert = require("assert");
const D = require("../src/work/docx");
const X = require("../src/work/xlsx");

let pass = 0, fail = 0;
const T = (name, fn) => { try { fn(); pass++; } catch (e) { fail++; console.log("FAIL ", name, "\n      ", String((e && e.message) || e).split("\n")[0]); } };

// ── xmlToText ────────────────────────────────────────────────────────────────
T("paragraph ends become newlines", () => assert.strictEqual(D.xmlToText("<w:p><w:r><w:t>one</w:t></w:r></w:p><w:p><w:r><w:t>two</w:t></w:r></w:p>"), "one\ntwo"));
T("a tab tag becomes a tab (mid-line, so trim keeps it)", () => assert.strictEqual(D.xmlToText("<w:p><w:r><w:t>a</w:t><w:tab/><w:t>b</w:t></w:r></w:p>"), "a\tb"));
T("a break tag becomes a newline", () => assert.ok(/a\nb/.test(D.xmlToText("<w:p><w:r><w:t>a</w:t><w:br/><w:t>b</w:t></w:r></w:p>"))));
T("entities are decoded", () => assert.strictEqual(D.xmlToText("<w:p><w:r><w:t>a &amp; b &lt;c&gt;</w:t></w:r></w:p>"), "a & b <c>"));
T("3+ blank lines collapse to a double newline", () => assert.ok(!/\n{3,}/.test(D.xmlToText("<w:p><w:t>a</w:t></w:p><w:p></w:p><w:p></w:p><w:p></w:p><w:p><w:t>b</w:t></w:p>"))));

// ── documentXml ──────────────────────────────────────────────────────────────
T("documentXml splits a string on blank lines into paragraphs", () => { const xml = D.documentXml("para one\n\npara two"); assert.strictEqual((xml.match(/<w:p>/g) || []).length, 2); });
T("documentXml accepts an array of blocks", () => { const xml = D.documentXml([{ text: "Heading", bold: true }, "body"]); assert.ok(/<w:b\/>/.test(xml) && (xml.match(/<w:p>/g) || []).length === 2); });
T("documentXml escapes XML special chars", () => assert.ok(/a &amp; b/.test(D.documentXml("a & b"))));
T("documentXml turns a single newline into a run break", () => assert.ok(/<w:br\/>/.test(D.documentXml("line1\nline2"))));

// ── write → read round-trips ─────────────────────────────────────────────────
T("round-trips a simple string", () => assert.strictEqual(D.read(D.toBuffer("hello world")), "hello world"));
T("round-trips multiple paragraphs (paragraph breaks become single newlines)", () => assert.strictEqual(D.read(D.toBuffer("first para\n\nsecond para")), "first para\nsecond para"));
T("round-trips an array of paragraphs", () => assert.strictEqual(D.read(D.toBuffer([{ text: "Title", bold: true }, "Body text"])), "Title\nBody text"));
T("round-trips text with special characters", () => assert.strictEqual(D.read(D.toBuffer("A & B < C > D")), "A & B < C > D"));
T("read accepts a Buffer directly", () => { const buf = D.toBuffer("buffered"); assert.strictEqual(D.read(buf), "buffered"); });

// ── guards ───────────────────────────────────────────────────────────────────
T("reading a non-Word zip throws a clear error", () => { const notWord = X.zip([{ name: "foo.txt", data: Buffer.from("x") }]); assert.throws(() => D.read(notWord), /not a Word document/); });
T("reading a non-zip buffer throws", () => assert.throws(() => D.read(Buffer.from("definitely not a zip"))));

console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
