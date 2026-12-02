// Password & passphrase generator — strong, local, free. Cryptographically random
// (crypto.randomInt, unbiased), with full control over length and character
// classes, ambiguous-character exclusion, a diceware-style memorable passphrase,
// and an honest entropy-based strength meter. No network, nothing stored.

const crypto = require("crypto");

const SETS = {
  lower: "abcdefghijkmnpqrstuvwxyz",       // ambiguous l,o removed from the "safe" variant below
  upper: "ABCDEFGHJKLMNPQRSTUVWXYZ",
  digits: "23456789",
  symbols: "!@#$%^&*-_=+?",
};
const FULL = {
  lower: "abcdefghijklmnopqrstuvwxyz",
  upper: "ABCDEFGHIJKLMNOPQRSTUVWXYZ",
  digits: "0123456789",
  symbols: "!@#$%^&*()-_=+[]{};:,.?/",
};

function pick(str) { return str[crypto.randomInt(str.length)]; }
function shuffle(arr) { for (let i = arr.length - 1; i > 0; i--) { const j = crypto.randomInt(i + 1); [arr[i], arr[j]] = [arr[j], arr[i]]; } return arr; }

// generate({ length, upper, lower, digits, symbols, avoidAmbiguous, count }) ->
//   { password | passwords, entropyBits, strength }
function generate({ length = 20, upper = true, lower = true, digits = true, symbols = true, avoidAmbiguous = true, count = 1 } = {}) {
  length = Math.max(4, Math.min(length | 0 || 20, 256));
  const src = avoidAmbiguous ? SETS : FULL;
  const classes = [];
  if (lower) classes.push(src.lower);
  if (upper) classes.push(src.upper);
  if (digits) classes.push(src.digits);
  if (symbols) classes.push(src.symbols);
  if (!classes.length) return { error: "pick at least one character class" };
  const pool = classes.join("");
  const make = () => {
    const chars = classes.map((c) => pick(c)); // guarantee one from each class
    while (chars.length < length) chars.push(pick(pool));
    return shuffle(chars).join("");
  };
  const n = Math.max(1, Math.min(count | 0 || 1, 50));
  const out = Array.from({ length: n }, make);
  const entropyBits = Math.round(length * Math.log2(pool.length));
  const res = { entropyBits, strength: rate(entropyBits), poolSize: pool.length, length };
  if (n === 1) res.password = out[0]; else res.passwords = out;
  return res;
}

// A compact, pronounceable-syllable wordlist keeps the file small while giving a
// memorable passphrase; each word is ~consonant+vowel+consonant.
const C = "bcdfghjklmnprstvwz", V = "aeiou";
function syllable() { return pick(C) + pick(V) + pick(C); }
function word() { return syllable() + syllable(); } // 6 letters, ~pronounceable

// passphrase({ words, separator, capitalize, number }) -> { passphrase, entropyBits, strength }
function passphrase({ words = 4, separator = "-", capitalize = true, number = true } = {}) {
  words = Math.max(2, Math.min(words | 0 || 4, 12));
  const parts = Array.from({ length: words }, () => { let w = word(); if (capitalize) w = w[0].toUpperCase() + w.slice(1); return w; });
  if (number) parts.splice(crypto.randomInt(parts.length + 1), 0, String(crypto.randomInt(10, 100)));
  const phrase = parts.join(separator);
  // Each 6-letter CVCVC-ish word ≈ 3*log2(18*5*18) bits of structure; estimate conservatively.
  const perWord = Math.log2((C.length * V.length * C.length) ** 2);
  const entropyBits = Math.round(words * perWord + (number ? 6.6 : 0));
  return { passphrase: phrase, entropyBits, strength: rate(entropyBits), words };
}

// Honest strength rating from entropy bits (log2 of the guess space).
function rate(bits) {
  if (bits < 40) return "weak";
  if (bits < 60) return "fair";
  if (bits < 80) return "strong";
  return "very strong";
}

// strength(password) -> { entropyBits, strength, poolSize } — estimates the pool
// from which classes actually appear.
function strength(password) {
  const p = String(password || "");
  if (!p) return { entropyBits: 0, strength: "weak", poolSize: 0 };
  let pool = 0;
  if (/[a-z]/.test(p)) pool += 26;
  if (/[A-Z]/.test(p)) pool += 26;
  if (/[0-9]/.test(p)) pool += 10;
  if (/[^a-zA-Z0-9]/.test(p)) pool += 24;
  const bits = Math.round(p.length * Math.log2(pool || 1));
  return { entropyBits: bits, strength: rate(bits), poolSize: pool, length: p.length };
}

module.exports = { generate, passphrase, strength, rate, SETS, FULL };
