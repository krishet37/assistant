// Notification triage / focus mode — a new INCOMING sense. Desktop notifications
// flow in (the OS/Electron layer feeds them); this classifies each as urgent or
// normal, lets urgent ones through, and HOLDS the rest while you're in focus
// mode — then flushes a grouped digest when you're done. Pure over injected
// notifications -> testable (today Friday only SENDS notifications; this receives).

const URGENT_RE = /\b(urgent|asap|immediately|right now|deadline|call me|emergency|critical|p1|sev\s?1|otp|one[- ]time code|verify|security alert)\b/i;

function createTriage({ urgentApps = [], urgentRe = URGENT_RE, focus = false } = {}) {
  let held = [];
  let on = !!focus;
  const delivered = [];

  function classify(n = {}) {
    if (urgentApps.map((a) => String(a).toLowerCase()).includes(String(n.app || "").toLowerCase())) return "urgent";
    return urgentRe.test(`${n.title || ""} ${n.body || ""}`) ? "urgent" : "normal";
  }

  // ingest(n) -> { action: "deliver"|"held", urgency }
  function ingest(n = {}) {
    const urgency = classify(n);
    const item = { app: n.app || "other", title: n.title || "", body: n.body || "", urgency, at: n.at || Date.now() };
    if (on && urgency !== "urgent") { held.push(item); return { action: "held", urgency }; }
    delivered.push(item);
    return { action: "deliver", urgency };
  }

  function setFocus(v) { on = !!v; return { focus: on, held: held.length }; }

  // flush() -> the held notifications, grouped by app, and clears them.
  function flush() {
    const out = held;
    held = [];
    const byApp = {};
    for (const h of out) (byApp[h.app] = byApp[h.app] || []).push(h);
    return { count: out.length, byApp, items: out };
  }

  function summary() {
    const byApp = {};
    for (const h of held) byApp[h.app] = (byApp[h.app] || 0) + 1;
    return { focus: on, held: held.length, byApp, delivered: delivered.length };
  }

  return { ingest, setFocus, flush, summary, classify };
}

module.exports = { createTriage, URGENT_RE };
