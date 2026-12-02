// Deterministic PII redactor — scrub a text of personal/sensitive data before you
// share it (with a colleague, an AI, a support ticket, a public log). This is a
// MACHINE-EDGE job: a human skimming for card numbers misses some; a regex pass
// catches every one, exactly, and tells you what it removed. No model, no cost.
//
// Types: email, phone, credit card (Luhn-validated so random 16-digit IDs aren't
// flagged), SSN, IPv4, and URLs (optional). Each match becomes a [LABEL]; the
// report counts what was removed so you can trust the scrub.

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
// eaten by the URL or phone pass.
const PATTERNS = [
  { type: "email", label: "[EMAIL]", re: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g },
  { type: "url", label: "[URL]", re: /\bhttps?:\/\/[^\s<>()"']+/gi, optional: true },
  { type: "ssn", label: "[SSN]", re: /\b\d{3}-\d{2}-\d{4}\b/g },
  { type: "ip", label: "[IP]", re: /\b(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)\b/g },
  // card: 13-19 digits optionally separated by spaces/hyphens, Luhn-validated.
  { type: "card", label: "[CARD]", re: /\b(?:\d[ -]?){13,19}\b/g, validate: (m) => luhnOk(m.replace(/[ -]/g, "")) },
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
