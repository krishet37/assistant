// Question tracking — the "someone asked me something in the meeting and I never
// answered" failure, caught deterministically. Over a "Speaker: text" transcript it
// pulls out the questions, who asked, who (if anyone) it was aimed at, and whether a
// later turn actually answered it. Open questions aimed at YOU are the high-value
// output: they become follow-ups you'd otherwise lose. No model, no cost.

const profile = require("../friday/profile");

// Transcript -> turns. A line is "Speaker: text" or bare text (speaker null).
function parseTurns(transcript) {
  return String(transcript || "")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => {
      const m = l.match(/^([\p{L}][\p{L} .'-]{0,40}?):\s+(.+)$/u);
      return m ? { speaker: m[1].trim(), text: m[2].trim() } : { speaker: null, text: l };
    });
}

function splitSentences(text) {
  return (String(text).match(/[^.?!]+[.?!]+|\S[^.?!]*$/g) || []).map((s) => s.trim()).filter(Boolean);
}

const INTERROGATIVE = /^(can|could|would|will|shall|should|do|does|did|are|is|was|were|have|has|who|what|when|where|why|how|which|any update|anyone|could you|can you)\b/i;
function isQuestion(sentence) {
  const s = String(sentence).trim();
  return /\?\s*$/.test(s) || INTERROGATIVE.test(s);
}

const firstName = (s) => String(s || "").trim().split(/\s+/)[0].toLowerCase();

// Who is a question aimed at? A leading vocative ("Priya, can you…") or an @name,
// matched against the attendee list; "me"/"you" resolve to the user.
function directedAt(sentence, attendees) {
  const s = String(sentence).trim();
  const at = s.match(/@([\p{L}]+)/u);
  const lead = s.match(/^([\p{L}]+)\s*,/u);
  const trail = s.match(/,\s*([\p{L}]+)\s*\??$/u); // "…, Madhav?"
  const cand = (at && at[1]) || (lead && lead[1]) || (trail && trail[1]) || null;
  if (!cand) return null;
  if (profile.isMe(cand)) return "me";
  const hit = (attendees || []).find((a) => firstName(a) === cand.toLowerCase());
  return hit || null;
}

// extract(transcript, { attendees, window }) -> [{ asker, text, directedAt, answered, answeredBy }]
function extract(transcript, { attendees = [], window = 3 } = {}) {
  const turns = parseTurns(transcript);
  const out = [];
  turns.forEach((turn, i) => {
    for (const sent of splitSentences(turn.text)) {
      if (!isQuestion(sent)) continue;
      const tgt = directedAt(sent, attendees);
      // A DIRECTED question is only answered by the person it was aimed at; an
      // open question (no target) is answered by any other speaker. Either way the
      // responder must give real (non-question-only) content within the window, and
      // can't be the asker (a counter-question or self-continuation never answers).
      let answered = false, answeredBy = null;
      for (let j = i + 1; j <= Math.min(turns.length - 1, i + window); j++) {
        const t = turns[j];
        if (turn.speaker && t.speaker === turn.speaker) continue;
        const isTarget = tgt === "me" ? (t.speaker && profile.isMe(t.speaker)) : tgt ? (t.speaker && firstName(t.speaker) === firstName(tgt)) : t.speaker !== turn.speaker;
        if (!isTarget) continue;
        if (splitSentences(t.text).some((x) => !isQuestion(x))) { answered = true; answeredBy = t.speaker; break; }
      }
      out.push({ asker: turn.speaker, text: sent, directedAt: tgt, answered, answeredBy });
    }
  });
  return out;
}

const open = (qs) => qs.filter((q) => !q.answered);
// Open questions aimed at the user — the ones that must not slip.
const forMe = (qs) => qs.filter((q) => !q.answered && q.directedAt === "me");
const forPerson = (qs, name) => qs.filter((q) => !q.answered && q.directedAt && q.directedAt !== "me" && firstName(q.directedAt) === firstName(name));

// Turn the open-for-me questions into follow-up seeds (records.addFollowUp shape).
function toFollowUps(qs) {
  return forMe(qs).map((q) => ({ direction: "mine", who: q.asker || null, what: `Answer: ${q.text}`, channel: "meeting" }));
}

function render(qs) {
  const o = open(qs);
  if (!qs.length) return "No questions were raised.";
  if (!o.length) return "Every question raised was answered.";
  const L = [`${o.length} open question${o.length === 1 ? "" : "s"}:`];
  for (const q of o) L.push(`  ? ${q.text}${q.asker ? ` — ${q.asker}` : ""}${q.directedAt ? ` → ${q.directedAt === "me" ? "you" : q.directedAt}` : ""}`);
  return L.join("\n");
}

module.exports = { parseTurns, splitSentences, isQuestion, directedAt, extract, open, forMe, forPerson, toFollowUps, render };
