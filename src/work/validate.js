// Deterministic validators — catch a mistyped identifier BEFORE it costs you:
// a credit card (Luhn), an IBAN (ISO 7064 mod-97), an ISBN-10/13, an email or a
// URL's shape. Each returns { valid, reason } (and brand/kind where it helps), so
// a user knows exactly WHY something is wrong, not just that it is. No model, no
// network — pure checksum math a human can't do reliably by eye.

function luhn(digits) {
  let sum = 0, alt = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let d = digits.charCodeAt(i) - 48;
    if (alt) { d *= 2; if (d > 9) d -= 9; }
    sum += d; alt = !alt;
  }
  return sum % 10 === 0;
}

const CARD_BRANDS = [
  [/^4\d{12}(\d{3})?(\d{3})?$/, "Visa"],
  [/^(5[1-5]\d{14}|2(2[2-9]|[3-6]\d|7[01])\d{12}|2720\d{12})$/, "Mastercard"],
  [/^3[47]\d{13}$/, "Amex"],
  [/^6(011|5\d{2}|4[4-9]\d)\d{12,15}$/, "Discover"],
  [/^(60|65|81|508)\d{14,16}$/, "RuPay"],
];

function card(input) {
  const s = String(input || "").replace(/[ -]/g, "");
  if (!/^\d{12,19}$/.test(s)) return { valid: false, reason: "a card number is 12-19 digits" };
  if (!luhn(s)) return { valid: false, reason: "fails the Luhn checksum — likely a typo in a digit" };
  const brand = (CARD_BRANDS.find(([re]) => re.test(s)) || [null, "Unknown"])[1];
  return { valid: true, brand, reason: `valid ${brand} card number` };
}

// IBAN: move the first 4 chars to the end, letters -> numbers (A=10..Z=35),
// then the whole thing mod 97 must equal 1.
function iban(input) {
  const s = String(input || "").replace(/\s/g, "").toUpperCase();
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(s)) return { valid: false, reason: "not an IBAN shape (2 letters, 2 digits, then up to 30 alphanumerics)" };
  const rearranged = s.slice(4) + s.slice(0, 4);
  const expanded = rearranged.replace(/[A-Z]/g, (c) => String(c.charCodeAt(0) - 55));
  // mod 97 over a long number, digit by digit.
  let rem = 0;
  for (const ch of expanded) rem = (rem * 10 + (ch.charCodeAt(0) - 48)) % 97;
  return rem === 1 ? { valid: true, reason: `valid IBAN (${s.slice(0, 2)})`, country: s.slice(0, 2) } : { valid: false, reason: "fails the IBAN mod-97 check — a character is wrong" };
}

function isbn(input) {
  const s = String(input || "").replace(/[ -]/g, "").toUpperCase();
  if (/^\d{9}[\dX]$/.test(s)) {
    let sum = 0;
    for (let i = 0; i < 10; i++) sum += (s[i] === "X" ? 10 : s.charCodeAt(i) - 48) * (10 - i);
    return sum % 11 === 0 ? { valid: true, kind: "ISBN-10", reason: "valid ISBN-10" } : { valid: false, reason: "fails the ISBN-10 checksum" };
  }
  if (/^\d{13}$/.test(s)) {
    let sum = 0;
    for (let i = 0; i < 13; i++) sum += (s.charCodeAt(i) - 48) * (i % 2 ? 3 : 1);
    return sum % 10 === 0 ? { valid: true, kind: "ISBN-13", reason: "valid ISBN-13" } : { valid: false, reason: "fails the ISBN-13 checksum" };
  }
  return { valid: false, reason: "not an ISBN-10 or ISBN-13 shape" };
}

function email(input) {
  const s = String(input || "").trim();
  return /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/.test(s) && !/\.\./.test(s)
    ? { valid: true, reason: "well-formed email address" }
    : { valid: false, reason: "not a well-formed email address" };
}

function url(input) {
  const s = String(input || "").trim();
  try { const u = new URL(s); return { valid: /^https?:$/.test(u.protocol), reason: /^https?:$/.test(u.protocol) ? "valid URL" : "only http/https URLs", host: u.host }; }
  catch { return { valid: false, reason: "not a parseable URL" }; }
}

const KINDS = { card, iban, isbn, email, url };

// check(value, type) -> the typed validator; or auto-detect when type omitted.
function check(value, type) {
  if (type && Object.prototype.hasOwnProperty.call(KINDS, type)) return { type, ...KINDS[type](value) };
  const s = String(value || "").trim();
  if (/@/.test(s) && !/\s/.test(s)) return { type: "email", ...email(s) };
  if (/^https?:\/\//i.test(s)) return { type: "url", ...url(s) };
  if (/^[A-Z]{2}\d{2}/i.test(s.replace(/\s/g, ""))) return { type: "iban", ...iban(s) };
  // a 13-digit ISBN also looks like a card number; the 978/979 bookland prefix is
  // unique to ISBN-13 (no card brand starts there), so resolve that before card.
  if (/^(?:978|979)\d{10}$/.test(s.replace(/[ -]/g, ""))) return { type: "isbn", ...isbn(s) };
  if (/^\d[\d -]{10,}$/.test(s)) return { type: "card", ...card(s) };
  if (/^\d{9}[\dX]$|^\d{13}$/.test(s.replace(/[ -]/g, ""))) return { type: "isbn", ...isbn(s) };
  return { type: "unknown", valid: false, reason: "couldn't tell what kind of identifier this is — pass a type (card|iban|isbn|email|url)" };
}

module.exports = { check, card, iban, isbn, email, url, luhn, KINDS };
