// Calendar connector — Friday making real .ics calendar files you can import into
// Google Calendar, Outlook or Apple Calendar, and reading them back. This is the
// "put my exam on the calendar / send a meeting invite / set a reminder" power,
// done as a REAL interoperable file (RFC 5545), deterministically — no model, no
// dependency, no cost. Create events with reminders (VALARM), round-trip them,
// and parse an .ics someone sends you into plain objects.
//
// It writes a file; it does not send an invite or touch your live calendar — you
// import the .ics, or Friday can attach it to an email you approve. Everything
// here is pure text, fully testable.

const fs = require("fs");

// --- RFC 5545 text helpers ---

// TEXT values escape backslash, semicolon, comma and newline.
function escapeText(s) {
  return String(s == null ? "" : s).replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
}
function unescapeText(s) {
  return String(s == null ? "" : s).replace(/\\n/gi, "\n").replace(/\\,/g, ",").replace(/\\;/g, ";").replace(/\\\\/g, "\\");
}

// Fold long lines to <=75 octets, continuation lines start with a space (§3.1).
function fold(line) {
  if (line.length <= 75) return line;
  const out = [];
  let i = 0;
  while (i < line.length) { out.push((i ? " " : "") + line.slice(i, i + (i ? 74 : 75))); i += i ? 74 : 75; }
  return out.join("\r\n");
}

// Format a Date (or ISO/Date-like) to an iCal value. allDay -> DATE (YYYYMMDD);
// otherwise a UTC date-time (YYYYMMDDTHHMMSSZ).
function toDate(v) {
  const d = v instanceof Date ? v : new Date(v);
  if (Number.isNaN(d.getTime())) throw new Error(`invalid date: ${v}`);
  return d;
}
function fmt(v, { allDay = false } = {}) {
  const d = toDate(v);
  const p = (n) => String(n).padStart(2, "0");
  const ymd = `${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}`;
  if (allDay) return ymd;
  return `${ymd}T${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}Z`;
}

// Parse an iCal date value back to a Date.
function parseDate(val) {
  const m = String(val).match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?$/);
  if (!m) return null;
  const [, y, mo, da, h, mi, s, z] = m;
  if (!h) return new Date(Date.UTC(+y, +mo - 1, +da));
  return z ? new Date(Date.UTC(+y, +mo - 1, +da, +h, +mi, +s)) : new Date(+y, +mo - 1, +da, +h, +mi, +s);
}

let uidSeq = 0;
function uid() { return `${Date.now().toString(36)}-${(uidSeq++).toString(36)}-${Math.random().toString(36).slice(2, 8)}@friday`; }

// --- build a VEVENT ---

// event({ title, start, end?, allDay?, location?, description?, remindMinutes?, uid? })
// remindMinutes adds a VALARM that fires that many minutes before start.
function vevent(ev = {}) {
  if (!ev.title) throw new Error("an event needs a title");
  if (ev.start == null) throw new Error("an event needs a start");
  const allDay = !!ev.allDay;
  const lines = ["BEGIN:VEVENT", `UID:${ev.uid || uid()}`, `DTSTAMP:${fmt(ev.dtstamp || new Date())}`];
  lines.push(`DTSTART${allDay ? ";VALUE=DATE" : ""}:${fmt(ev.start, { allDay })}`);
  if (ev.end != null) lines.push(`DTEND${allDay ? ";VALUE=DATE" : ""}:${fmt(ev.end, { allDay })}`);
  lines.push(`SUMMARY:${escapeText(ev.title)}`);
  if (ev.location) lines.push(`LOCATION:${escapeText(ev.location)}`);
  if (ev.description) lines.push(`DESCRIPTION:${escapeText(ev.description)}`);
  if (Number.isFinite(ev.remindMinutes) && ev.remindMinutes > 0) {
    lines.push("BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${escapeText(ev.title)}`, `TRIGGER:-PT${Math.round(ev.remindMinutes)}M`, "END:VALARM");
  }
  lines.push("END:VEVENT");
  return lines;
}

// --- full calendar ---

// toIcs(events, { prodId, name }) -> .ics text. events: one object or an array.
function toIcs(events, { prodId = "-//Friday//Calendar//EN", name } = {}) {
  const list = Array.isArray(events) ? events : [events];
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", `PRODID:${prodId}`, "CALSCALE:GREGORIAN", "METHOD:PUBLISH"];
  if (name) lines.push(`X-WR-CALNAME:${escapeText(name)}`);
  for (const ev of list) lines.push(...vevent(ev));
  lines.push("END:VCALENDAR");
  return lines.map(fold).join("\r\n") + "\r\n";
}

// Write the calendar to a file (default extension .ics). Returns the path.
function writeIcs(file, events, opts = {}) {
  const path = /\.ics$/i.test(file) ? file : file + ".ics";
  fs.writeFileSync(path, toIcs(events, opts));
  return path;
}

// --- parse an .ics back to plain event objects ---

function parseIcs(text) {
  // Unfold continuation lines (a line starting with space/tab continues prev).
  const raw = String(text || "").replace(/\r\n[ \t]/g, "").replace(/\n[ \t]/g, "");
  const lines = raw.split(/\r?\n/);
  const events = [];
  let cur = null;
  let inAlarm = false;
  for (const ln of lines) {
    if (ln === "BEGIN:VEVENT") { cur = {}; inAlarm = false; continue; }
    if (ln === "END:VEVENT") { if (cur) events.push(cur); cur = null; continue; }
    if (ln === "BEGIN:VALARM") { inAlarm = true; continue; }
    if (ln === "END:VALARM") { inAlarm = false; continue; }
    if (!cur) continue;
    const idx = ln.indexOf(":");
    if (idx === -1) continue;
    const key = ln.slice(0, idx);
    const val = ln.slice(idx + 1);
    const name = key.split(";")[0];
    if (inAlarm) {
      if (name === "TRIGGER") { const m = val.match(/-PT(?:(\d+)H)?(?:(\d+)M)?/); if (m) cur.remindMinutes = (+(m[1] || 0)) * 60 + (+(m[2] || 0)); }
      continue;
    }
    if (name === "UID") cur.uid = val;
    else if (name === "SUMMARY") cur.title = unescapeText(val);
    else if (name === "LOCATION") cur.location = unescapeText(val);
    else if (name === "DESCRIPTION") cur.description = unescapeText(val);
    else if (name === "DTSTART") { cur.start = parseDate(val); if (/VALUE=DATE\b/.test(key) && !/T/.test(val)) cur.allDay = true; }
    else if (name === "DTEND") cur.end = parseDate(val);
  }
  return events;
}

module.exports = { toIcs, writeIcs, parseIcs, vevent, escapeText, unescapeText, fold, fmt, parseDate };
