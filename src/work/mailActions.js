// MAIL → LEDGER — pull commitments and requests out of email bodies so they join
// the same two-way ledger as meeting items. Heuristic and deterministic (no
// model): a "commitment" is the sender promising something ("I'll send the deck
// by Friday"); a "request" asks the recipient ("can you share the numbers?").
// These are PROPOSALS — the app adds them and you can edit or drop any.

const { stripQuoted } = require("./mailInsights");
const dates = require("./dates");

// the sender promises to do something
const COMMIT = /\b(i['’]?ll|i will|i'?m going to|i shall|i can\b|let me\b|will (send|share|revert|get|do|prepare|circulate|follow up)|i'?ll (send|share|revert|get back|do))\b/i;
// the recipient is asked to do something
const REQUEST = /\b(can you|could you|would you|can we get|please (send|share|provide|confirm|review|let|do)|kindly|pls\b|need you to|request(?:ing)? you to|send me|share with me|let me know|get back to me)\b/i;

function sentences(text) {
  return String(text || "").replace(/\r/g, "").split(/(?<=[.!?।])\s+|\n+/).map((s) => s.replace(/\s+/g, " ").trim()).filter((s) => s.length > 8 && s.length <= 240);
}

// text of ONE email; fromMe / toMe say which side the user is on; other = the
// correspondent's name. Returns [{ direction, what, who, due, timeline, timelineKind }].
function extract(text, { fromMe = false, toMe = false, other = "them", today } = {}) {
  const out = [];
  const seen = new Set();
  for (const s of sentences(text)) {
    const commit = COMMIT.test(s), request = REQUEST.test(s);
    if (!commit && !request) continue;
    const key = s.toLowerCase();
    if (seen.has(key)) continue; seen.add(key);
    // commit → the SENDER owns it; request → the RECIPIENT owns it
    const direction = commit ? (fromMe ? "mine" : "theirs") : (toMe ? "mine" : "theirs");
    const t = dates.parseTimeline(s, today ? { today } : {});
    out.push({ direction, what: s, who: other, due: t.due || null, timeline: t.due ? null : (t.label || null), timelineKind: t.kind || null });
    if (out.length >= 5) break;
  }
  return out;
}

// Scan a whole Outlook cache (outlook.load()) into proposed ledger items.
function scan(cache, { isMe = () => false, today } = {}) {
  if (!cache) return [];
  const items = [];
  const nameOf = (m) => m.fromName || m.from || "them";
  for (const m of cache.inbox || []) {
    for (const it of extract(stripQuoted(m.body || ""), { toMe: true, other: nameOf(m), today })) items.push({ ...it, subject: m.subject, at: m.at });
  }
  for (const m of cache.sent || []) {
    const to = (m.to || []).find((r) => r && !isMe(r.email) && !isMe(r.name)) || (m.to || [])[0];
    const other = (to && (to.name || to.email)) || "them";
    for (const it of extract(stripQuoted(m.body || ""), { fromMe: true, other, today })) items.push({ ...it, subject: m.subject, at: m.at });
  }
  return items;
}

module.exports = { extract, scan, sentences };
