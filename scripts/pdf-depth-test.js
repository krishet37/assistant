// DEPTH battery for pdf — 18 adversarial scenarios. A dependency-free PDF writer:
// word-wrap + pagination (layout) and a byte-accurate document (toBuffer) with a
// catalog/pages/font and a correct xref. We assert the structure and invariants a
// valid PDF needs, and that escaping/pagination behave. Pure bytes-out. No model.
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const P = require("../src/work/pdf");

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fri-pdf-"));
let pass = 0, fail = 0;
const T = (name, fn) => { try { fn(); pass++; } catch (e) { fail++; console.log("FAIL ", name, "\n      ", String((e && e.message) || e).split("\n")[0]); } };

// ── layout ───────────────────────────────────────────────────────────────────
T("short text is a single line", () => assert.deepStrictEqual(P.layout("hello world", { maxChars: 100, linesPerPage: 50 }), [["hello world"]]));
T("a long paragraph wraps at the char width", () => { const pages = P.layout("word ".repeat(50).trim(), { maxChars: 20, linesPerPage: 100 }); assert.ok(pages[0].every((l) => l.length <= 20) && pages[0].length > 1); });
T("blank lines are preserved", () => assert.deepStrictEqual(P.layout("a\n\nb", { maxChars: 100, linesPerPage: 100 }), [["a", "", "b"]]));
T("a word longer than the width is hard-wrapped", () => { const pages = P.layout("x".repeat(30), { maxChars: 10, linesPerPage: 100 }); assert.ok(pages[0].every((l) => l.length <= 10) && pages[0].length === 3); });
T("lines paginate into pages", () => { const pages = P.layout("l1\nl2\nl3\nl4\nl5", { maxChars: 100, linesPerPage: 2 }); assert.strictEqual(pages.length, 3); });
T("empty text yields one empty page", () => assert.deepStrictEqual(P.layout("", { maxChars: 50, linesPerPage: 10 }), [[""]]));

// ── toBuffer structure ───────────────────────────────────────────────────────
const buf = P.toBuffer("Hello, this is a PDF.");
const s = buf.toString("latin1");
T("starts with the PDF header", () => assert.ok(s.startsWith("%PDF-1.4")));
T("ends with %%EOF", () => assert.ok(/%%EOF\s*$/.test(s)));
T("declares a Catalog", () => assert.ok(/\/Type \/Catalog/.test(s)));
T("declares a Pages tree", () => assert.ok(/\/Type \/Pages/.test(s)));
T("embeds the Helvetica font", () => assert.ok(/\/BaseFont \/Helvetica/.test(s)));
T("has an xref table and startxref", () => assert.ok(/\nxref\n/.test(s) && /startxref\n\d+/.test(s)));
T("a short doc is one page (/Count 1)", () => assert.ok(/\/Count 1\b/.test(s)));
T("the text content is present (as a Tj string)", () => assert.ok(/\(Hello, this is a PDF\.\) Tj/.test(s)));
T("parentheses in text are escaped", () => { const b = P.toBuffer("call (now)").toString("latin1"); assert.ok(/call \\\(now\\\)/.test(b)); });
T("a long document spans multiple pages", () => { const big = Array.from({ length: 60 }, (_, i) => "line " + i).join("\n"); const m = P.toBuffer(big).toString("latin1"); const cnt = +(m.match(/\/Count (\d+)/) || [])[1]; assert.ok(cnt >= 2); });

// ── write ────────────────────────────────────────────────────────────────────
T("write creates a .pdf file", () => { const out = P.write(path.join(dir, "doc"), "content"); assert.ok(/\.pdf$/.test(out) && fs.existsSync(out)); });
T("write joins an array of paragraphs", () => { const out = P.write(path.join(dir, "multi.pdf"), ["para one", "para two"]); const txt = fs.readFileSync(out, "latin1"); assert.ok(/para one/.test(txt) && /para two/.test(txt)); });

console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
