// Spreadsheet report pipeline — take rows (from a CSV/xlsx) and produce a real
// analysis: a per-column PROFILE (type, missing, distinct, numeric stats, top
// categories) and, on request, a grouped SUMMARY (sum/avg/count by a column),
// written out as a formatted .xlsx. Deterministic and free — the math is computed,
// not guessed. Builds on tabular (aggregation) + xlsx (writing).

const T = require("./tabular");
const xlsx = require("./xlsx");

const isNum = (v) => v !== "" && v != null && Number.isFinite(Number(String(v).replace(/,/g, "")));
const num = (v) => Number(String(v).replace(/,/g, ""));

// profile(rows) -> { rows, columns:[{name,type,count,missing,distinct,min,max,mean,median,top}] }
function profile(rows) {
  if (!Array.isArray(rows) || !rows.length) return { rows: 0, columns: [] };
  const cols = [...new Set(rows.flatMap((r) => Object.keys(r)))];
  const columns = cols.map((name) => {
    const vals = rows.map((r) => r[name]);
    const present = vals.filter((v) => v !== "" && v != null);
    const missing = vals.length - present.length;
    const nums = present.filter(isNum).map(num);
    const numeric = present.length > 0 && nums.length >= present.length * 0.8;
    const distinct = new Set(present.map((v) => String(v))).size;
    const col = { name, type: numeric ? "number" : "text", count: present.length, missing, distinct };
    if (numeric && nums.length) {
      const sorted = [...nums].sort((a, b) => a - b);
      col.min = sorted[0]; col.max = sorted[sorted.length - 1];
      col.sum = Math.round(nums.reduce((a, b) => a + b, 0) * 1e6) / 1e6;
      col.mean = Math.round((col.sum / nums.length) * 1e4) / 1e4;
      col.median = sorted.length % 2 ? sorted[(sorted.length - 1) / 2] : (sorted[sorted.length / 2 - 1] + sorted[sorted.length / 2]) / 2;
    } else {
      const freq = {};
      for (const v of present) freq[String(v)] = (freq[String(v)] || 0) + 1;
      col.top = Object.entries(freq).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([value, n]) => ({ value, n }));
    }
    return col;
  });
  return { rows: rows.length, columns };
}

// summarize(rows, { groupBy, valueCol, agg }) -> grouped rows with a total.
// agg: sum | avg | count | min | max. With no valueCol, counts rows per group.
function summarize(rows, { groupBy, valueCol, agg = "sum" } = {}) {
  if (!groupBy) return { error: "groupBy column is required" };
  const groups = {};
  for (const r of rows) {
    const k = String(r[groupBy] ?? "(blank)");
    (groups[k] || (groups[k] = [])).push(r);
  }
  const out = Object.entries(groups).map(([key, grp]) => {
    let value;
    if (!valueCol || agg === "count") value = grp.length;
    else { const ns = grp.map((r) => r[valueCol]).filter(isNum).map(num); value = ns.length ? (agg === "avg" ? Math.round((ns.reduce((a, b) => a + b, 0) / ns.length) * 100) / 100 : agg === "min" ? Math.min(...ns) : agg === "max" ? Math.max(...ns) : ns.reduce((a, b) => a + b, 0)) : 0; }
    return { [groupBy]: key, [`${agg}_${valueCol || "rows"}`]: value };
  }).sort((a, b) => Object.values(b)[1] - Object.values(a)[1]);
  return { rows: out, groupBy, metric: `${agg}_${valueCol || "rows"}` };
}

// report(rows, { groupBy, valueCol, agg, outFile, currency }) -> writes an xlsx
// (grouped summary with a live Total when numeric) and returns the profile+summary.
function report(rows, { groupBy, valueCol, agg = "sum", outFile, currency } = {}) {
  if (!Array.isArray(rows) || !rows.length) return { error: "no rows to report on" };
  const prof = profile(rows);
  let summary = null;
  if (groupBy) {
    const s = summarize(rows, { groupBy, valueCol, agg });
    if (s.error) return s;
    summary = s;
  }
  let path = null;
  if (outFile) {
    const sheetRows = summary ? summary.rows : rows;
    const metric = summary && summary.metric;
    try {
      if (summary && metric && valueCol) {
        if (currency) process.env.FRIDAY_CURRENCY = currency;
        const withTot = xlsx.withTotals(sheetRows, { sum: [metric], fmt: { [metric]: "number" }, label: groupBy });
        xlsx.writeXlsx(outFile, withTot);
      } else xlsx.writeXlsx(outFile, sheetRows);
      path = outFile;
    } catch (e) { return { error: `couldn't write the report: ${e.message}`, profile: prof, summary }; }
  }
  return { profile: prof, summary, path, message: `profiled ${prof.rows} rows × ${prof.columns.length} columns${summary ? `; summarized ${agg} of ${valueCol || "rows"} by ${groupBy}` : ""}${path ? `; wrote ${path}` : ""}` };
}

module.exports = { profile, summarize, report };
