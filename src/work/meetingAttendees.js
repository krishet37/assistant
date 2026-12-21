// The calendar knows who was invited; the voices don't know their names.
// This joins the two, locally, without a model:
//   currentEvent(calendar, now)   the Outlook meeting happening now (or about to)
//   invitees(event)               the people invited, minus you
//   nameSpeakers({...})           a 1:1 with one unnamed voice → that voice IS the
//                                 other invitee (auto); otherwise suggestions only
//   promptContext(event)          a line for the analysis: who was invited
// It never guesses between two candidates: a wrong name moves someone's
// commitments onto another person.

const isMeDefault = (x) => { try { return require("../friday/profile").isMe(x); } catch { return false; } };

function currentEvent(calendar = [], now = new Date(), { earlyMin = 15, lateMin = 10 } = {}) {
  const t = +now;
  const live = (calendar || []).filter((e) => {
    const s = +new Date(e.start), en = +new Date(e.end || e.start);
    if (!isFinite(s) || en - s >= 20 * 3600000) return false; // all-day / multi-day blocks aren't meetings
    return t >= s - earlyMin * 60000 && t <= en + lateMin * 60000;
  });
  // the one that started closest to now (a meeting starting now beats one running long)
  live.sort((a, b) => Math.abs(+new Date(a.start) - t) - Math.abs(+new Date(b.start) - t));
  return live[0] || null;
}

function invitees(event, { isMe = isMeDefault } = {}) {
  if (!event) return [];
  const raw = [event.required, event.optional, event.organizer].filter(Boolean).join(";");
  const seen = new Set(), out = [];
  for (let n of String(raw).split(/[;\n]/)) {
    n = n.replace(/\(.*?\)|<.*?>|\[.*?\]/g, "").replace(/\s+/g, " ").trim();
    if (!n || /@/.test(n) && !/\s/.test(n) && n.length > 60) continue;
    if (/^(conference room|room|meeting room)\b/i.test(n)) continue;
    // "Brooks, Dana" (Exchange style) → "Dana Brooks"
    const m = n.match(/^([^,]+),\s*([^,]+)$/); if (m) n = `${m[2]} ${m[1]}`;
    if (isMe(n)) continue;
    const k = n.toLowerCase(); if (seen.has(k)) continue; seen.add(k); out.push(n);
  }
  return out;
}

const first = (n) => String(n || "").toLowerCase().split(/\s+/)[0];
const UNNAMED = /^(speaker|caller)\s+[a-z]{1,2}$/i;

// speakers: [{ label, turns }] from the meeting (room + call); people: invitees
// → { auto: [{ from, to, why }], unheard: [invitees nobody was named as], unnamed: [labels] }
function nameSpeakers({ speakers = [], people = [] } = {}) {
  const unnamed = speakers.filter((s) => UNNAMED.test(String(s.label || "").trim()) && (s.turns == null || s.turns > 0)).map((s) => s.label);
  const named = speakers.filter((s) => !UNNAMED.test(String(s.label || "").trim())).map((s) => s.label);
  const unheard = people.filter((p) => !named.some((n) => n.toLowerCase() === p.toLowerCase() || first(n) === first(p)));
  const auto = unnamed.length === 1 && unheard.length === 1
    ? [{ from: unnamed[0], to: unheard[0], why: "the only other person invited who wasn't heard by name" }]
    : [];
  return { auto, unheard, unnamed };
}

function promptContext(event, { isMe = isMeDefault } = {}) {
  const ppl = invitees(event, { isMe });
  if (!event || !ppl.length) return "";
  return `Calendar: "${String(event.subject || "meeting").slice(0, 120)}", invited: ${ppl.slice(0, 25).join(", ")}. An unnamed Speaker/Caller may be one of them, but do not decide which unless the transcript makes it clear.`;
}

module.exports = { currentEvent, invitees, nameSpeakers, promptContext };
