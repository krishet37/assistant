// Meeting live-assist — the DURING-the-meeting companion. As the transcript
// streams in (src/desktop/listen.js), it pulls out the salient names/terms and
// looks them up in your life-log, surfacing a quiet cue: "you discussed Acme's
// billing with Priya in November." lookup() is injected (lifeLog in Friday, the
// records recall in Friday), so the term-extraction + de-dup + loop logic is pure
// and testable with no mic and no index.

// Capitalised runs that look like names/orgs/products, minus common sentence-start
// words. Cheap and deterministic — good enough to decide what to look up.
const STOP = new Set([
  "The", "This", "That", "These", "Those", "We", "You", "He", "She", "It", "They", "And", "But", "So", "Or", "If",
  "Okay", "Ok", "Right", "Yeah", "Yes", "No", "Let", "Our", "Their", "His", "Her", "My", "Your", "Its", "Well", "Now",
  "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday", "January", "February", "March", "April",
  "May", "June", "July", "August", "September", "October", "November", "December", "Today", "Tomorrow", "Yesterday", "I",
]);

function extractTerms(text) {
  const out = [];
  const seen = new Set();
  const re = /\b([A-Z][a-zA-Z]{2,}(?:\s[A-Z][a-zA-Z]+){0,2})\b/g;
  let m;
  while ((m = re.exec(String(text || "")))) {
    const term = m[1];
    const first = term.split(" ")[0];
    if (STOP.has(term) || STOP.has(first)) continue;
    const key = term.toLowerCase();
    if (!seen.has(key)) { seen.add(key); out.push(term); }
  }
  return out;
}

// assist(text, { lookup, seen, max }) -> { cues:[{term, hits}], seen }
// Only emits a cue for a term that actually has past context, and never twice.
async function assist(text, { lookup, seen = new Set(), max = 3 } = {}) {
  const terms = extractTerms(text).filter((t) => !seen.has(t.toLowerCase()));
  const cues = [];
  for (const term of terms.slice(0, max)) {
    seen.add(term.toLowerCase());
    let r;
    try { r = await lookup(term); } catch { r = null; }
    const results = (r && (Array.isArray(r) ? r : r.results)) || [];
    if (results.length) cues.push({ term, hits: results.slice(0, 3).map((x) => ({ kind: x.kind, title: x.title })) });
  }
  return { cues, seen };
}

// Run live over the mic, emitting cues as they surface.
function createLiveAssist({ listen, lookup, onCue = () => {}, turnTimeoutSec = 10 } = {}) {
  if (typeof listen !== "function" || typeof lookup !== "function") throw new Error("live-assist needs listen() and lookup()");
  const seen = new Set();
  let running = false;
  async function run({ maxSeconds = 600, now = () => Date.now() } = {}) {
    running = true;
    const start = now();
    const all = [];
    while (running && (now() - start) / 1000 < maxSeconds) {
      let heard;
      try { heard = await listen({ timeoutSec: turnTimeoutSec }); } catch { break; }
      if (!heard || heard.ok === false) break;
      const text = String(heard.text || "").trim();
      if (!text) continue;
      const { cues } = await assist(text, { lookup, seen });
      for (const c of cues) { all.push(c); onCue(c); }
    }
    running = false;
    return { cues: all, stopped: true };
  }
  return { run, assist: (t) => assist(t, { lookup, seen }), stop: () => { running = false; }, isRunning: () => running };
}

module.exports = { assist, extractTerms, createLiveAssist };
