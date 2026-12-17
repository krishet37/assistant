// Turn the way people write deadlines into a real date (YYYY-MM-DD), in English,
// Hindi and Hinglish: "Friday", "tomorrow", "kal", "parso", "EOD", "next week",
// "12 Dec", "12/12", "in 3 days", "शुक्रवार", "3 din mein".
//
// Before this, a typed deadline like "Friday" was stored as the word "Friday"
// and could never become overdue. Deterministic, local, no model.
//
// Rules worth knowing:
//   • a bare weekday ("Friday", "next Friday") means the NEXT one after today
//   • "kal"/"कल" is read as tomorrow (for deadlines, it nearly always is)
//   • numeric dates are day-first (12/01 = 12 January), as written in India;
//     set FRIDAY_DATE_ORDER=mdy for month-first
//   • a day-month with no year that has already passed rolls to next year

const pad = (n) => String(n).padStart(2, "0");
const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const fromIso = (s) => { const [y, m, d] = String(s).slice(0, 10).split("-").map(Number); return new Date(y, m - 1, d); };
const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const real = (y, m, d) => { const dt = new Date(y, m - 1, d); return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d ? dt : null; };

const WEEKDAYS = [
  ["sunday", "sun", "ravivar", "raviwar", "itvaar", "itwar", "रविवार", "इतवार"],
  ["monday", "mon", "somvar", "somwar", "सोमवार"],
  ["tuesday", "tue", "tues", "mangalvar", "mangalwar", "मंगलवार"],
  ["wednesday", "wed", "budhvar", "budhwar", "बुधवार"],
  ["thursday", "thu", "thur", "thurs", "guruvar", "guruwar", "brihaspativar", "गुरुवार", "बृहस्पतिवार"],
  ["friday", "fri", "shukravar", "shukrawar", "शुक्रवार"],
  ["saturday", "sat", "shanivar", "shaniwar", "शनिवार"],
];
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const MONTH_RE = "(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)";

function weekdayIndex(word) {
  const w = String(word).toLowerCase();
  return WEEKDAYS.findIndex((names) => names.includes(w));
}

