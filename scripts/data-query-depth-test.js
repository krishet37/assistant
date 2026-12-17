// DEPTH battery for dataQuery — 15 adversarial scenarios. NL question → ONE chosen
// operation (the model only PICKS op+args; the compute runs deterministically in
// tabular, so the number is never hallucinated). The model is faked so the battery
// is $0 and offline; we assert the deterministic execution + bounding + guards. The
// sample rows handed to the model are quarantined as data, never instructions.
const assert = require("assert");
const DQ = require("../src/work/dataQuery");

let pass = 0, fail = 0;
const seq = [];
const A = (name, fn) => seq.push([name, fn]);
// fake llm: returns whatever op we program for the test
const fakeLlm = (resp) => ({ structured: async () => resp });

const csv = "region,amount\nEast,100\nWest,50\nEast,30\nWest,20";

A("count returns the row total", async () => { const r = await DQ.answer(csv, "how many rows?", { llm: fakeLlm({ op: "count" }) }); assert.strictEqual(r.result, 4); });
A("aggregate sum grouped by a column", async () => { const r = await DQ.answer(csv, "total by region", { llm: fakeLlm({ op: "aggregate", fn: "sum", col: "amount", groupBy: "region" }) }); const east = r.result.find((x) => x.group === "East"); assert.strictEqual(east.value, 130); });
A("aggregate without groupBy returns a scalar", async () => { const r = await DQ.answer(csv, "total amount", { llm: fakeLlm({ op: "aggregate", fn: "sum", col: "amount" }) }); assert.strictEqual(r.result, 200); });
A("filter gt is numeric and counted", async () => { const r = await DQ.answer(csv, "rows over 40", { llm: fakeLlm({ op: "filter", col: "amount", compare: "gt", value: "40" }) }); assert.strictEqual(r.count, 2); });
A("groupCount tallies distinct values", async () => { const r = await DQ.answer(csv, "count per region", { llm: fakeLlm({ op: "groupCount", col: "region" }) }); assert.deepStrictEqual(r.result, [{ value: "East", count: 2 }, { value: "West", count: 2 }]); });
A("sort orders rows", async () => { const r = await DQ.answer(csv, "sort by amount desc", { llm: fakeLlm({ op: "sort", col: "amount", dir: "desc" }) }); assert.strictEqual(r.result[0].amount, "100"); });
A("select projects columns", async () => { const r = await DQ.answer(csv, "just regions", { llm: fakeLlm({ op: "select", cols: ["region"] }) }); assert.ok("region" in r.result[0] && !("amount" in r.result[0])); });
A("dedupe by a column", async () => { const r = await DQ.answer(csv, "unique regions", { llm: fakeLlm({ op: "dedupe", cols: ["region"] }) }); assert.strictEqual(r.count, 2); });
A("the chosen op + args are echoed for auditability", async () => { const r = await DQ.answer(csv, "x", { llm: fakeLlm({ op: "count", explanation: "counts rows" }) }); assert.strictEqual(r.op, "count"); assert.strictEqual(r.explanation, "counts rows"); });
A("rowsScanned reports the full dataset size", async () => { const r = await DQ.answer(csv, "x", { llm: fakeLlm({ op: "count" }) }); assert.strictEqual(r.rowsScanned, 4); });

// guards / bounding
A("empty data is rejected", async () => { let threw = false; try { await DQ.answer("", "q", { llm: fakeLlm({ op: "count" }) }); } catch { threw = true; } assert.ok(threw); });
A("a blank question is rejected", async () => { let threw = false; try { await DQ.answer(csv, "   ", { llm: fakeLlm({ op: "count" }) }); } catch { threw = true; } assert.ok(threw); });
A("an unsupported op throws", async () => { let threw = false; try { await DQ.answer(csv, "q", { llm: fakeLlm({ op: "launchMissiles" }) }); } catch { threw = true; } assert.ok(threw); });
A("large row results are bounded to 50 and flagged truncated", async () => {
  const big = "n\n" + Array.from({ length: 120 }, (_, i) => i).join("\n");
  const r = await DQ.answer(big, "all", { llm: fakeLlm({ op: "sort", col: "n", dir: "asc" }) });
  assert.strictEqual(r.result.length, 50); assert.strictEqual(r.truncated, true);
});
A("a small result is not flagged truncated", async () => { const r = await DQ.answer(csv, "x", { llm: fakeLlm({ op: "sort", col: "amount" }) }); assert.strictEqual(r.truncated, false); });

(async () => { for (const [n, fn] of seq) { try { await fn(); pass++; } catch (e) { fail++; console.log("FAIL ", n, "\n      ", String((e && e.message) || e).split("\n")[0]); } } console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0); })();
