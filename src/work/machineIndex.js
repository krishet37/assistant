// Whole-machine index & instant recall (#16) — a persistent local search engine
// over your files' CONTENT. Build it once; then ask "where's the file that
// mentions X?" and get an answer in milliseconds, without re-scanning the disk.
// A human can't remember or hand-search a whole drive; Friday can. Deterministic,
// free, local — nothing leaves the machine. Built on fileTools.walk.
//
// Design: an inverted index { token -> [docId] } plus a doc table { id, path,
// size, mtime, snippet }. Persisted as JSON. Re-indexing is INCREMENTAL — only
// files whose mtime changed are re-read. Query tokenizes the question, intersects
// postings, and ranks by how many query tokens a doc matches.

const fs = require("fs");
const path = require("path");
const { walk, TEXT_EXT } = require("./fileTools");
let withinAllowed = () => true, allowedRoots = null;
try { ({ withinAllowed } = require("../desktop/fileOps")); } catch {}
try { ({ allowedRoots } = require("../sandbox/fileAccess")); } catch {}

const FILE = process.env.FRIDAY_INDEX_FILE || path.join(__dirname, "..", "..", "data", "friday", "machine-index.json");
const STOP = new Set("the a an and or of to in on for is are was be it this that with as at by from".split(" "));

const tokenize = (text) => {
  const seen = new Set();
  for (const w of String(text).toLowerCase().match(/[a-z0-9_]{2,}/g) || []) if (!STOP.has(w) && w.length <= 40) seen.add(w);
  return seen;
};

function load() {
  try { const o = JSON.parse(fs.readFileSync(FILE, "utf8")); if (o && o.docs && o.index) return o; } catch {}
  return { docs: {}, index: {}, built: null };
}
function save(idx) { try { fs.mkdirSync(path.dirname(FILE), { recursive: true }); fs.writeFileSync(FILE, JSON.stringify(idx)); } catch {} }

// build({ roots, exts, max, reset }) -> { docs, indexedFiles, tokens, skipped, took }
// Incremental: keeps docs whose file is unchanged; re-reads only new/changed ones.
function build({ roots, exts, max = 20000, reset = false, read = (f) => fs.readFileSync(f, "utf8") } = {}) {
  const t0 = Date.now();
  const scanRoots = roots || (allowedRoots ? allowedRoots() : [process.cwd()]);
  const allow = exts ? new Set(exts.map((e) => (e[0] === "." ? e : "." + e).toLowerCase())) : TEXT_EXT;
  const prev = reset ? { docs: {}, index: {} } : load();
  const byPath = {}; for (const d of Object.values(prev.docs || {})) byPath[d.path] = d;
  const docs = {}; const index = {}; let nextId = 1, indexed = 0, skipped = 0, reused = 0;
  const addPostings = (id, tokens) => { for (const tk of tokens) (index[tk] || (index[tk] = [])).push(id); };

  for (const root of scanRoots) {
    if (!fs.existsSync(root)) continue;
    for (const file of walk(root, { max })) {
      if (!allow.has(path.extname(file).toLowerCase())) continue;
      let st; try { st = fs.statSync(file); } catch { continue; }
      if (st.size > 5 * 1024 * 1024) { skipped++; continue; }
      const id = nextId++;
      const old = byPath[file];
      if (old && old.mtime === st.mtimeMs && old.tokens) { // unchanged -> reuse tokens
        docs[id] = { id, path: file, size: st.size, mtime: st.mtimeMs, snippet: old.snippet, tokens: old.tokens };
        addPostings(id, old.tokens); reused++; continue;
      }
      let text; try { text = read(file); } catch { skipped++; continue; }
      const tokens = [...tokenize(text)];
      docs[id] = { id, path: file, size: st.size, mtime: st.mtimeMs, snippet: String(text).replace(/\s+/g, " ").trim().slice(0, 160), tokens };
      addPostings(id, tokens); indexed++;
    }
  }
  const out = { docs, index, built: Date.now() };
  save(out);
  return { indexedFiles: indexed, reused, skipped, docs: Object.keys(docs).length, tokens: Object.keys(index).length, took: Date.now() - t0 };
}

// Within edit distance 1 (one insert/delete/substitution)? For typo tolerance.
function editDist1(a, b) {
  if (a === b) return true;
  const la = a.length, lb = b.length;
  if (Math.abs(la - lb) > 1) return false;
  let i = 0, j = 0, edits = 0;
  while (i < la && j < lb) {
    if (a[i] === b[j]) { i++; j++; continue; }
    if (++edits > 1) return false;
    if (la > lb) i++; else if (lb > la) j++; else { i++; j++; }
  }
  return true;
}
// How well does an index token match a query token: 1 exact, 0.6 prefix (partial
// word, "budg"->"budget"), 0.5 typo (edit distance 1), else 0.
function fuzzyMatch(qtok, token) {
  if (token === qtok) return 1;
  if (token.length >= 4 && qtok.length >= 3 && (token.startsWith(qtok) || qtok.startsWith(token)) && Math.abs(token.length - qtok.length) <= 4) return 0.6;
  if (qtok.length >= 4 && editDist1(qtok, token)) return 0.5;
  return 0;
}

// query(q, { limit, fuzzy }) -> { hits:[{path,score,matched,snippet}], total }.
// Exact token hits score 1; a query token with NO exact match falls back to fuzzy
// (prefix/typo) over the index keys — so partial words and misspellings still find
// the file. Ranks by summed score.
function query(q, { limit = 20, idx, fuzzy = true } = {}) {
  const index = idx || load();
  const qTokens = [...tokenize(q)];
  if (!qTokens.length) return { hits: [], total: 0, note: "nothing to search for" };
  const score = {}; const matchedTokens = {};
  const keys = fuzzy ? Object.keys(index.index) : [];
  for (const tk of qTokens) {
    const exact = index.index[tk];
    if (exact && exact.length) { for (const id of exact) { score[id] = (score[id] || 0) + 1; (matchedTokens[id] || (matchedTokens[id] = new Set())).add(tk); } continue; }
    if (fuzzy) for (const key of keys) { const w = fuzzyMatch(tk, key); if (w > 0) for (const id of index.index[key]) { score[id] = (score[id] || 0) + w; (matchedTokens[id] || (matchedTokens[id] = new Set())).add(tk); } }
  }
  const ranked = Object.entries(score).map(([id, s]) => ({ id: +id, score: Math.round(s * 100) / 100 })).sort((a, b) => b.score - a.score).slice(0, limit);
  const hits = ranked.map(({ id, score: s }) => { const d = index.docs[id]; return { path: d.path, score: s, matched: (matchedTokens[id] ? matchedTokens[id].size : 0) + "/" + qTokens.length, snippet: d.snippet }; });
  return { hits, total: ranked.length, queryTokens: qTokens.length };
}

function stats({ idx } = {}) { const i = idx || load(); return { files: Object.keys(i.docs || {}).length, tokens: Object.keys(i.index || {}).length, built: i.built, builtAt: i.built ? new Date(i.built).toLocaleString() : "never" }; }

module.exports = { build, query, stats, tokenize, FILE };
