// Scheduling intelligence — read a calendar's free/busy, find open slots, and
// build a day plan from meetings + due follow-ups. Deterministic (no model):
// reuses src/work/calendar.js to parse .ics. All times are handled as Date; the
// clock is injected (`now`) so it's testable.

const calendar = require("./calendar");

const toDate = (x) => { if (x instanceof Date) return isNaN(x) ? null : x; const d = new Date(x); return isNaN(d) ? null : d; };
const sameDay = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
const DAY = 24 * 3600e3;

// Normalize events (from parseIcs or passed in) to {start, end, title, allDay}.
function normEvents(events) {
  return (events || [])
    .map((e) => {
      const start = toDate(e.start);
      if (!start) return null;
      let end = toDate(e.end);
      if (!end) end = new Date(start.getTime() + (e.allDay ? DAY : 60 * 60e3));
      return { start, end, title: e.title || e.summary || "busy", allDay: !!e.allDay };
    })
    .filter(Boolean)
    .sort((a, b) => a.start - b.start);
}

// Parse an .ics string into normalized events.
function fromIcs(icsText) {
  try { return normEvents(calendar.parseIcs(icsText)); } catch { return []; }
}

// Busy intervals overlapping [from, to].
function busy(events, { from, to } = {}) {
  const f = toDate(from), t = toDate(to);
  return normEvents(events).filter((e) => (!f || e.end > f) && (!t || e.start < t));
}

// Free slots of >= durationMin within working hours [dayStart, dayEnd] on each
// day in [from, to], excluding busy events. Past time today is skipped.
function freeSlots(events, { from, to, durationMin = 30, dayStart = 9, dayEnd = 18, now = () => new Date() } = {}) {
  const N = now();
  const f = toDate(from) || N;
  const t = toDate(to) || new Date(f.getTime() + 7 * DAY);
  const ev = normEvents(events);
  const dur = durationMin * 60e3;
  const slots = [];
  let day = new Date(f.getFullYear(), f.getMonth(), f.getDate());
  while (day <= t) {
    const ws = new Date(day); ws.setHours(dayStart, 0, 0, 0);
    const we = new Date(day); we.setHours(dayEnd, 0, 0, 0);
    // start no earlier than work-start, the window start, or (if today) now
    let cursor = new Date(Math.max(ws.getTime(), f.getTime(), sameDay(N, ws) ? N.getTime() : 0));
    const todays = ev.filter((e) => e.end > ws && e.start < we);
    for (const b of todays) {
      if (b.start.getTime() - cursor.getTime() >= dur) slots.push({ start: new Date(cursor), end: new Date(b.start) });
      if (b.end > cursor) cursor = new Date(b.end);
    }
    if (we.getTime() - cursor.getTime() >= dur && cursor < we) slots.push({ start: new Date(cursor), end: new Date(we) });
    day = new Date(day.getTime() + DAY);
  }
  return slots
    .filter((s) => s.start < t && s.end - s.start >= dur)
    .map((s) => ({ start: s.start, end: s.end, minutes: Math.round((s.end - s.start) / 60e3) }));
}

// The first open slot of the requested length.
function findSlot(events, opts = {}) {
  return freeSlots(events, opts)[0] || null;
}

// A day plan: the day's meetings (time-ordered) plus any follow-ups due that day.
function dayPlan(events, { date, followUps = [], now = () => new Date() } = {}) {
  const d = toDate(date) || now();
  const ds = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const de = new Date(ds.getTime() + DAY);
  const items = normEvents(events)
    .filter((e) => e.start < de && e.end > ds)
    .map((e) => ({ time: e.start, kind: "meeting", title: e.title }));
  for (const f of followUps || []) {
    const fd = toDate(f.due);
    if (fd && sameDay(fd, ds)) items.push({ time: null, kind: "follow-up", title: f.what, who: f.who });
  }
  items.sort((a, b) => (a.time && b.time ? a.time - b.time : a.time ? -1 : b.time ? 1 : 0));
  return items;
}

const hhmm = (d) => `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
function renderSlots(slots, label = "Open slots") {
  if (!slots.length) return "No open slots in that window.";
  return `${label}:\n` + slots.map((s) => `  • ${s.start.toISOString().slice(0, 10)} ${hhmm(s.start)}–${hhmm(s.end)} (${s.minutes}m)`).join("\n");
}

module.exports = { busy, freeSlots, findSlot, dayPlan, fromIcs, normEvents, renderSlots };
