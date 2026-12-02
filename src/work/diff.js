// Deterministic text diff — compare two versions of a document/text and show
// exactly what changed. A machine-edge job: a person re-reading two contracts
// misses a changed clause; a line-level diff catches every one. Pure LCS over
// lines (O(n*m) on the line count), no model, no cost.
//
// diffLines(a, b) -> { added:[{line,text}], removed:[{line,text}], summary }
// diffText(a, b)  -> a readable +/- block.

function splitLines(s) { return String(s == null ? "" : s).replace(/\r\n?/g, "\n").split("\n"); }

// Longest-common-subsequence table over two line arrays, then walk it back to a
// sequence of ops: "same" | "add" | "del".
function lcsOps(A, B) {
  const n = A.length, m = B.length;
  const dp = Array.from({ length: n + 1 }, () => new Int32Array(m + 1));
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--)
      dp[i][j] = A[i] === B[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const ops = [];
  let i = 0, j = 0;
  while (i < n && j < m) {
    if (A[i] === B[j]) { ops.push({ op: "same", text: A[i], a: i, b: j }); i++; j++; }
    else if (dp[i + 1][j] >= dp[i][j + 1]) { ops.push({ op: "del", text: A[i], a: i }); i++; }
    else { ops.push({ op: "add", text: B[j], b: j }); j++; }
  }
  while (i < n) ops.push({ op: "del", text: A[i], a: i++ });
  while (j < m) ops.push({ op: "add", text: B[j], b: j++ });
  return ops;
}

function diffLines(a, b) {
  const ops = lcsOps(splitLines(a), splitLines(b));
  const added = ops.filter((o) => o.op === "add").map((o) => ({ line: o.b + 1, text: o.text }));
  const removed = ops.filter((o) => o.op === "del").map((o) => ({ line: o.a + 1, text: o.text }));
  const same = ops.filter((o) => o.op === "same").length;
  return { ops, added, removed, same, summary: `${added.length} added, ${removed.length} removed, ${same} unchanged`, changed: added.length + removed.length > 0 };
}

// A readable +/- rendering (unified-ish), with a little surrounding context.
function diffText(a, b, { context = 1 } = {}) {
  const { ops } = diffLines(a, b);
  const out = [];
  ops.forEach((o, idx) => {
    if (o.op === "add") out.push(`+ ${o.text}`);
    else if (o.op === "del") out.push(`- ${o.text}`);
    else {
      // keep context lines near a change
      const near = ops.slice(Math.max(0, idx - context), idx + context + 1).some((x) => x.op !== "same");
      if (near) out.push(`  ${o.text}`);
    }
  });
  return out.join("\n");
}

module.exports = { diffLines, diffText, lcsOps };
