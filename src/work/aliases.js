// PERSON ALIASES — teach Friday that "AT" / "Avery" means "Avery Taylor", so a
// shorthand in a meeting or mail resolves to the real person in the ledger.
// Learned from the user's own corrections (conservatively) and settable by hand.
// Stored in profile.json as { personAliases: { "at": "Avery Taylor", ... } }.

const profile = require("../friday/profile");
const norm = (s) => String(s || "").trim();
const PLACEHOLDER = /^(speaker|caller)\s+[a-z]{1,2}$/i;
const SELF = /^(me|myself|i)$/i;

function map() { const p = profile.load(); return p.personAliases && typeof p.personAliases === "object" ? { ...p.personAliases } : {}; }
function save(m) { profile.save({ personAliases: m }); }

// "AT" -> "Avery Taylor"; a compound "AT & RV" resolves each part.
function resolve(name) {
  if (!name) return name;
  const m = map();
  return norm(name).split(/\s*(?:&|,|\/|\band\b|\+)\s*/i).map((part) => {
    const p = part.trim(); if (!p) return p;
    return m[p.toLowerCase()] || p;
  }).filter(Boolean).join(" & ");
}

const initials = (full) => norm(full).toLowerCase().split(/\s+/).map((w) => w[0] || "").join("");
// Record from -> to. auto=true only accepts an abbreviation / initials / prefix
// of the target (so correcting one PERSON to a different person isn't learned).
function learn(from, to, { auto = false } = {}) {
  const f = norm(from).toLowerCase(), t = norm(to);
  if (!f || !t || f === t.toLowerCase()) return { ok: false };
  if (SELF.test(f) || PLACEHOLDER.test(from) || SELF.test(t) || PLACEHOLDER.test(to)) return { ok: false };
  if (auto && !(f.length <= 3 || f === initials(t) || t.toLowerCase().startsWith(f))) return { ok: false };
  const m = map(); m[f] = t; save(m);
  return { ok: true, from: f, to: t };
}
function forget(from) { const m = map(); const k = norm(from).toLowerCase(); const had = k in m; delete m[k]; save(m); return { ok: true, removed: had ? 1 : 0 }; }
function list() { return Object.entries(map()).map(([from, to]) => ({ from, to })); }

module.exports = { resolve, learn, forget, list, map };
