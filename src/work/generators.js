// Generators — the "make me some data" toolkit: UUIDs, random tokens, number
// sequences, lorem-ipsum placeholder text, and realistic TEST DATA (rows of fake
// names/emails/dates) for seeding fixtures and demos. Crypto-random where it
// matters. Free, local, nothing stored.

const crypto = require("crypto");
const ri = (n) => crypto.randomInt(n);
const pick = (arr) => arr[ri(arr.length)];

function uuid(count = 1) { const n = Math.max(1, Math.min(count | 0 || 1, 1000)); const out = Array.from({ length: n }, () => crypto.randomUUID()); return n === 1 ? out[0] : out; }

// token({ bytes, encoding }) -> a random secret (hex | base64url | base64).
function token({ bytes = 24, encoding = "base64url" } = {}) {
  bytes = Math.max(4, Math.min(bytes | 0 || 24, 512));
  const buf = crypto.randomBytes(bytes);
  const enc = encoding === "hex" ? buf.toString("hex") : encoding === "base64" ? buf.toString("base64") : buf.toString("base64url");
  return { token: enc, bytes, encoding };
}

// sequence({ start, end, step, pad }) -> [numbers] or [strings] with zero-pad.
function sequence({ start = 1, end = 10, step = 1, pad } = {}) {
  if (!step) return { error: "step can't be 0" };
  const out = []; const cap = 100000;
  if (step > 0) for (let v = start; v <= end && out.length < cap; v += step) out.push(v);
  else for (let v = start; v >= end && out.length < cap; v += step) out.push(v);
  return { values: pad ? out.map((v) => String(v).padStart(pad, "0")) : out, count: out.length };
}

const LOREM = "lorem ipsum dolor sit amet consectetur adipiscing elit sed do eiusmod tempor incididunt ut labore et dolore magna aliqua enim ad minim veniam quis nostrud exercitation ullamco laboris nisi aliquip ex ea commodo consequat duis aute irure in reprehenderit voluptate velit esse cillum".split(" ");
function sentence(n) { const w = Array.from({ length: n }, () => pick(LOREM)); w[0] = w[0][0].toUpperCase() + w[0].slice(1); return w.join(" ") + "."; }
// lorem({ words | sentences | paragraphs }) -> placeholder text.
function lorem({ words, sentences, paragraphs } = {}) {
  if (words) return Array.from({ length: words }, () => pick(LOREM)).join(" ");
  if (paragraphs) return Array.from({ length: paragraphs }, () => Array.from({ length: 3 + ri(3) }, () => sentence(6 + ri(8))).join(" ")).join("\n\n");
  const s = sentences || 3; return Array.from({ length: s }, () => sentence(6 + ri(8))).join(" ");
}

const FIRST = "Aarav Dana Morgan Quinn Sam Mia Omar Lena Noah Zara Kabir Diya Leo Nina Drew Sara Ethan Maya Ian Tara".split(" ");
const LAST = "Rivers Patel Khan Lin Lee Silva Cohen Osei Nguyen Ali Mehta Das Roy Jain Bose Hayes Gupta Brooks Reddy Iyer".split(" ");
const DOMAINS = "example.com mail.com test.org demo.co inbox.net".split(" ");

// testData({ fields, count }) -> rows of fake data. fields: a map name->type where
// type is name|firstname|lastname|email|int|float|bool|date|city|uuid|phone.
function testData({ fields = { name: "name", email: "email" }, count = 5 } = {}) {
  const n = Math.max(1, Math.min(count | 0 || 5, 5000));
  const gen = {
    name: () => `${pick(FIRST)} ${pick(LAST)}`,
    firstname: () => pick(FIRST), lastname: () => pick(LAST),
    email: () => `${pick(FIRST).toLowerCase()}.${pick(LAST).toLowerCase()}@${pick(DOMAINS)}`,
    int: () => ri(1000), float: () => Math.round(ri(100000) / 100 * 100) / 100,
    bool: () => ri(2) === 1, uuid: () => crypto.randomUUID(),
    phone: () => `+1-${200 + ri(800)}-${100 + ri(900)}-${1000 + ri(9000)}`,
    city: () => pick(["Austin", "Pune", "Berlin", "Lagos", "Tokyo", "Lima", "Oslo", "Cairo"]),
    date: () => new Date(Date.now() - ri(365 * 3) * 86400000).toISOString().slice(0, 10),
  };
  const rows = Array.from({ length: n }, () => { const row = {}; for (const [k, type] of Object.entries(fields)) row[k] = (gen[String(type).toLowerCase()] || (() => ""))(); return row; });
  return { rows, count: n };
}

module.exports = { uuid, token, sequence, lorem, testData };
