// Contact book / CRM-lite — built entirely from the record book (meetings + mail
// follow-ups). No new storage: it indexes, per person, what you owe them AND
// what they owe you. You never appear as your own contact. Answers
// "what do I owe Jordan?", "who has the most open with me?", "what's open with
// Acme?". Pure read over src/work/records.js; `now` injected for testability.

const records = require("./records");

const norm = (s) => String(s || "").trim();
const key = (s) => norm(s).toLowerCase();

// Everyone who appears as the owner/recipient of a follow-up, with their open
// load. Sorted by who has the most open items (then most overdue).
function people({ now = () => new Date() } = {}) {
  const all = records.listFollowUps({ status: "all", now });
  const map = new Map();
  const isMe = require("../friday/profile").isMe;
  for (const f of all) {
    if (!f.who || isMe(f.who)) continue;
    const k = key(f.who);
    if (!map.has(k)) map.set(k, { name: norm(f.who), open: 0, overdue: 0, done: 0, iOwe: 0, theyOwe: 0, items: [], sources: new Set(), lastTouch: null });
    const p = map.get(k);
    if (f.status === "open") {
      p.open++; if (f.when === "overdue") p.overdue++; p.items.push(f);
      if (f.direction === "theirs") p.theyOwe++; else if (f.direction === "mine" || !f.direction) p.iOwe++;
    } else p.done++;
    p.sources.add(f.source);
    const t = f.createdAt || null;
    if (t && (!p.lastTouch || t > p.lastTouch)) p.lastTouch = t;
  }
  return [...map.values()]
    .map((p) => ({ ...p, sources: [...p.sources] }))
    .sort((a, b) => b.open - a.open || b.overdue - a.overdue || a.name.localeCompare(b.name));
}

// Detail for one person (case-insensitive, matches a partial name too).
function person(name, { now = () => new Date() } = {}) {
  const q = key(name);
  if (!q) return { error: "who?" };
  const match = people({ now }).filter((p) => key(p.name) === q || key(p.name).includes(q) || q.includes(key(p.name)));
  if (!match.length) return { name: norm(name), open: 0, items: [], note: "nothing open with them" };
  // merge if a partial matched several
  const merged = match.reduce((a, p) => ({
    name: match.length === 1 ? p.name : norm(name),
    open: a.open + p.open, overdue: a.overdue + p.overdue, done: a.done + p.done, iOwe: a.iOwe + p.iOwe, theyOwe: a.theyOwe + p.theyOwe,
    items: a.items.concat(p.items), sources: [...new Set(a.sources.concat(p.sources))],
    lastTouch: !a.lastTouch || (p.lastTouch && p.lastTouch > a.lastTouch) ? p.lastTouch : a.lastTouch,
  }), { open: 0, overdue: 0, done: 0, iOwe: 0, theyOwe: 0, items: [], sources: [] });
  merged.items.sort((a, b) => (a.due && b.due ? String(a.due).localeCompare(String(b.due)) : a.due ? -1 : b.due ? 1 : 0));
  return merged;
}

function render(p) {
  if (p.error) return p.error;
  if (!p.open) return `${p.name}: nothing open.`;
  const L = [`${p.name} — you owe ${p.iOwe || 0}, they owe you ${p.theyOwe || 0}${p.overdue ? ` (${p.overdue} overdue)` : ""}:`];
  for (const f of p.items) L.push(`  ${f.direction === "theirs" ? "⏳ they owe:" : f.direction === "others" ? "· FYI:" : "☐ you owe:"} ${f.what}${f.due ? ` (${String(f.due).slice(0, 10)})` : ""}${f.source === "mail" ? " [mail]" : ""}`);
  return L.join("\n");
}

module.exports = { people, person, render };
