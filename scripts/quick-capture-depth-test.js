// DEPTH battery for quickCapture — 18 adversarial scenarios. A spoken brain-dump →
// structured NOTE/TASK/FOLLOW-UP/IDEA items, with the actionable ones filed into the
// record book. The model + transcribe + records are injected so it's $0/offline. We
// assert the deterministic normalization (kind whitelist, ISO-date guard, empty-text
// drop) and the filing rules (only task/follow-up filed). Untrusted text quarantined.
const assert = require("assert");
const QC = require("../src/work/quickCapture");

let pass = 0, fail = 0;
const seq = [];
const A = (name, fn) => seq.push([name, fn]);
const capLlm = (resp) => { const cap = {}; return { llm: { structured: async (a) => { cap.arg = a; return resp; } }, cap }; };

// ── structure: guards + normalization ────────────────────────────────────────
A("structure rejects empty input", async () => { let threw = false; try { await QC.structure("", { llm: { structured: async () => ({}) } }); } catch { threw = true; } assert.ok(threw); });
A("structure keeps a valid item", async () => { const { llm } = capLlm({ summary: "s", items: [{ kind: "task", text: "ship it" }] }); const r = await QC.structure("x", { llm }); assert.strictEqual(r.items[0].text, "ship it"); });
A("an unknown kind falls back to note", async () => { const { llm } = capLlm({ items: [{ kind: "reminder", text: "x" }] }); const r = await QC.structure("x", { llm }); assert.strictEqual(r.items[0].kind, "note"); });
A("an item with empty text is dropped", async () => { const { llm } = capLlm({ items: [{ kind: "task", text: "  " }, { kind: "note", text: "keep" }] }); const r = await QC.structure("x", { llm }); assert.strictEqual(r.items.length, 1); });
A("a valid ISO due is kept", async () => { const { llm } = capLlm({ items: [{ kind: "task", text: "t", due: "2026-12-22" }] }); const r = await QC.structure("x", { llm }); assert.strictEqual(r.items[0].due, "2026-12-22"); });
A("a non-ISO due is nulled", async () => { const { llm } = capLlm({ items: [{ kind: "task", text: "t", due: "next week" }] }); const r = await QC.structure("x", { llm }); assert.strictEqual(r.items[0].due, null); });
A("a due embedded in prose is extracted", async () => { const { llm } = capLlm({ items: [{ kind: "task", text: "t", due: "by 2026-12-22 please" }] }); const r = await QC.structure("x", { llm }); assert.strictEqual(r.items[0].due, "2026-12-22"); });
A("who defaults to null", async () => { const { llm } = capLlm({ items: [{ kind: "note", text: "t" }] }); const r = await QC.structure("x", { llm }); assert.strictEqual(r.items[0].who, null); });
A("summary is carried through", async () => { const { llm } = capLlm({ summary: "groceries + calls", items: [] }); const r = await QC.structure("x", { llm }); assert.strictEqual(r.summary, "groceries + calls"); });
A("the brain-dump is quarantined as data", async () => { const { llm, cap } = capLlm({ items: [] }); await QC.structure("buy milk", { llm }); assert.ok(cap.arg.system.includes("DATA")); });
A("today is threaded into the system prompt", async () => { const { llm, cap } = capLlm({ items: [] }); await QC.structure("x", { llm, today: "2026-06-15" }); assert.ok(cap.arg.system.includes("2026-06-15")); });

// ── file: only actionable items are filed ────────────────────────────────────
const mkStore = () => { const filed = []; return { filed, addFollowUp: (f) => { filed.push(f); return { followUp: { id: "id" + filed.length } }; } }; };
A("file files tasks and follow-ups", () => { const s = mkStore(); const r = QC.file({ items: [{ kind: "task", text: "a" }, { kind: "follow-up", text: "b", who: "Rahul" }] }, { addFollowUp: s.addFollowUp }); assert.strictEqual(r.filed, 2); assert.strictEqual(s.filed.length, 2); });
A("file does NOT file notes or ideas, but counts them kept", () => { const s = mkStore(); const r = QC.file({ items: [{ kind: "note", text: "n" }, { kind: "idea", text: "i" }, { kind: "task", text: "t" }] }, { addFollowUp: s.addFollowUp }); assert.strictEqual(r.filed, 1); assert.strictEqual(r.kept, 2); });
A("file passes who/due/text through to the record", () => { const s = mkStore(); QC.file({ items: [{ kind: "follow-up", text: "call", who: "Priya", due: "2026-12-20" }] }, { addFollowUp: s.addFollowUp }); assert.deepStrictEqual([s.filed[0].who, s.filed[0].what, s.filed[0].due], ["Priya", "call", "2026-12-20"]); });
A("file without addFollowUp errors", () => assert.ok(/addFollowUp/.test(QC.file({ items: [] }, {}).error)));

// ── fromVoice ────────────────────────────────────────────────────────────────
A("fromVoice needs a transcribe source", async () => { let threw = false; try { await QC.fromVoice({}); } catch { threw = true; } assert.ok(threw); });
A("fromVoice reports when nothing is heard", async () => { const r = await QC.fromVoice({ transcribe: async () => "" }); assert.strictEqual(r.ok, false); });
A("fromVoice structures a heard transcript", async () => { const { llm } = capLlm({ summary: "s", items: [{ kind: "task", text: "do x" }] }); const r = await QC.fromVoice({ transcribe: async () => "do x tomorrow", llm }); assert.ok(r.ok && r.items[0].text === "do x" && r.transcript === "do x tomorrow"); });

(async () => { for (const [n, fn] of seq) { try { await fn(); pass++; } catch (e) { fail++; console.log("FAIL ", n, "\n      ", String((e && e.message) || e).split("\n")[0]); } } console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0); })();
