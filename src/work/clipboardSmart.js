// Smart clipboard — ambient intelligence over whatever you copy. Friday looks at
// the copied text, recognises WHAT it is (a URL, a tracking number, foreign-
// language text, an error/stack trace, a math expression, an email/phone, an
// address, or just a long passage) and offers — or does — the useful thing:
// translate it, summarise it, compute it, explain the error, or point you to the
// lookup. The recognition is DETERMINISTIC (regex/heuristics, no model, no cost),
// so classification is instant and testable; only the chosen ACTION may call a
// capability. This is what makes Friday feel alive and ahead of you.

// Classify a copied string. Returns { type, action, canDo, hint, value }.
//   type   what it is
//   action the capability/verb that helps ("translate","summarize","compute",
//          "explain","lookup","map","draft","inspect")
//   canDo  true if Friday can act right now; false if it can only point you to it
//   hint   a one-line human suggestion
function classify(raw) {
  const text = String(raw == null ? "" : raw).trim();
  if (!text) return { type: "empty", action: null, canDo: false, hint: "" };
  const oneLine = !/\n/.test(text);
  const words = text.split(/\s+/).length;

  // URL
  if (/^https?:\/\/\S+$/i.test(text)) return { type: "url", action: "summarize", canDo: true, hint: "Summarise this page", value: text };
  // Email address
  if (oneLine && /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/.test(text)) return { type: "email", action: "draft", canDo: true, hint: `Draft an email to ${text}`, value: text };
  // Phone number
  if (oneLine && /^[+(]?[\d][\d\s().-]{7,}$/.test(text) && (text.match(/\d/g) || []).length >= 8 && (text.match(/\d/g) || []).length <= 15) return { type: "phone", action: "contact", canDo: false, hint: "Save as a contact or dial", value: text };
  // Tracking number (long uppercase alphanumeric token, or common carrier shapes)
  if (oneLine && (/^[A-Z]{2}\d{9}[A-Z]{2}$/.test(text) || /^1Z[0-9A-Z]{16}$/.test(text) || /^[A-Z0-9]{12,30}$/.test(text)) && /\d/.test(text) && /[A-Z]/.test(text)) return { type: "tracking", action: "lookup", canDo: false, hint: "Track this shipment (I can open the carrier's page)", value: text };
  // Math expression
  if (oneLine && /[\d)]\s*[-+*/^]\s*[\d(]/.test(text) && /^[\d\s()+\-*/^.%,]+$/.test(text.replace(/\s/g, ""))) return { type: "math", action: "compute", canDo: true, hint: "Compute this", value: text };
  // Error / stack trace (\w*Error catches TypeError/ReferenceError/…; a stack
  // frame line "  at …" also counts)
  if (/\b\w*Error\b|\bException\b|Traceback|undefined is not|cannot read propert|NullPointer|segmentation fault|^\s*at\s+\S/im.test(text)) return { type: "error", action: "explain", canDo: true, hint: "Explain this error and how to fix it", value: text };
  // JSON
  if (/^[\[{][\s\S]*[\]}]$/.test(text)) { try { JSON.parse(text); return { type: "json", action: "inspect", canDo: true, hint: "Format / inspect this JSON", value: text }; } catch {} }
  // Foreign-language text (a meaningful share of non-ASCII letters)
  const letters = (text.match(/\p{L}/gu) || []).length;
  const nonAscii = (text.match(/[^\x00-\x7F]/g) || []).length;
  if (letters >= 3 && nonAscii / Math.max(1, letters) > 0.3) return { type: "foreign", action: "translate", canDo: true, hint: "Translate this to English", value: text };
  // Address-ish (has a number and a street/place word)
  if (oneLine && /\d/.test(text) && /\b(street|st|road|rd|avenue|ave|lane|ln|block|sector|nagar|colony|apartment|apt|floor|near|opposite)\b/i.test(text)) return { type: "address", action: "map", canDo: false, hint: "Get directions / open the map", value: text };
  // A long passage -> summarise; a short phrase -> nothing special
  if (words >= 40 || text.length >= 280) return { type: "passage", action: "summarize", canDo: true, hint: "Summarise this", value: text };
  return { type: "text", action: null, canDo: false, hint: "", value: text };
}

// Act on a classified clipboard. caps are injected capabilities:
//   { translate(text), summarize(text), compute(expr), explain(text) }
// Returns { type, action, done, result, hint }. For types Friday can't do itself
// (tracking/map/phone/draft) it returns a suggestion (done:false) — it never acts
// without the user beyond the safe, read-only transforms.
async function act(raw, caps = {}) {
  const c = classify(raw);
  if (!c.action || !c.canDo) return { ...c, done: false };
  try {
    if (c.action === "translate" && caps.translate) return { ...c, done: true, result: await caps.translate(c.value) };
    if ((c.action === "summarize") && caps.summarize) return { ...c, done: true, result: await caps.summarize(c.value) };
    if (c.action === "compute" && caps.compute) return { ...c, done: true, result: await caps.compute(c.value) };
    if (c.action === "explain" && caps.explain) return { ...c, done: true, result: await caps.explain(c.value) };
    if (c.action === "inspect") { try { return { ...c, done: true, result: JSON.stringify(JSON.parse(c.value), null, 2) }; } catch { return { ...c, done: false }; } }
  } catch (e) {
    return { ...c, done: false, error: e.message };
  }
  return { ...c, done: false };
}

module.exports = { classify, act };
