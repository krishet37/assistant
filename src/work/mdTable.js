// Parse a Markdown / pipe table into rows — the "I pasted a table, give me the
// data" need. Deterministic, no model. Handles leading/trailing pipes, the
// --- | --- separator row, and ragged rows (padded/truncated to the header).
//
//   | Name | Score |        -> [{ Name:"Ada", Score:"97" }, ...]
//   |------|-------|
//   | Ada  | 97    |

function splitRow(line) {
  let s = line.trim();
  if (s.startsWith("|")) s = s.slice(1);
  if (s.endsWith("|")) s = s.slice(0, -1);
  // split on unescaped pipes
  return s.split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, "|"));
}

const isSeparator = (line) => /^\s*\|?\s*:?-{1,}:?\s*(\|\s*:?-{1,}:?\s*)*\|?\s*$/.test(line) && line.includes("-");

// parse(text) -> { headers, rows }.  rows are objects keyed by the header.
function parse(text) {
  const lines = String(text == null ? "" : text).split(/\r?\n/).filter((l) => l.includes("|"));
  if (!lines.length) return { headers: [], rows: [] };
  // find the header: first line whose NEXT line is a separator
  let h = 0;
  while (h < lines.length - 1 && !isSeparator(lines[h + 1])) h++;
  const headers = splitRow(lines[h]).map((x, i) => x || `col${i + 1}`);
  const rows = [];
  for (let i = h + 2; i < lines.length; i++) {
    if (isSeparator(lines[i])) continue;
    const cells = splitRow(lines[i]);
    const o = {};
    headers.forEach((hd, j) => { o[hd] = cells[j] == null ? "" : cells[j]; });
    rows.push(o);
  }
  return { headers, rows };
}

module.exports = { parse, splitRow, isSeparator };