// parseDue(text, { today }) -> "YYYY-MM-DD" | null. `text` should be just the
// date phrase ("Friday", "12 Dec"); use findDue() to pull one out of a sentence.
function parseDue(text, { today, order = process.env.FRIDAY_DATE_ORDER || "dmy" } = {}) {
  if (text == null) return null;
  const base = today ? fromIso(today) : new Date();
  const t0 = new Date(base.getFullYear(), base.getMonth(), base.getDate());
  const s = String(text).trim().toLowerCase().replace(/[.,;!?)]+$/g, "").replace(/\s+/g, " ");
  if (!s) return null;

  // ISO 2026-12-05 (optionally with time)
  let m = s.match(/(\d{4})-(\d{2})-(\d{2})/);
  if (m) { const d = real(+m[1], +m[2], +m[3]); return d ? iso(d) : null; }

  // relative words
  if (/^(today|aaj|आज|eod|end of (the )?day|by eod|tonight|aaj raat|cob|close of business)$/.test(s)) return iso(t0);
  if (/^(day after tomorrow|parso|parson|परसों)$/.test(s)) return iso(addDays(t0, 2));
  if (/^(tomorrow|tmrw|tmr|tomo|kal|कल)$/.test(s)) return iso(addDays(t0, 1));
  if (/^(eow|end of (the )?week|this week|week end|weekend tak|is hafte|इस हफ्ते)$/.test(s)) {
    let d = addDays(t0, (5 - t0.getDay() + 7) % 7); // this Friday
    if (t0.getDay() === 6 || t0.getDay() === 0) d = addDays(t0, (5 - t0.getDay() + 7) % 7 || 7);
    return iso(d);
  }
  if (/^(next week|agle hafte|agle week|अगले हफ्ते)$/.test(s)) return iso(addDays(t0, ((1 - t0.getDay() + 7) % 7) || 7));
  if (/^(end of (the )?month|month end|eom|mahine ke end tak|is mahine)$/.test(s)) return iso(new Date(t0.getFullYear(), t0.getMonth() + 1, 0));
  if (/^(eoq|end of (the )?quarter|quarter end)$/.test(s)) { const q = Math.floor(t0.getMonth() / 3); return iso(new Date(t0.getFullYear(), q * 3 + 3, 0)); }

  // in N days / weeks ; N din (mein) ; N दिन
  m = s.match(/^(?:in |within )?(\d{1,3}) ?(day|days|din|दिन|week|weeks|hafte|हफ्ते)(?: (?:mein|me|में|time))?$/);
  if (m) { const n = +m[1]; return iso(addDays(t0, /week|hafte|हफ्ते/.test(m[2]) ? n * 7 : n)); }
  // "in a/an/one day|week" (worded, not numeric)
  m = s.match(/^(?:in |within )?(?:a|an|one|ek|एक) (day|din|दिन|week|hafte|हफ्ते)(?: (?:mein|me|में|time))?$/);
  if (m) return iso(addDays(t0, /week|hafte|हफ्ते/.test(m[1]) ? 7 : 1));

  // bare day-of-month: "the 15th", "15th", "by the 20th" -> the NEXT time that day
  // of the month comes round (this month if it's still today-or-ahead, else next
  // month). Needs "the" or an ordinal so a bare, ambiguous "15" isn't grabbed.
  m = s.match(/^(?:the )?(\d{1,2})(?:st|nd|rd|th)$/) || s.match(/^the (\d{1,2})$/);
  if (m) {
    const day = +m[1];
    let d = real(t0.getFullYear(), t0.getMonth() + 1, day);
    if (!d || d < t0) { // already gone this month (or no such day) -> roll to next month
      const ny = t0.getMonth() === 11 ? t0.getFullYear() + 1 : t0.getFullYear();
      const nm = t0.getMonth() === 11 ? 1 : t0.getMonth() + 2;
      d = real(ny, nm, day);
    }
    return d ? iso(d) : null;
  }

  // weekday, optionally "this"/"next"/"coming"/"agle"
  m = s.match(/^(?:this |next |coming |agle |अगले )?([a-zऀ-ॿ]+)(?: ko| tak| तक)?$/);
  if (m) {
    const wi = weekdayIndex(m[1]);
    if (wi >= 0) return iso(addDays(t0, ((wi - t0.getDay() + 7) % 7) || 7));
  }

  // 12 dec [2026] / 12th of december
  m = s.match(new RegExp(`^(\\d{1,2})(?:st|nd|rd|th)?(?: of)? ${MONTH_RE}(?:,? (\\d{4}))?$`));
  if (m) return dayMonth(+m[1], m[2], m[3], t0);
  // dec 12[th] [2026]
  m = s.match(new RegExp(`^${MONTH_RE} (\\d{1,2})(?:st|nd|rd|th)?(?:,? (\\d{4}))?$`));
  if (m) return dayMonth(+m[2], m[1], m[3], t0);

  // 12/12[/2026] or 12-12 or 12.12
  m = s.match(/^(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{2,4}))?$/);
  if (m) {
    let [a, b] = [+m[1], +m[2]];
    const [day, mon] = order === "mdy" ? [b, a] : [a, b];
    let y = m[3] ? +m[3] : null;
    if (y != null && y < 100) y += 2000;
    if (y != null) { const d = real(y, mon, day); return d ? iso(d) : null; }
    return rollYear(day, mon, t0);
  }
  return null;
}

function dayMonth(day, monthWord, year, t0) {
  const mon = MONTHS.indexOf(String(monthWord).slice(0, 3).toLowerCase()) + 1;
  if (year) { const d = real(+year, mon, day); return d ? iso(d) : null; }
  return rollYear(day, mon, t0);
}
function rollYear(day, mon, t0) {
  let d = real(t0.getFullYear(), mon, day);
  if (!d) return null;
  if (d < addDays(t0, -30)) d = real(t0.getFullYear() + 1, mon, day); // clearly in the past -> next year
  return d ? iso(d) : null;
}

// Find a deadline inside a sentence: "can you send it by Friday?", "kal tak bhej
// dena", "please share before 12 Dec", "deadline: 15/12". -> ISO | null.
const LEADS = /\b(?:by|before|till|until|due(?: on| by)?|deadline(?: is)?:?|latest by|no later than|on or before)\s+/gi;
function findDue(text, opts = {}) {
  const s = String(text || "");
  // "<phrase> tak" (Hinglish: "kal tak", "Friday tak", "12 Dec tak")
  const tak = s.match(/([\p{L}\d/.-]+(?: [\p{L}\d]+)?)\s+(?:tak|तक)\b/iu);
  if (tak) {
    for (const cand of [tak[1], tak[1].split(" ").pop()]) { const d = parseDue(cand, opts); if (d) return d; }
  }
  let m;
  LEADS.lastIndex = 0;
  while ((m = LEADS.exec(s))) {
    const rest = s.slice(m.index + m[0].length).split(/[\n,;!?()]|\. /)[0].trim().split(" ");
    for (let n = Math.min(4, rest.length); n >= 1; n--) { const d = parseDue(rest.slice(0, n).join(" "), opts); if (d) return d; }
  }
  if (/\b(eod|end of (the )?day|cob)\b/i.test(s)) return parseDue("eod", opts);
  if (/\b(eow|end of (the )?week)\b/i.test(s)) return parseDue("eow", opts);
  return null;
}

