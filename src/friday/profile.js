// Who "you" are, so Friday can split every action item into
//   • you owe            (you own it)
//   • owed to you        (someone else owns it and it's for you)
//   • others             (between other people — FYI)
//
// Set once in .env:
//   FRIDAY_ME_NAME=Krish Shetty
//   FRIDAY_ME_ALIASES=Krish,KS
//   FRIDAY_ME_EMAILS=krish@company.com,krish@gmail.com
// or with the command  "i am <name>"  (saved to <data>/profile.json).
// Your Outlook account's address is added automatically after a mail sync.

const { dataPath, readJson, writeJson } = require("./paths");

const file = () => dataPath("profile.json");
const list = (s) => String(s || "").split(/[,;]/).map((x) => x.trim()).filter(Boolean);

// Read once and reuse until the file changes (workspace lookups ask for it per item).
let cache = { path: null, mtime: -1, data: {} };
function load() {
  const f = file();
  let mtime = -2;
  try { mtime = require("fs").statSync(f).mtimeMs; } catch {}
  if (cache.path === f && cache.mtime === mtime) return { ...cache.data };
  const data = readJson(f, {});
  cache = { path: f, mtime, data };
  return { ...data };
}
function save(patch) {
  const cur = load();
  const next = { ...cur, ...patch };
  writeJson(file(), next);
  cache = { path: null, mtime: -1, data: {} };
  return next;
}

function me(env = process.env) {
  const p = load();
  const name = env.FRIDAY_ME_NAME || p.name || "";
  const aliases = [...new Set([...list(env.FRIDAY_ME_ALIASES), ...(p.aliases || [])])];
  const emails = [...new Set([...list(env.FRIDAY_ME_EMAILS), ...(p.emails || [])].map((e) => e.toLowerCase()))];
  return { name, aliases, emails, configured: !!(name || emails.length) };
}

// Words that always mean the user, in English / Hinglish / Hindi.
const SELF_WORDS = new Set(["me", "i", "myself", "you (user)", "the user", "user", "mujhe", "main", "mai", "mera", "meri", "मैं", "मुझे", "मेरा", "self"]);
// keep \p{M} (combining marks) — stripping them mangles Devanagari matras, so Hindi
// self-words like "मैं" / "मुझे" / "मेरा" would collapse to bare consonants and never match.
const norm = (s) => String(s || "").toLowerCase().replace(/[^\p{L}\p{N}\p{M}@._ -]/gu, "").replace(/\s+/g, " ").trim();

function isMe(who, env = process.env) {
  const w = norm(who);
  if (!w) return false;
  if (SELF_WORDS.has(w)) return true;
  const m = me(env);
  if (m.emails.some((e) => w === e || w.includes(e))) return true;
  const names = [m.name, ...m.aliases].map(norm).filter(Boolean);
  if (!names.length) return false;
  if (names.includes(w)) return true;
  // "Krish" matches "Krish Shetty" and vice versa — first names only, never a substring of another word
  const first = (s) => s.split(" ")[0];
  return names.some((n) => first(n) === first(w) && (n.split(" ").length === 1 || w.split(" ").length === 1 || n === w));
}

// A short line for prompts, so the model can label the user's own items.
function describeForPrompt(env = process.env) {
  const m = me(env);
  if (!m.configured) return "The user's name is unknown; label an item's owner \"me\" only when the speaker clearly commits to it themselves (\"I'll do it\", \"main kar dunga\").";
  const names = [m.name, ...m.aliases].filter(Boolean).join(" / ");
  return `The user is ${names || m.emails[0]}${m.emails.length ? ` (${m.emails.join(", ")})` : ""}. When the user owns a task, set owner to "me". When a task is done FOR the user or delivered TO the user, set owedTo to "me".`;
}

module.exports = { me, isMe, load, save, describeForPrompt, SELF_WORDS };
