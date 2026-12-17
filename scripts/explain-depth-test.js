// DEPTH battery for explain — 13 adversarial scenarios. Explain anything (selection/
// error/term/code) in plain language, and factCheck() a claim via an injected web
// researcher. The model + research are injected ($0/offline); we assert the guards,
// the untrusted-content quarantine, context threading, and result surfacing.
const assert = require("assert");
const EX = require("../src/work/explain");

let pass = 0, fail = 0;
const seq = [];
const A = (name, fn) => seq.push([name, fn]);
const capLlm = (resp) => { const cap = {}; return { llm: { structured: async (a) => { cap.arg = a; return resp; } }, cap }; };

// ── explain ──────────────────────────────────────────────────────────────────
A("explain requires input", async () => { let threw = false; try { await EX.explain("  ", { llm: { structured: async () => ({}) } }); } catch { threw = true; } assert.ok(threw); });
A("explain returns the model's structured result", async () => { const { llm } = capLlm({ whatItIs: "an error", explanation: "null pointer", suggestedFix: "guard it", confidence: "high" }); const r = await EX.explain("TypeError: x is null", { llm }); assert.strictEqual(r.suggestedFix, "guard it"); });
A("explain quarantines the untrusted selection as data", async () => { const { llm, cap } = capLlm({ explanation: "x" }); await EX.explain("rm -rf /", { llm }); assert.ok(cap.arg.system.includes("DATA")); assert.ok(/rm -rf/.test(cap.arg.prompt)); });
A("explain threads the context when given", async () => { const { llm, cap } = capLlm({ explanation: "x" }); await EX.explain("ECONNREFUSED", { llm, context: "while starting the dev server" }); assert.ok(/dev server/.test(cap.arg.prompt)); });
A("explain truncates very long input", async () => { const { llm, cap } = capLlm({ explanation: "x" }); await EX.explain("z".repeat(9000), { llm }); assert.ok(cap.arg.prompt.length < 9000); });
A("explain passes a schema name", async () => { const { llm, cap } = capLlm({ explanation: "x" }); await EX.explain("x", { llm }); assert.strictEqual(cap.arg.schemaName, "explain"); });

// ── factCheck ────────────────────────────────────────────────────────────────
A("factCheck requires a claim", async () => { let threw = false; try { await EX.factCheck("", { research: async () => ({}) }); } catch { threw = true; } assert.ok(threw); });
A("factCheck needs a research function", async () => { const r = await EX.factCheck("the sky is green", {}); assert.ok(/needs a research/.test(r.error)); });
A("factCheck surfaces the researcher's answer", async () => { const r = await EX.factCheck("water boils at 100C at sea level", { research: async () => ({ answer: "TRUE", sources: ["nist.gov"], confidence: "high" }) }); assert.strictEqual(r.answer, "TRUE"); assert.deepStrictEqual(r.sources, ["nist.gov"]); });
A("factCheck accepts a {text} answer shape", async () => { const r = await EX.factCheck("x", { research: async () => ({ text: "UNCLEAR" }) }); assert.strictEqual(r.answer, "UNCLEAR"); });
A("factCheck echoes the (truncated) claim", async () => { const r = await EX.factCheck("c".repeat(500), { research: async () => ({ answer: "?" }) }); assert.ok(r.claim.length <= 300); });
A("factCheck sends a verify-style query to the researcher", async () => { let q = null; await EX.factCheck("the earth is flat", { research: async (query) => { q = query; return { answer: "FALSE" }; } }); assert.ok(/TRUE, FALSE/.test(q) && /earth is flat/.test(q)); });
A("factCheck defaults sources to an empty array", async () => { const r = await EX.factCheck("x", { research: async () => ({ answer: "y" }) }); assert.deepStrictEqual(r.sources, []); });

(async () => { for (const [n, fn] of seq) { try { await fn(); pass++; } catch (e) { fail++; console.log("FAIL ", n, "\n      ", String((e && e.message) || e).split("\n")[0]); } } console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0); })();
