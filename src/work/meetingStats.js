// After a meeting, from the labelled transcript alone (no model):
//   parseLines(text)              "Dana: …" lines → [{ speaker, text }]
//   stats(lines, { meName })      who spoke how much: words, share, turns, questions
//   unanswered(lines, { meName }) questions put to YOU that you never answered
//                                 (no reply from you in the next two turns)
//   render(result)                a short "Who spoke / Asked of you" block
// Speaker labels come from voice separation (Speaker A/B…) or names.

const SELF = (meName) => (s) => !!s && (String(s).toLowerCase() === String(meName || "").toLowerCase() || /^(me|you)$/i.test(String(s)));

function parseLines(text) {
  const out = [];
  for (const raw of String(text || "").split(/\r?\n/)) {
    const m = raw.match(/^\s*([^:]{1,40}?):\s+(.+)$/);
    if (m && !/^\d{1,2}$/.test(m[1]) && !/https?$/i.test(m[1])) out.push({ speaker: m[1].trim(), text: m[2].trim() });
    else if (raw.trim() && out.length) out[out.length - 1].text += " " + raw.trim();
  }
  return out;
}

const words = (t) => (String(t).match(/[\p{L}\p{N}']+/gu) || []).length;
const ASKS = /\?\s*$|\?\s|\b(can you|could you|will you|would you|what do you|do you|are you|did you|have you|when can|when will you|kya aap|aap kab|tum kab|bata(o|iye|ye))\b/i;

function stats(lines = [], { meName = "Me" } = {}) {
  const isMe = SELF(meName); const by = new Map(); let total = 0, prev = null;
  for (const l of lines) {
    const k = isMe(l.speaker) ? meName : (l.speaker || "Speaker");
    const s = by.get(k) || { speaker: k, isMe: isMe(l.speaker), words: 0, turns: 0, questions: 0 };
    const w = words(l.text); s.words += w; total += w;
    if (prev !== k) s.turns++; prev = k;
    if (ASKS.test(l.text)) s.questions++;
    by.set(k, s);
  }
  const people = [...by.values()].map((s) => ({ ...s, share: total ? Math.round((s.words / total) * 100) : 0 })).sort((a, b) => b.words - a.words);
  // speakers <= 1 means voices weren't separated (no Whisper / not diarized / one
  // person) — share figures aren't meaningful, so flag it for the caller.
  return { people, totalWords: total, speakers: people.length, singleSpeaker: people.length <= 1 };
}

const STOP = new Set("that this with have will would could should about there their them they your yours what when where which while from into just also then than been were does doing done send sent make made take give need want know think tell said like okay yeah sure".split(" "));
const keys = (t) => new Set((String(t).toLowerCase().match(/[\p{L}\p{N}]{4,}/gu) || []).filter((w) => !STOP.has(w)));

function unanswered(lines = [], { meName = "Me", window = 2, later = 8 } = {}) {
  const isMe = SELF(meName); const first = String(meName || "").split(/\s+/)[0];
  const nameRe = first && first.length > 1 ? new RegExp(`\\b${first.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i") : null;
  // other people in the room, for "Morgan, can you…?" (addressed to them, not me)
  const others = [...new Set(lines.map((l) => l.speaker).filter((s) => s && !isMe(s)))]
    .map((s) => String(s).split(/\s+/)[0]).filter((f) => f.length > 1 && !/^(speaker|caller)$/i.test(f));
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (isMe(l.speaker) || !ASKS.test(l.text)) continue;
    const mineNamed = nameRe && nameRe.test(l.text);
    const toMe = /\byou\b|\baap\b|\btum\b/i.test(l.text) || mineNamed;
    if (!toMe) continue;
    // a question that names a DIFFERENT attendee ("Morgan, can you…") is theirs,
    // even though it contains "you" — unless my name is used too.
    const toOther = others.some((f) => f !== first && new RegExp(`\\b${f.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(l.text));
    if (toOther && !mineNamed) continue;
    // in a 3+ person room "you" may be someone else: only count it when the NEXT
    // speaker isn't another person answering, or your name was said
    const next = lines.slice(i + 1, i + 1 + window);
    // answered: you spoke right after, or later on about the same thing
    const k = keys(l.text);
    const answered = next.some((x) => isMe(x.speaker)) ||
      lines.slice(i + 1, i + 1 + later).some((x) => isMe(x.speaker) && [...keys(x.text)].some((w) => k.has(w)));
    const someoneElseAnswered = next.length && !isMe(next[0].speaker) && next[0].speaker !== l.speaker;
    if (answered || (someoneElseAnswered && !(nameRe && nameRe.test(l.text)))) continue;
    // the question part only
    const q = (String(l.text).match(/[^.!?]*\?/g) || [l.text]).map((x) => x.trim()).filter(Boolean).pop();
    out.push({ from: l.speaker, question: q.length > 200 ? q.slice(0, 197) + "…" : q, at: i });
  }
  return out;
}

// Participation equity — on top of stats(), who dominated and who was quiet, so a
// manager can see a lopsided meeting at a glance. Shares below are meaningful only
// when voices were actually separated (speakers > 1).
function participation(linesOrText, { meName = "Me" } = {}) {
  const lines = typeof linesOrText === "string" ? parseLines(linesOrText) : linesOrText || [];
  const st = stats(lines, { meName });
  const n = st.people.length;
  const round = (x) => Math.round(x * 10) / 10;
  if (st.singleSpeaker) return { meaningful: false, speakers: n, reason: n <= 1 ? "voices not separated or a single speaker" : undefined, people: st.people };
  const fair = 100 / n;
  const dominant = st.people.filter((p) => p.share >= Math.max(50, fair * 2)).map((p) => ({ speaker: p.speaker, share: p.share }));
  const quiet = st.people.filter((p) => p.share < fair / 2).map((p) => ({ speaker: p.speaker, share: p.share }));
  const me = st.people.find((p) => p.isMe) || null;
  const top = st.people[0];
  return {
    meaningful: true,
    speakers: n,
    fairShare: round(fair),
    totalWords: st.totalWords,
    top: { speaker: top.speaker, share: top.share },
    spread: st.people[0].share - st.people[n - 1].share,
    dominant,
    quiet,
    balanced: dominant.length === 0 && quiet.length === 0,
    you: me ? { share: me.share, low: me.share < fair / 2, dominated: me.share >= Math.max(50, fair * 2) } : null,
    people: st.people,
  };
}

function renderParticipation(p) {
  if (!p.meaningful) return "Talk-time isn't available (voices weren't separated).";
  const L = [`Talk-time (${p.speakers} speakers, fair share ${p.fairShare}%): ` + p.people.map((x) => `${x.speaker} ${x.share}%`).join(", ")];
  if (p.dominant.length) L.push("Dominated by: " + p.dominant.map((d) => `${d.speaker} (${d.share}%)`).join(", "));
  if (p.quiet.length) L.push("Barely spoke: " + p.quiet.map((q) => `${q.speaker} (${q.share}%)`).join(", "));
  if (p.balanced) L.push("Participation was balanced.");
  return L.join("\n");
}

function render({ stats: st, unanswered: un = [] } = {}) {
  const lines = [];
  if (st && st.people.length > 1) lines.push("Who spoke: " + st.people.map((p) => `${p.speaker} ${p.share}%`).join(", "));
  for (const u of un.slice(0, 8)) lines.push(`Asked of you, not answered — ${u.from}: "${u.question}"`);
  return lines.join("\n");
}

function analyse(linesOrText, { meName = "Me" } = {}) {
  const lines = typeof linesOrText === "string" ? parseLines(linesOrText) : linesOrText || [];
  const st = stats(lines, { meName }); const un = unanswered(lines, { meName });
  return { stats: st, unanswered: un, text: render({ stats: st, unanswered: un }) };
}

module.exports = { parseLines, stats, unanswered, render, analyse, participation, renderParticipation };
