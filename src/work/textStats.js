// Deterministic text analysis — the facts about a piece of writing a user wants
// before they send it: how long it is, how long it takes to read, how hard it is
// to read (Flesch reading ease + a US grade level), and its top keywords. No
// model, no cost — counts and the standard readability formulas.

const STOP = new Set("the a an and or of to in is it for on with as at by be this that are was were from his her their our your you i we they he she but not have has had will would can could".split(" "));

// Heuristic syllable count: vowel groups, minus a silent trailing 'e', min 1.
function syllables(word) {
  const w = word.toLowerCase().replace(/[^a-z]/g, "");
  if (!w) return 0;
  let groups = (w.match(/[aeiouy]+/g) || []).length;
  if (w.endsWith("e") && !/[aeiouy]e$/.test(w)) groups--;
  return Math.max(1, groups);
}

function stats(text) {
  const t = String(text == null ? "" : text);
  const words = t.match(/\b[\p{L}\p{N}'-]+\b/gu) || [];
  const sentences = (t.match(/[^.!?]+[.!?]+(\s|$)/g) || []).length || (t.trim() ? 1 : 0);
  const paragraphs = t.trim() ? t.split(/\n{2,}/).filter((p) => p.trim()).length : 0;
  const chars = t.length;
  const syl = words.reduce((s, w) => s + syllables(w), 0);
  const w = words.length, s = Math.max(1, sentences);
  const wps = w / s, spw = syl / Math.max(1, w);
  const flesch = w ? Math.round((206.835 - 1.015 * wps - 84.6 * spw) * 10) / 10 : 0;
  const grade = w ? Math.round((0.39 * wps + 11.8 * spw - 15.59) * 10) / 10 : 0;

  // Top keywords (meaningful words by frequency).
  const freq = new Map();
  for (const word of words) { const k = word.toLowerCase(); if (k.length > 2 && !STOP.has(k)) freq.set(k, (freq.get(k) || 0) + 1); }
  const keywords = [...freq.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 10).map(([word, count]) => ({ word, count }));

  return {
    chars, words: w, sentences, paragraphs,
    readingMinutes: Math.max(1, Math.round(w / 200)),
    speakingMinutes: Math.max(1, Math.round(w / 130)),
    avgWordsPerSentence: Math.round(wps * 10) / 10,
    fleschReadingEase: flesch,
    gradeLevel: Math.max(0, grade),
    readingEaseLabel: flesch >= 70 ? "easy" : flesch >= 50 ? "fairly readable" : flesch >= 30 ? "difficult" : "very difficult",
    keywords,
  };
}

module.exports = { stats, syllables };
