// What your mail says you owe, and what's owed to you — worked out locally,
// with no model, from the Outlook cache (src/work/outlook.js):
//
//   needsReply   threads where the LAST message is FOR you (greets you by name,
//                asks you by name, is sent to you alone, or you flagged it),
//                isn't automated, and asks something (or is high importance), from
//                the last FRIDAY_REPLY_DAYS days (default 7) unless flagged or
//                carrying a deadline that hasn't passed
//   fyi          asks you were only cc'd on, or group mails addressed to someone
//                else — visible, but not counted as replies you owe
//   waitingOn    threads where the LAST message is yours, asked something, and
//                nobody has answered for FRIDAY_WAIT_HOURS (default 24)
//   deadlines    "by Friday" / "kal tak" / "before 12 Dec" found in either
//   stats        mail in vs out per day, who you hear from / write to most,
//                unread count, how fast you usually reply
// Understands English, Hindi and Hinglish asks ("please share", "bhej dena",
// "batao", "कृपया").

const { findDue } = require("./dates");
const language = require("../friday/language");

const AUTOMATED = /(no-?reply|do-?not-?reply|notifications?@|mailer-daemon|postmaster|newsletter|digest|alerts?@|updates?@|marketing@|news@|info@|support@.*zendesk|calendar-notification|teams\.mail\.microsoft|sharepointonline|linkedin\.com|jira@|github\.com)/i;
// an auto-reply / out-of-office / bounce is never a reply you owe
const AUTO_REPLY = /^\s*(re:\s*)?(automatic reply|auto(matic)? response|auto-?reply|out of office|ooo\b|undeliverable|delivery (status notification|has failed)|read:)/i;
// a human telling you plainly that nothing is needed — never counted as owed
const NO_ACTION = /\b(no action (needed|required|requested|is needed)|fyi only|for your (information|reference|records)( only)?|no reply (needed|required|necessary)|please do not reply|do not (reply|respond)|just (an )?fyi|sharing for awareness)\b/i;
const ASKS = [
  /\?/, /\b(please|pls|plz|kindly|could you|can you|would you|will you|let me know|lmk|request you|need you to|awaiting your|await your|your (thoughts|feedback|input|approval|confirmation|response)|confirm|approve|share|send (me|us|across|over)|revert|get back)\b/i,
  /\b(bhej\w*|batao|bata do|bata dena|dedo|de dena|kar do|kar dena|karna hai|chahiye|confirm kar|dekh lena|dekh lo|share kar|revert kar|jaldi)\b/i,
  /(कृपया|बताएं|बताइए|भेजें|भेज दें|चाहिए|पुष्टि)/,
];

const stripQuoted = (body) => {
  const s = String(body || "").replace(/\r/g, "");
  const cut = s.search(/\n(From:|-----Original Message|_{8,}|On .{5,80} wrote:|Sent from my|>)/i);
  return (cut > 0 ? s.slice(0, cut) : s).trim();
};
const normSubject = (s) => String(s || "").replace(/^\s*((re|fw|fwd|aw|wg|sv)\s*(\[\d+\])?\s*:\s*)+/i, "").trim().toLowerCase();
const isAsk = (text) => ASKS.some((re) => re.test(text));
const hoursSince = (iso, now) => (now - new Date(iso)) / 3600000;

function meMatcher(me) {
  const emails = new Set((me.emails || []).map((e) => e.toLowerCase()).filter(Boolean));
  if (me.email) emails.add(String(me.email).toLowerCase());
  return (addr) => emails.has(String(addr || "").toLowerCase());
}

// The names a mail could greet you by: full name, first name, aliases, and the
// first part of your address (reese.lin@ -> "reese").
function myNames(me = {}, cacheMe) {
  const out = new Set();
  const add = (s) => { const v = String(s || "").toLowerCase().trim(); if (v.length >= 2) out.add(v); };
  for (const n of [me.name, ...(me.aliases || [])]) { add(n); add(String(n || "").split(/\s+/)[0]); }
  for (const e of [...(me.emails || []), me.email, cacheMe]) if (e) add(String(e).split("@")[0].split(/[._-]/)[0]);
  return [...out];
}

