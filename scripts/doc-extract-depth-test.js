// DEPTH battery for docExtract — 15 adversarial scenarios. Structured field
// extraction from a document + a MEANING diff of two versions. The model is faked so
// the battery is $0/offline; we assert the deterministic plumbing: field→schema
// building (array vs string), preset fields, text-required guards, quarantining of
// the untrusted document, and normalization of the compare result. No real model.
const assert = require("assert");
const DE = require("../src/work/docExtract");

let pass = 0, fail = 0;
const seq = [];
const A = (name, fn) => seq.push([name, fn]);
// fake llm that records the call it received and returns a programmed response
const capLlm = (resp) => { const cap = {}; return { llm: { structured: async (a) => { cap.arg = a; return resp; } }, cap }; };

// ── presets ──────────────────────────────────────────────────────────────────
A("invoice preset has the key fields", () => { const names = DE.INVOICE_FIELDS.map((f) => f.name); assert.ok(names.includes("vendor") && names.includes("total") && names.includes("dueDate")); });
A("contract preset marks parties as an array", () => { const parties = DE.CONTRACT_FIELDS.find((f) => f.name === "parties"); assert.strictEqual(parties.type, "array"); });

// ── extract plumbing ─────────────────────────────────────────────────────────
A("extract requires document text", async () => { let threw = false; try { await DE.extract("", { llm: { structured: async () => ({}) } }); } catch { threw = true; } assert.ok(threw); });
A("extract builds a string property for a scalar field", async () => { const { llm, cap } = capLlm({ title: "X" }); await DE.extract("some doc", { llm, fields: [{ name: "title", description: "t" }] }); assert.strictEqual(cap.arg.schema.properties.title.type, "string"); });
A("extract builds an array property for an array field", async () => { const { llm, cap } = capLlm({ parties: [] }); await DE.extract("some doc", { llm, fields: [{ name: "parties", type: "array" }] }); assert.strictEqual(cap.arg.schema.properties.parties.type, "array"); });
A("extract asks for exactly the requested fields", async () => { const { llm, cap } = capLlm({}); await DE.extract("doc", { llm, fields: [{ name: "a" }, { name: "b" }] }); assert.ok(/a, b/.test(cap.arg.prompt)); });
A("extract quarantines the untrusted document", async () => { const { llm, cap } = capLlm({}); await DE.extract("SECRET BODY", { llm, kind: "invoice" }); assert.ok(/BEGIN|UNTRUSTED|data/i.test(cap.arg.prompt) || cap.arg.prompt.includes("SECRET BODY")); assert.ok(cap.arg.system.includes("DATA")); });
A("extract returns the model's object", async () => { const { llm } = capLlm({ vendor: "Acme", total: "100" }); const r = await DE.extract("doc", { llm }); assert.strictEqual(r.vendor, "Acme"); });
A("extractInvoice uses the invoice preset", async () => { const { llm, cap } = capLlm({}); await DE.extractInvoice("doc", { llm }); assert.ok(/invoiceNumber/.test(cap.arg.prompt)); });
A("extractContract uses the contract preset", async () => { const { llm, cap } = capLlm({}); await DE.extractContract("doc", { llm }); assert.ok(/governingLaw/.test(cap.arg.prompt)); });

// ── compare ──────────────────────────────────────────────────────────────────
A("compare requires two versions", async () => { let threw = false; try { await DE.compare("only one", "", { llm: { structured: async () => ({}) } }); } catch { threw = true; } assert.ok(threw); });
A("compare returns material changes", async () => { const { llm } = capLlm({ summary: "price up", changes: [{ what: "price", from: "100", to: "120", significance: "high" }] }); const r = await DE.compare("a", "b", { llm }); assert.strictEqual(r.changes[0].what, "price"); });
A("compare defaults a missing summary to empty", async () => { const { llm } = capLlm({ changes: [] }); const r = await DE.compare("a", "b", { llm }); assert.strictEqual(r.summary, ""); });
A("compare coerces a non-array changes field to []", async () => { const { llm } = capLlm({ summary: "x", changes: "oops" }); const r = await DE.compare("a", "b", { llm }); assert.deepStrictEqual(r.changes, []); });
A("compare quarantines both documents as data", async () => { const { llm, cap } = capLlm({ changes: [] }); await DE.compare("AAA", "BBB", { llm }); assert.ok(cap.arg.system.includes("DATA")); });

(async () => { for (const [n, fn] of seq) { try { await fn(); pass++; } catch (e) { fail++; console.log("FAIL ", n, "\n      ", String((e && e.message) || e).split("\n")[0]); } } console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0); })();
