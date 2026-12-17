// Entity extraction — pull every email, phone, URL, @handle, #hashtag, money
// amount, date, IPv4, credit-card and long number out of a blob of text, deduped
// and counted. The exhaustive "find all the X in this" a human would miss. Free,
// deterministic, no model. Pairs with redact (which masks these) — this lists them.

const PATTERNS = {
  email: /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi,
  url: /\bhttps?:\/\/[^\s<>"')]+/gi,
  handle: /(?:^|[^\w@])@([a-z0-9_]{2,30})\b/gi,
  hashtag: /(?:^|[^\w#])#([a-z0-9_]{2,50})\b/gi,
  phone: /(?:\+?\d{1,3}[\s-]?)?(?:\(\d{2,4}\)[\s-]?)?\d{3,5}[\s-]?\d{3,5}(?:[\s-]?\d{2,4})?/g,
  // money: currency symbol OR "Rs"/"Rs." prefix (the everyday Indian marker) OR a
  // trailing currency word. "Rs" is \b-guarded so "Mrs"/"cars" don't trip it.
  money: /(?:[$₹€£¥]\s?\d[\d,]*(?:\.\d+)?(?:\s?(?:k|m|bn|cr|lakh|crore))?|\brs\.?\s?\d[\d,]*(?:\.\d+)?(?:\s?(?:k|m|bn|cr|lakh|crore))?|\b\d[\d,]*(?:\.\d+)?\s?(?:usd|inr|eur|gbp|rupees|dollars)\b)/gi,
  date: /\b(?:\d{1,2}[\/.-]\d{1,2}[\/.-]\d{2,4}|\d{4}-\d{2}-\d{2}|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+\d{1,2}(?:,?\s+\d{4})?)\b/gi,
  ipv4: /\b(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)\b/g,
  // card: 13-19 digits separated by space/hyphen/DOT (dotted cards were missed), and
  // the pattern ends on a digit so a trailing separator isn't swallowed.
  card: /\b\d(?:[ .-]?\d){12,18}\b/g,
};

const luhnOk = (s) => {
  const d = String(s).replace(/\D/g, "");
  if (d.length < 13 || d.length > 19) return false;
  let sum = 0, alt = false;
  for (let i = d.length - 1; i >= 0; i--) { let n = +d[i]; if (alt) { n *= 2; if (n > 9) n -= 9; } sum += n; alt = !alt; }
  return sum % 10 === 0;
};

// extract(text, { types }) -> { email:[...], phone:[...], ... , counts, total }
// Each list is de-duplicated, order-preserving. Phones require >=7 digits; cards
// are Luhn-checked so stray long numbers aren't reported as cards.
function extract(text, { types } = {}) {
  const t = String(text == null ? "" : text);
  const want = types ? new Set(types) : null;
  const out = {}; const counts = {}; let total = 0;
  for (const [kind, re] of Object.entries(PATTERNS)) {
    if (want && !want.has(kind)) continue;
    const seen = new Set(); const list = [];
    let m;
    const rx = new RegExp(re.source, re.flags);
    while ((m = rx.exec(t)) !== null) {
      let val = (m[1] !== undefined ? m[1] : m[0]).trim();
      if (kind === "url") val = val.replace(/[.,;:!?)\]]+$/, ""); // drop trailing punctuation
      if (kind === "phone") { if (String(val).replace(/\D/g, "").length < 7) continue; }
      if (kind === "card") { if (!luhnOk(val)) continue; val = val.replace(/[ .-]/g, ""); }
      if (kind === "handle" || kind === "hashtag") val = (kind === "handle" ? "@" : "#") + val;
      const key = val.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key); list.push(val);
      if (rx.lastIndex === m.index) rx.lastIndex++; // avoid zero-width loops
    }
    if (list.length) { out[kind] = list; counts[kind] = list.length; total += list.length; }
  }
  return { ...out, counts, total };
}

module.exports = { extract, PATTERNS, luhnOk };