const GREETING = /^\s*(?:hi+|hello|hey|hiya|dear|namaste|namaskar|good\s+(?:morning|afternoon|evening))\b[\s,]*([^\n!:;.]*)/i;
const GROUP = /^(all|team|everyone|everybody|folks|guys|both|colleagues|friends|sir|madam|ma'?am|sir\/madam|there|you|team members)$/i;
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// Is this mail asking ME, or just copying me in? Returns { owe, why }.
//   owe: greeted by name / named with an ask / sent to me alone / flagged by me
//   not: cc'd only, a group greeting ("Hi team"), or greeting someone else
function addressing(last, text, { isMine, names, known }) {
  if (!known) return { owe: true, why: "unknown identity" }; // can't tell who you are: keep it visible
  if (last.flagged) return { owe: true, why: "flagged" };
  if (NO_ACTION.test(text)) return { owe: false, why: "marked no action needed" };
  // To/Cc split. Outlook's per-recipient Type is unreliable (it often comes back
  // 0, which used to default everyone to "To" — so a mail you were only cc'd on
  // looked as if it had been sent to you, and you were told you owed a reply).
  // The mail's own To/Cc header strings are authoritative, so prefer them and
  // fall back to the recipient types only when the strings aren't available
  // (e.g. a pasted mail, or an older cache).
  const meInHeader = (raw) => { const s = String(raw || "").toLowerCase(); return !!s && names.some((n) => n && String(n).length >= 3 && s.includes(String(n).toLowerCase())); };
  const headerCount = (raw) => String(raw || "").split(/[;,]/).map((x) => x.trim()).filter(Boolean).length;
  let inTo, toCount;
  if (last.toRaw != null || last.ccRaw != null) {
    const inToRaw = meInHeader(last.toRaw), inCcRaw = meInHeader(last.ccRaw);
    inTo = inToRaw || inCcRaw ? inToRaw : (last.to || []).some((r) => r.type === 1 && isMine(r.email));
    toCount = headerCount(last.toRaw) || (last.to || []).filter((r) => r.type === 1).length;
  } else {
    const toList = (last.to || []).filter((r) => r.type === 1);
    inTo = toList.some((r) => isMine(r.email));
    toCount = toList.length;
  }
  const nameRe = names.length ? new RegExp(`\\b(?:${names.map(esc).join("|")})\\b`, "i") : null;
  const firstLine = (String(text).split("\n").find((l) => l.trim()) || "").trim();
  const g = firstLine.match(GREETING);
  if (g) {
    // Only the salutation part: before the first comma, each name at most 3 words.
    // A group word ("team", "all") counts; otherwise a name must look like one
    // (capitalised, or non-Latin script) — "Hi, can you…" greets nobody.
    const greeted = g[1].split(",")[0].split(/\s*(?:&|\/|\band\b)\s*/i)
      .map((x) => x.trim().split(/\s+/).slice(0, 3).join(" "))
      .filter((x) => x && (GROUP.test(x.split(" ")[0]) || /^[A-Zऀ-ॿ]/.test(x)))
      .map((x) => (GROUP.test(x.split(" ")[0]) ? x.split(" ")[0] : x));
    if (nameRe && greeted.some((x) => nameRe.test(x))) return { owe: true, why: "greets you by name" };
    if (greeted.length && !greeted.every((x) => GROUP.test(x))) {
      // greets someone else; still yours if it names you with an ask further down
      if (nameRe && mentionedWithAsk(text, names)) return { owe: true, why: "asks you by name" };
      return { owe: false, why: `${inTo ? "" : "you're only in cc — "}addressed to ${greeted.join(", ")}` };
    }
  } else if (nameRe && new RegExp(`^(?:${names.map(esc).join("|")})\\s*[,:\\-–]`, "i").test(firstLine)) {
    return { owe: true, why: "opens with your name" };
  }
  if (nameRe && mentionedWithAsk(text, names)) return { owe: true, why: "asks you by name" };
  if (inTo && toCount === 1) return { owe: true, why: "sent to you alone" };
  if (!inTo) return { owe: false, why: "you're only in cc" };
  return { owe: false, why: "sent to a group" };
}

function mentionedWithAsk(text, names) {
  const n = names.map(esc).join("|");
  return new RegExp(`@(?:${n})\\b|\\b(?:${n})\\b[,:]?\\s+(?:can|could|would|will|please|pls|kindly|do|share|send|confirm|check|review)\\b|\\b(?:please|pls|kindly|request)\\b[^.?!\\n]{0,40}\\b(?:${n})\\b`, "i").test(text);
}

function threads(cache) {
  const map = new Map();
  for (const m of [...(cache.inbox || []), ...(cache.sent || [])]) {
    const k = m.conv || "s:" + normSubject(m.subject);
    if (!map.has(k)) map.set(k, []);
    map.get(k).push(m);
  }
  for (const list of map.values()) list.sort((a, b) => new Date(a.at) - new Date(b.at));
  return [...map.values()];
}

// analyze(cache, { me:{emails}, now, waitHours }) -> insights
function analyze(cache, { me = {}, now = new Date(), waitHours = Number(process.env.FRIDAY_WAIT_HOURS) || 24, replyDays = Number(process.env.FRIDAY_REPLY_DAYS) || 7, today } = {}) {
  if (!cache) return null;
  const isMine = meMatcher({ ...me, email: cache.me });
  const todayIso = today || `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  const needsReply = [], waitingOn = [], fyi = [];
  const names = myNames(me, cache.me);
  const known = !!(cache.me || (me.emails && me.emails.length) || me.email || names.length);
  for (const t of threads(cache)) {
    const last = t[t.length - 1];
    const text = stripQuoted(last.body);
    const lang = language.detect(`${last.subject}\n${text}`);
    const deadline = findDue(`${last.subject}\n${text}`, { today: todayIso });
    if (last.dir === "in") {
      if (AUTOMATED.test(last.from) || AUTO_REPLY.test(last.subject) || /unsubscribe|view (this|it) in (your )?browser/i.test(last.body)) continue;
      const toMe = !last.to.length || last.to.some((r) => r.type === 1 && isMine(r.email)) || !cache.me;
      const ask = isAsk(`${last.subject}\n${text}`);
      if (!(ask || last.flagged || last.importance === 2)) continue;
      const age = hoursSince(last.at, now);
      if (age > replyDays * 24 && !last.flagged && !(deadline && deadline >= todayIso)) continue; // stale: older than a week, nothing pending
      // You owe a reply only when the mail is FOR you — cc'd copies and group
      // mails addressed to someone else go to `fyi`, not into what you owe.
      const addr = last.to.length ? addressing(last, text, { isMine, names, known }) : { owe: true, why: "no recipients listed" };
      const item = { id: last.id, conv: last.conv, subject: last.subject, from: last.fromName || last.from, fromEmail: last.from, at: last.at, ageHours: Math.round(age), cc: !toMe, unread: last.unread, flagged: last.flagged, deadline, overdue: !!(deadline && deadline < todayIso), language: lang, preview: text.slice(0, 220), why: addr.why };
      if (!addr.owe) { fyi.push(item); continue; }
      const score = (deadline && deadline <= todayIso ? 50 : deadline ? 20 : 0) + (last.flagged ? 30 : 0) + (last.importance === 2 ? 20 : 0) + (toMe ? 10 : 0) + (ask ? 10 : 0) + Math.min(10, age / 12);
      needsReply.push({ ...item, score: Math.round(score) });
    } else {
      const age = hoursSince(last.at, now);
      if (age < waitHours || !isAsk(`${last.subject}\n${text}`)) continue;
      const people = last.to.filter((r) => r.type === 1 && !isMine(r.email));
      if (!people.length) continue;
      waitingOn.push({ id: last.id, conv: last.conv, subject: last.subject, who: people.map((r) => r.name || r.email).join(", "), whoEmails: people.map((r) => r.email), at: last.at, waitingDays: Math.floor(age / 24), deadline, overdue: !!(deadline && deadline < todayIso), language: lang, preview: text.slice(0, 220) });
    }
  }
  needsReply.sort((a, b) => b.score - a.score);
  waitingOn.sort((a, b) => (b.overdue - a.overdue) || b.waitingDays - a.waitingDays);
  fyi.sort((a, b) => new Date(b.at) - new Date(a.at));
  return { needsReply, waitingOn, fyi, stats: stats(cache, { isMine, now }), calendar: calendar(cache, now), syncedAt: cache.syncedAt, me: cache.me };
}

function stats(cache, { isMine, now, days = 14 }) {
  const dayKey = (iso) => { const d = new Date(iso); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
  const perDay = [];
  for (let i = days - 1; i >= 0; i--) { const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i); perDay.push({ day: dayKey(d.toISOString()), in: 0, out: 0 }); }
  const idx = new Map(perDay.map((p, i) => [p.day, i]));
  const from = new Map(), to = new Map();
  const bump = (map, key, name) => { if (!key) return; const v = map.get(key) || { name: name || key, email: key, count: 0 }; v.count++; map.set(key, v); };
  for (const m of cache.inbox || []) {
    const i = idx.get(dayKey(m.at)); if (i != null) perDay[i].in++;
    if (!AUTOMATED.test(m.from)) bump(from, m.from || m.fromName, m.fromName);
  }
  for (const m of cache.sent || []) {
    const i = idx.get(dayKey(m.at)); if (i != null) perDay[i].out++;
    for (const r of m.to) if (r.type === 1 && !isMine(r.email)) bump(to, r.email || r.name, r.name);
  }
  // reply speed: an incoming message followed by your message in the same thread
  const gaps = [];
  for (const t of threads(cache)) for (let i = 1; i < t.length; i++) if (t[i - 1].dir === "in" && t[i].dir === "out") gaps.push((new Date(t[i].at) - new Date(t[i - 1].at)) / 3600000);
  gaps.sort((a, b) => a - b);
  const top = (map) => [...map.values()].sort((a, b) => b.count - a.count).slice(0, 6);
  return {
    perDay, received: (cache.inbox || []).length, sent: (cache.sent || []).length,
    unread: (cache.inbox || []).filter((m) => m.unread).length,
    topFrom: top(from), topTo: top(to),
    medianReplyHours: gaps.length ? Math.round(gaps[Math.floor(gaps.length / 2)] * 10) / 10 : null,
  };
}

function calendar(cache, now) {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const tomorrow = new Date(today.getTime() + 86400000);
  const all = (cache.calendar || []).map((e) => ({ ...e, startD: new Date(e.start) })).sort((a, b) => a.startD - b.startD);
  const strip = ({ startD, ...e }) => e;
  return {
    today: all.filter((e) => e.startD >= today && e.startD < tomorrow).map(strip),
    upcoming: all.filter((e) => e.startD >= tomorrow).slice(0, 12).map(strip),
  };
}

// The text of one thread (oldest first) for triage / drafting, as plain lines.
function threadText(cache, conv, id) {
  const t = threads(cache).find((list) => list.some((m) => (conv && m.conv === conv) || m.id === id));
  if (!t) return "";
  return t.slice(-6).map((m) => `From: ${m.fromName || m.from}${m.dir === "out" ? " (me)" : ""}\nDate: ${m.at}\nSubject: ${m.subject}\n\n${stripQuoted(m.body)}`).join("\n\n---\n\n");
}

module.exports = { analyze, threads, threadText, stripQuoted, isAsk, normSubject, addressing, myNames, AUTOMATED };