// ---- timelines as people write them in MoMs and trackers ------------------
// parseTimeline("08-Dec-26") -> { label:"08-Dec-26", kind:"date", due:"2026-12-08" }
// kinds: date · range (due = first day, end = last day) · immediate (due = today)
//        · ongoing (no date) · done (already finished) · text (kept as written)
// Also: "31-Jan-27", "25/Nov /2026", "7 December 2026", "By 31 March 2027",
// "14–15 December 2026", "Immediate / Ongoing", "On-Going", Excel date numbers.
const MON = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12 };
const monthNo = (w) => MON[String(w || "").toLowerCase().slice(0, 4)] || MON[String(w || "").toLowerCase().slice(0, 3)] || 0;
const year4 = (y) => (y == null ? null : +y < 100 ? 2000 + +y : +y);

function excelSerial(n) {
  const d = new Date(Date.UTC(1899, 11, 30) + Math.round(n) * 86400000);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

function parseTimeline(text, opts = {}) {
  if (text == null || String(text).trim() === "") return { label: null, kind: "none", due: null };
  if (typeof text === "number" || /^\d{5}(\.\d+)?$/.test(String(text).trim())) {
    const n = Number(text);
    if (n > 20000 && n < 80000) { const due = excelSerial(n); return { label: fmtLabel(due), kind: "date", due }; }
  }
  const label = String(text).replace(/\s+/g, " ").trim().replace(/[\s-]+$/, "");
  const today = opts.today || iso(new Date());
  let s = label.toLowerCase().replace(/[–—]/g, "-").replace(/\s*\/\s*/g, "/").replace(/^(by|before|till|until|latest by|on or before|due|deadline:?)\s+/, "").trim();
  if (/^(done|completed?|closed|finished|shared|sent)\b/.test(s)) return { label, kind: "done", due: null };
  if (/^(immediate(ly)?|asap|urgent|right away|at the earliest|turant|abhi)\b/.test(s)) return { label, kind: "immediate", due: today };
  if (/^(on-?going|continuous|continuing|regular|weekly|monthly|in progress|wip)\b/.test(s)) return { label, kind: "ongoing", due: null };
  // ranges: 14-15 december 2026 · 14-15 dec · 30 jan - 2 feb 2027
  let m = s.match(/^(\d{1,2})(?:st|nd|rd|th)?\s*-\s*(\d{1,2})(?:st|nd|rd|th)?\s+([a-z]+)\.?,?\s*(\d{2,4})?$/);
  if (m && monthNo(m[3])) {
    const y = year4(m[4]); const start = y ? real(y, monthNo(m[3]), +m[1]) : null;
    const due = start ? iso(start) : parseDue(`${m[1]} ${m[3]}`, { today });
    const end = due ? iso(new Date(fromIso(due).getFullYear(), monthNo(m[3]) - 1, +m[2])) : null;
    return { label, kind: "range", due, end };
  }
  m = s.match(/^(\d{1,2})\s+([a-z]+)\s*-\s*(\d{1,2})\s+([a-z]+),?\s*(\d{2,4})?$/);
  if (m && monthNo(m[2]) && monthNo(m[4])) {
    const y = year4(m[5]) || fromIso(today).getFullYear();
    const a = real(y, monthNo(m[2]), +m[1]), b = real(y + (monthNo(m[4]) < monthNo(m[2]) ? 1 : 0), monthNo(m[4]), +m[3]);
    return { label, kind: "range", due: a ? iso(a) : null, end: b ? iso(b) : null };
  }
  // 08-dec-26 · 31-jan-27 · 25/nov/2026 · 7 december 2026 · 7th dec, 2026
  m = s.match(/^(\d{1,2})(?:st|nd|rd|th)?[\s\/.-]*(?:of\s+)?([a-z]{3,9})\.?[\s\/.,-]*(\d{2,4})?$/);
  if (m && monthNo(m[2])) {
    const y = year4(m[3]);
    if (y) { const d = real(y, monthNo(m[2]), +m[1]); if (d) return { label, kind: "date", due: iso(d) }; }
    const d = parseDue(`${m[1]} ${m[2]}`, { today });
    if (d) return { label, kind: "date", due: d };
  }
  const d = parseDue(s, { today, order: opts.order });
  if (d) return { label, kind: "date", due: d };
  // "Immediate / Ongoing" style mixes that start with something else
  if (/immediate|asap/.test(s)) return { label, kind: "immediate", due: today };
  if (/on-?going/.test(s)) return { label, kind: "ongoing", due: null };
  return { label, kind: "text", due: null };
}
const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
function fmtLabel(isoDate) { const d = fromIso(isoDate); return `${d.getDate()} ${MONTH_NAMES[d.getMonth()]} ${d.getFullYear()}`; }

module.exports = { parseDue, findDue, parseTimeline, iso, fromIso, addDays, weekdayIndex };
