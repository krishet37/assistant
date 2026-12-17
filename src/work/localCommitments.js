// Who owes what to whom — WITHOUT a model. When no AI model is set up (or you'd
// rather not spend on one), a speaker-labelled transcript still yields the
// commitments, by plain rules:
//   • a promise:   "Rahul: I'll book the venue by Friday"        → Rahul owes it
//   • a yes to an ask:
//       "Priya: Madhav, can you send the pricing deck?"
//       "Madhav: Sure, tomorrow."                                → Madhav owes Priya
//   • a promise right after someone's ask is owed TO the asker
// Dates come from the same parser as everything else (src/work/dates).
// It is deliberately conservative: a question back, a "no", "I think", "I'll be
// late" are not commitments. It finds fewer than a model would, never invents.

const dates = require("./dates");
const { parseLines } = require("./meetingStats");

const PROMISE = /(?:^|[,.;!]\s*|\b(?:ok(?:ay)?|sure|yes|yeah|fine|right|so|and|then|haan|ji)\s*,?\s*)(?:i'll|i will|i can|i'm going to|i am going to|let me|i shall|i'd be happy to|i will make sure to)\s+(?!be\b|have a\b|think\b|see\b|check if\b|try\b|guess\b|need\b)(.{3,})$/i;
const ASK = /\b(?:can you|could you|will you|would you|can u|please|pls|kindly|kya aap|aap)\b\s*(?:please\s+)?(.{3,})$/i;
const YES = /^\s*(?:yes|yeah|yep|sure|ok(?:ay)?|will do|done|of course|no problem|absolutely|definitely|haan|ji|ji haan|theek hai|thik hai|on it|i'll|i will|i can)\b/i;
const NO = /^\s*(?:no\b|nope|not (?:sure|now|really)|i can't|i cannot|i won't|can't|nahi|not me)/i;

const DAYS = "monday|tuesday|wednesday|thursday|friday|saturday|sunday|mon|tue|tues|wed|thu|thur|thurs|fri|sat|sun";
const WHEN = new RegExp(`\\b(?:by |before |on |until |till )?(?:today|tonight|tomorrow|kal|parso|eod|end of (?:the )?day|eow|end of (?:the )?week|this week|next week|next month|(?:this |next )?(?:${DAYS})(?:day)?|the \\d{1,2}(?:st|nd|rd|th)|\\d{1,2}(?:st|nd|rd|th)? (?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*)\\b`, "i");

function localIso(d) { return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; }
function dueOf(text, today) {
  const by = dates.findDue(text, { today }); if (by) return by;
  const m = String(text).match(WHEN); if (!m) return null;
  const phrase = m[0].trim();
  const dom = phrase.match(/the (\d{1,2})(?:st|nd|rd|th)/i);
  if (dom) { // "the 18th": this month if still ahead, else next month
    const t = new Date(today + "T12:00:00"); const d = Number(dom[1]);
    let c = new Date(t.getFullYear(), t.getMonth(), d); if (c < new Date(t.getFullYear(), t.getMonth(), t.getDate())) c = new Date(t.getFullYear(), t.getMonth() + 1, d);
    return c.getDate() === d ? localIso(c) : null;
  }
  const r = dates.parseTimeline(phrase.replace(/^(by|before|on|until|till) /i, ""), { today });
  return r && r.kind === "date" ? r.due : null;
}

const tidy = (s) => String(s || "")
  .replace(WHEN, " ").replace(/\s+(?:for|to) (?:you|u)\b/i, " ").replace(/\b(?:please|pls|kindly)\b/gi, " ")
  .replace(/^(?:also|then|just|quickly|definitely|surely)\s+/i, "").replace(/\s*[.?!;:,]+\s*$/, "").replace(/\s+/g, " ").trim();
const goodWhat = (w) => w && w.split(" ").length >= 2 && w.length <= 160 && !/^(it|that|this|so|do it|do that)$/i.test(w);

const STOP = new Set("that this with have will would could should about there their them they your yours what when where which while from into just also then than been were does done make made take give need want know think tell said like okay yeah sure send share".split(" "));
const keys = (t) => new Set((String(t).toLowerCase().match(/[\p{L}\p{N}]{4,}/gu) || []).filter((w) => !STOP.has(w)));
// "send me the notes" asked by Priya → "send Priya the notes"
const meToAsker = (what, asker) => (asker && !/^(speaker|caller)\s/i.test(asker) ? what.replace(/\b(me|us)\b/gi, asker.split(/\s+/)[0]) : what);

function namedIn(text, speakers) {
  const low = String(text).toLowerCase();
  return speakers.find((s) => { const f = s.toLowerCase().split(/\s+/)[0]; return f.length > 2 && !/^(speaker|caller)$/.test(f) && new RegExp(`\\b${f}\\b`).test(low); }) || null;
}

// lines: [{ speaker, text }] or "Name: text" transcript → analysis-shaped object
function extract(input, { today = localIso(new Date()), title = "Meeting" } = {}) {
  const lines = typeof input === "string" ? parseLines(input) : (input || []);
  const speakers = [...new Set(lines.map((l) => l.speaker).filter(Boolean))];
  const items = []; const used = new Set();
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    // an ask, answered yes by the next different speaker (or the person named)
    const ask = /\?|\b(?:please|pls|kindly)\b/i.test(l.text) ? l.text.match(ASK) : null;
    if (ask) {
      const target = namedIn(l.text, speakers.filter((s) => s !== l.speaker));
      const reply = lines.slice(i + 1, i + 3).find((x) => x.speaker !== l.speaker && (!target || x.speaker === target));
      if (reply && YES.test(reply.text) && !NO.test(reply.text)) {
        const what = meToAsker(tidy(ask[1].replace(/\?.*$/, "")), l.speaker);
        if (goodWhat(what)) {
          items.push({ what: what[0].toUpperCase() + what.slice(1), owner: reply.speaker, owedTo: l.speaker, due: dueOf(reply.text, today) || dueOf(l.text, today) || undefined, quote: `${l.speaker}: ${l.text} / ${reply.speaker}: ${reply.text}` });
          used.add(lines.indexOf(reply)); continue;
        }
      }
    }
    if (used.has(i) || /\?\s*$/.test(l.text)) continue;
    // a promise; owed to whoever asked just before, or the person named
    for (const sentence of String(l.text).split(/(?<=[.!;])\s+/)) {
      // a conditional ("if we get budget, I'll ...", "agar ...") is not a firm commitment
      if (/\b(?:if|unless|assuming|provided|agar)\b/i.test(sentence)) continue;
      const p = sentence.match(PROMISE); if (!p) continue;
      const what = tidy(p[1]); if (!goodWhat(what)) continue;
      // owed to: someone named in the promise, else a recent ask (≤4 lines back) by someone
      // else that names this speaker or is about the same thing
      const k = keys(what); const first = String(l.speaker).toLowerCase().split(/\s+/)[0];
      const asked = lines.slice(Math.max(0, i - 4), i).reverse().find((x) => x.speaker !== l.speaker && /\?|\bplease\b/i.test(x.text) &&
        (new RegExp(`\\b${first.replace(/[.*+?^${}()|[\]\\]/g, "")}\\b`, "i").test(x.text) || [...keys(x.text)].some((w) => k.has(w))));
      const owedTo = namedIn(sentence, speakers.filter((s) => s !== l.speaker)) || (asked ? asked.speaker : null);
      items.push({ what: what[0].toUpperCase() + what.slice(1), owner: l.speaker, owedTo: owedTo || undefined, due: dueOf(sentence, today) || undefined, quote: `${l.speaker}: ${sentence}` });
    }
  }
  // one item per owner+what
  const seen = new Set(); const actionItems = [];
  for (const it of items) { const k = `${it.owner}|${it.what.toLowerCase()}`; if (seen.has(k)) continue; seen.add(k); for (const f of Object.keys(it)) if (it[f] === undefined) delete it[f]; actionItems.push(it); }
  return { title, summary: actionItems.length ? `${actionItems.length} commitment${actionItems.length === 1 ? "" : "s"} found in the transcript (no AI model used).` : "", attendees: speakers, actionItems, notifications: [], followUps: [], decisions: [], source: "local-rules" };
}

module.exports = { extract, dueOf };
