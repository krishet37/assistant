// Write-in-your-voice composer — learn the user's writing style from past
// messages, then draft new ones that SOUND like them. analyzeStyle() is pure
// (sentence length, greeting/sign-off, emoji, formality + a couple of sample
// snippets); draft() feeds that profile to the model as guidance. The learned
// style is cached to disk (FRIDAY_STYLE_FILE). llm injected -> testable.

const fs = require("fs");
const path = require("path");
const EMOJI = /\p{Extended_Pictographic}/u;

function styleFile() { return process.env.FRIDAY_STYLE_FILE || path.join(process.cwd(), "data", "friday", "writing-style.json"); }

// analyzeStyle(samples) -> a style profile from past writing.
function analyzeStyle(samples = []) {
  const texts = samples.map((s) => String(s || "")).filter((t) => t.trim());
  if (!texts.length) return { note: "no samples to learn from" };
  const joined = texts.join(" ");
  const words = joined.split(/\s+/).filter(Boolean);
  const sentences = joined.split(/[.!?]+/).map((s) => s.trim()).filter(Boolean);
  const avgSentenceLen = sentences.length ? Math.round(words.length / sentences.length) : words.length;
  const greeting = texts.map((t) => t.split(/\r?\n/)[0].trim()).find((l) => /^(hi|hey|hello|dear|good (morning|afternoon|evening))\b/i.test(l)) || null;
  // Sign-offs sit near the END and may be mid-line ("…fun. cheers, A") or above a
  // name line ("Regards,\nA"), so scan the tail of each sample, not just the last line.
  const SIGN = /\b(thanks(?: a lot)?|thank you|cheers|best(?: regards)?|regards|sincerely|warm regards|talk soon|take care)\b/i;
  let signoff = null;
  for (const t of texts) { const m = t.trim().slice(-80).match(SIGN); if (m) { signoff = m[0]; break; } }
  const emoji = EMOJI.test(joined);
  const contractions = (joined.match(/\b\w+['’](s|t|re|ll|ve|d|m)\b/gi) || []).length;
  const formality = contractions / Math.max(words.length, 1) > 0.02 || emoji ? "casual" : "neutral";
  return { avgSentenceLen, greeting, signoff, emoji, formality, samples: texts.slice(0, 2).map((t) => t.slice(0, 220)) };
}

function saveStyle(style) { fs.mkdirSync(path.dirname(styleFile()), { recursive: true }); fs.writeFileSync(styleFile(), JSON.stringify(style, null, 2)); return style; }
function getStyle() { try { return JSON.parse(fs.readFileSync(styleFile(), "utf8")); } catch { return null; } }
function learn(samples) { const s = analyzeStyle(samples); if (!s.note) saveStyle(s); return s; }

function styleGuide(s) {
  if (!s || s.note) return "Write clearly and naturally.";
  const bits = [`average sentence ~${s.avgSentenceLen} words`, s.formality, s.emoji ? "uses the occasional emoji" : "no emoji"];
  if (s.greeting) bits.push(`opens like "${s.greeting}"`);
  if (s.signoff) bits.push(`signs off like "${s.signoff}"`);
  return `Match this writing style: ${bits.join("; ")}.` + (s.samples && s.samples.length ? `\nSamples of their voice:\n${s.samples.join("\n---\n")}` : "");
}

// draft(brief, { style, llm, to }) -> { subject, body, isDraft:true } in the user's voice.
async function draft(brief, opts = {}) {
  const llm = opts.llm || require("../llm/client");
  if (!brief || !String(brief).trim()) throw new Error("what should the message say?");
  const s = opts.style || getStyle();
  const r = await llm.structured({
    system: `You draft a message in the USER'S OWN voice — it should read as if they wrote it. ${styleGuide(s)} Never invent facts or commitments.`,
    prompt: `Write a ${opts.to ? `message to ${opts.to}` : "message"} that: ${String(brief).slice(0, 1000)}`,
    schema: { type: "object", additionalProperties: false, required: ["body"], properties: { subject: { type: "string" }, body: { type: "string" } } },
    schemaName: "voice_draft",
    maxTokens: 700,
  });
  return { subject: r.subject || "", body: r.body || "", isDraft: true };
}

module.exports = { analyzeStyle, learn, draft, getStyle, saveStyle, styleGuide, styleFile };
