// Deterministic PII redactor — scrub a text of personal/sensitive data before you
// share it (with a colleague, an AI, a support ticket, a public log). This is a
// MACHINE-EDGE job: a human skimming for card numbers misses some; a regex pass
// catches every one, exactly, and tells you what it removed. No model, no cost.
//
// Types: email, phone, credit card (Luhn-validated so random 16-digit IDs aren't
// flagged), SSN, IPv4, IPv6, Indian PAN and Aadhaar, and URLs (optional). Each
// match becomes a [LABEL]; the report counts what was removed so you can trust the
// scrub. India-first: PAN and Aadhaar are on by default because this is where a
// local user's real identifiers live, and a shallow scrub that only knew US formats
// would quietly leak them.

// Luhn check so a plain 16-digit order id isn't mistaken for a card number.
function luhnOk(digits) {
  let sum = 0, alt = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let d = digits.charCodeAt(i) - 48;
    if (alt) { d *= 2; if (d > 9) d -= 9; }
    sum += d; alt = !alt;
  }
  return digits.length >= 13 && digits.length <= 19 && sum % 10 === 0;
}

// Order matters: do the most specific patterns first so an email isn't partly
// eaten by the URL or phone pass, and a card isn't fragmented by Aadhaar.
const PATTERNS = [
  { type: "email", label: "[EMAIL]", re: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g },
  { type: "url", label: "[URL]", re: /\bhttps?:\/\/[^\s<>()"']+/gi, optional: true },
  { type: "ssn", label: "[SSN]", re: /\b\d{3}-\d{2}-\d{4}\b/g },
  // Indian PAN: five letters, four digits, a letter (e.g. ABCDE1234F). Uppercase
  // only, so ordinary words aren't flagged.
  { type: "pan", label: "[PAN]", re: /\b[A-Z]{5}[0-9]{4}[A-Z]\b/g },
  { type: "ip", label: "[IP]", re: /\b(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)\b/g },
  // IPv6: full and :: -compressed forms. The two-sided branch is listed before the
  // bare-:: one so an unanchored scan takes the LONGEST match (not just the head),
  // and every branch needs 8 groups, a :: or several :-segments, so a bare clock
  // time like 12:34 or 12:34:56 is never matched. Lookarounds (not \b) so a leading
  // :: still anchors.
  { type: "ipv6", label: "[IP]", re: /(?<![:\w.])(?:(?:[A-Fa-f0-9]{1,4}:){7}[A-Fa-f0-9]{1,4}|(?:[A-Fa-f0-9]{1,4}:){1,6}(?::[A-Fa-f0-9]{1,4}){1,6}|(?:[A-Fa-f0-9]{1,4}:){1,7}:|:(?::[A-Fa-f0-9]{1,4}){1,7})(?![:\w.])/g },
  // card: 13-19 digits optionally separated by spaces/hyphens/dots, Luhn-validated.
  // Pattern always ends on a digit, so a trailing separator/space is never eaten.
  { type: "card", label: "[CARD]", re: /\b\d(?:[ .-]?\d){12,18}\b/g, validate: (m) => luhnOk(m.replace(/[ .-]/g, "")) },
  // Indian Aadhaar: twelve digits printed as 4-4-4 groups. After the card pass, so a
  // 16-digit card is never split into an Aadhaar fragment. A bare (unspaced) 12-digit
  // number stays with the phone pass below — spacing is what marks it as an Aadhaar.
  { type: "aadhaar", label: "[AADHAAR]", re: /\b\d{4}[ -]\d{4}[ -]\d{4}\b/g },
  // phone: a plausible international/local number with 8-15 digits.
  { type: "phone", label: "[PHONE]", re: /(?:\+?\d[\d ().-]{7,}\d)/g, validate: (m) => { const d = (m.match(/\d/g) || []).length; return d >= 8 && d <= 15; } },
];

// redact(text, { types }) -> { redacted, report:[{type,count}], total }.
// `types` optionally restricts which to scrub (default: all non-optional + nothing
// optional unless named). Pass types:["email","url",...] to choose exactly.
function redact(text, opts = {}) {
  let s = String(text == null ? "" : text);
  const chosen = opts.types
    ? PATTERNS.filter((p) => opts.types.includes(p.type))
    : PATTERNS.filter((p) => !p.optional);
  const report = [];
  let total = 0;
  for (const p of chosen) {
    let count = 0;
    s = s.replace(p.re, (m) => { if (p.validate && !p.validate(m)) return m; count++; return p.label; });
    if (count) { report.push({ type: p.type, count }); total += count; }
  }
  return { redacted: s, report, total };
}

module.exports = { redact, luhnOk, PATTERNS };
