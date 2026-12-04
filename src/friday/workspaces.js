// Workspaces — separate dashboards for separate streams of work.
//
// Defaults: "Walmart Vriddhi" (anything mentioning walmart / vriddhi) and
// "Initiatives" (everything else). Every meeting and ledger item belongs to
// one. When you record, import or add something, it goes to the workspace you
// have open (or the one you pick). Older items and mail without a workspace
// are sorted by keyword. Edit names/keywords in <data>/profile.json:
//   "workspaces": [{ "id": "walmart-vriddhi", "name": "Walmart Vriddhi", "keywords": ["walmart", "vriddhi"] }, ...]

const profile = require("./profile");

const DEFAULTS = [
  { id: "walmart-vriddhi", name: "Walmart Vriddhi", keywords: ["walmart", "vriddhi", "walmart.com"] },
  { id: "initiatives", name: "Initiatives", keywords: [] },
];

function list() {
  const p = profile.load();
  const ws = Array.isArray(p.workspaces) && p.workspaces.length ? p.workspaces : DEFAULTS;
  return ws.map((w) => ({ id: String(w.id), name: String(w.name || w.id), keywords: (w.keywords || []).map((k) => String(k).toLowerCase()) }));
}

// The catch-all: the first workspace without keywords (else the last one).
function fallback() {
  const ws = list();
  return (ws.find((w) => !w.keywords.length) || ws[ws.length - 1]).id;
}

function classify(text) {
  const s = String(text || "").toLowerCase();
  for (const w of list()) if (w.keywords.some((k) => k && s.includes(k))) return w.id;
  return fallback();
}

function current() {
  const id = profile.load().workspace;
  return list().some((w) => w.id === id) ? id : list()[0].id;
}
function setCurrent(id) {
  const w = find(id);
  if (!w) throw new Error(`no workspace '${id}'`);
  profile.save({ workspace: w.id });
  return w.id;
}
// by id, or by name / first word ("walmart", "initiatives")
function find(q) {
  const s = String(q || "").toLowerCase().trim();
  return list().find((w) => w.id === s || w.name.toLowerCase() === s || w.name.toLowerCase().startsWith(s) || w.id.startsWith(s)) || null;
}
const name = (id) => (list().find((w) => w.id === id) || { name: id }).name;

// Which workspace an item belongs to: its own tag, else by keyword.
function of(item) {
  if (item && item.workspace && list().some((w) => w.id === item.workspace)) return item.workspace;
  return classify([item && item.sourceTitle, item && item.title, item && item.what, item && item.who, item && item.subject, item && item.from, item && item.preview].filter(Boolean).join(" "));
}

module.exports = { list, classify, current, setCurrent, find, name, of, fallback, DEFAULTS };
