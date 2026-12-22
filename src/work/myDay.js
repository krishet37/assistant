// "My Day" board — the morning brief: one composed view of what needs you today.
//
//   Focus            the top 3 things to do first, across everything below
//   Today            today's meetings in LOCAL time — cancelled dropped, ones
//                    already over not shown as upcoming, all-day labelled
//   You owe          your overdue / due-today follow-ups (+N more)
//   Chase            people who owe you (overdue / due today, or mail unanswered 3+ days)
//   Mails to answer  mails that are FOR you (cc'd copies never count), ranked
//   Machine · Unusual · Yesterday (screens from yesterday only)
//
// Every source is optional and injected, so the composer is pure and testable,
// and the SAME module serves Friday (all sources) and Friday (the subset it
// has). FYI items between other people never appear. If mail is expected but
// not synced, the brief says so rather than claiming "all clear".

const localDate = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const hhmm = (d) => `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
const MAX = 5;
const CANCELLED = /^\s*(cancel+ed|canceled)\s*:/i;

// Calendar -> today's remaining events, in local time.
function todaysEvents(calendar, now) {
  const today = localDate(now);
  const out = [];
  for (const e of calendar || []) {
    const title = e.subject || e.title || "(event)";
    if (CANCELLED.test(title) || e.cancelled) continue;
    const start = new Date(e.start);
    if (isNaN(start)) continue;
    const end = e.end ? new Date(e.end) : new Date(start.getTime() + 30 * 60000);
    const allDay = !!e.allDay || (start.getHours() === 0 && start.getMinutes() === 0 && end - start >= 86400000 - 60000);
    const onToday = allDay ? localDate(start) <= today && localDate(new Date(end.getTime() - 1)) >= today : localDate(start) === today;
    if (!onToday) continue;
    if (!allDay && end <= now) continue; // already over
    out.push({ title, start, end, allDay, location: e.location || "", now: !allDay && start <= now && end > now });
  }
  return out.sort((a, b) => (a.allDay === b.allDay ? a.start - b.start : a.allDay ? -1 : 1));
}

const more = (arr, n = MAX) => (arr.length > n ? [`+${arr.length - n} more`] : []);
const dueLabel = (iso, today) => (!iso ? "" : String(iso).slice(0, 10) === today ? "due today" : String(iso).slice(0, 10) < today ? `overdue since ${String(iso).slice(0, 10)}` : `due ${String(iso).slice(0, 10)}`);

// compose({ now, calendar, followups, mail, mailExpected, health, anomalies, recap }) -> a board.
//   calendar : [{ subject|title, start, end?, location?, allDay? }]  (Outlook cache shape)
//   followups: a followupDigest.digest() object
//   mail     : a mailInsights.analyze() result (or null)
//   recap    : [string] or [{ at, preview }] (screenMemory.timeline)
function compose({ now = () => new Date(), calendar = [], followups = null, mail = null, mailExpected = false, health = null, anomalies = [], recap = [], series = [] } = {}) {
  const d = now();
  const today = localDate(d);
  const hr = d.getHours();
  const greeting = hr < 12 ? "Good morning" : hr < 17 ? "Good afternoon" : "Good evening";
  const sections = [];
  const focus = []; // { score, text, src }

  // meetings
  const events = todaysEvents(calendar, d);
  if (events.length) {
    sections.push({ title: "Today", items: events.map((e) => `${e.allDay ? "all day" : hhmm(e.start)}  ${e.title}${e.location ? ` · ${e.location}` : ""}${e.now ? " (now)" : ""}`) });
    const next = events.find((e) => !e.allDay);
    if (next) focus.push({ score: 70, text: `${next.now ? "Now" : `At ${hhmm(next.start)}`}: ${next.title}`, src: "calendar" });
  }

  // follow-ups: what you owe vs who to chase (legacy items without a direction are yours)
  if (followups) {
    const f = followups;
    const hot = [...(f.overdue || []), ...(f.today || [])];
    const dirOf = (x) => x.direction || "mine";
    const mine = hot.filter((x) => dirOf(x) === "mine");
    const chase = hot.filter((x) => dirOf(x) === "theirs");
    if (mine.length) {
      sections.push({ title: "You owe", items: [...mine.slice(0, MAX).map((x) => `${x.what}${x.who ? ` → ${x.who}` : ""}${x.when === "overdue" ? " (overdue)" : " (today)"}`), ...more(mine)] });
      mine.forEach((x) => focus.push({ score: x.when === "overdue" ? 100 : 80, text: `${x.what}${x.who ? ` → ${x.who}` : ""}${x.when === "overdue" ? " (overdue)" : " (today)"}`, src: "followups" }));
    }
    const chaseItems = chase.map((x) => `Chase ${x.who || "them"}: ${x.what}${x.when === "overdue" ? " (overdue)" : " (today)"}`);
    const waitingLong = mail && mail.waitingOn ? mail.waitingOn.filter((m) => m.waitingDays >= 3 || m.overdue) : [];
    const chaseAll = [...chaseItems, ...waitingLong.map((m) => `Chase ${m.who}: reply on "${m.subject}" (waiting ${m.waitingDays}d)`)];
    if (chaseAll.length) {
      sections.push({ title: "Chase", items: [...chaseAll.slice(0, MAX), ...more(chaseAll)] });
      chase.filter((x) => x.when === "overdue").forEach((x) => focus.push({ score: 40, text: `Chase ${x.who || "them"}: ${x.what}`, src: "chase" }));
    }
    if (!mine.length && !chaseAll.length) {
      const c = f.counts || {};
      const bits = [c.overdue && `${c.overdue} overdue`, c.today && `${c.today} due today`, c.soon && `${c.soon} this week`].filter(Boolean);
      if (bits.length) sections.push({ title: "Follow-ups", items: [bits.join(", ")] });
    }
  }

  // recurring items that keep reappearing across a series of meetings, still open
  if (series && series.length) {
    const items = [];
    for (const s of series) {
      for (const c of s.carryover || []) {
        items.push(`${c.what}${c.owner ? ` [${c.owner}]` : ""} — open across ${c.times} “${s.title}”${c.slipped ? ` (due slipped ${c.dueFrom} → ${c.dueTo})` : ""}`);
      }
    }
    if (items.length) {
      sections.push({ title: "Slipping", items: [...items.slice(0, MAX), ...more(items)] });
      const slipped = series.reduce((n, s) => n + (s.slipped ? s.slipped.length : 0), 0);
      if (slipped) focus.push({ score: 65, text: `${slipped} recurring item${slipped === 1 ? "" : "s"} slipping across meetings`, src: "series" });
    }
  }

  // mail
  if (mail && mail.needsReply) {
    const list = mail.needsReply;
    if (list.length) {
      sections.push({ title: "Mails to answer", items: [...list.slice(0, MAX).map((m) => `${m.from} — ${m.subject}${m.deadline ? ` (${dueLabel(m.deadline, today)})` : ""}`), ...more(list)] });
      list.forEach((m, i) => {
        const urgent = m.deadline && String(m.deadline).slice(0, 10) <= today;
        focus.push({ score: urgent ? 90 : 50 - i, text: `Reply to ${m.from}: ${m.subject}${m.deadline ? ` (${dueLabel(m.deadline, today)})` : ""}`, src: "mail" });
      });
    }
  } else if (!mail && mailExpected) {
    sections.push({ title: "Mail", items: ["Mail not synced — say \"mail sync\" to see what needs a reply."] });
  }

  if (health) {
    const items = typeof health === "string" ? [health] : [Object.entries(health).filter(([, v]) => v != null).map(([k, v]) => `${k} ${v}`).join(" · ")].filter(Boolean);
    if (items.length && items[0]) sections.push({ title: "Machine", items });
  }

  if (anomalies && anomalies.length) {
    sections.push({ title: "Unusual", items: anomalies.slice(0, 3).map((a) => (a.type === "new_process" ? `new process: ${a.name}` : `new app: ${a.app || a.title}`)) });
  }

  // yesterday's screens only (plain strings are taken as already filtered)
  if (recap && recap.length) {
    const y = new Date(d.getFullYear(), d.getMonth(), d.getDate() - 1);
    const yIso = localDate(y);
    const items = recap
      .filter((r) => typeof r === "string" || (r && r.at != null && localDate(new Date(r.at)) === yIso))
      .map((r) => (typeof r === "string" ? r : r.preview || r.text || ""))
      .filter(Boolean);
    if (items.length) sections.push({ title: "Yesterday", items: items.slice(0, 3) });
  }

  // Focus: the top 3 to do first — only worth a section when 2+ sources compete
  const srcs = new Set(focus.map((x) => x.src));
  if (focus.length >= 2 && srcs.size >= 2) {
    const top = focus.sort((a, b) => b.score - a.score).slice(0, 3).map((x) => x.text);
    sections.unshift({ title: "Focus", items: top });
  }

  return { date: today, greeting, sections };
}

function render(board) {
  const L = [`${board.greeting} — ${board.date}`];
  if (!board.sections.length) { L.push("", "All clear — nothing needs you today. 🎉"); return L.join("\n"); }
  for (const s of board.sections) {
    L.push(`\n${s.title}:`);
    s.items.forEach((it, i) => L.push(s.title === "Focus" ? `  ${i + 1}. ${it}` : `  • ${it}`));
  }
  return L.join("\n");
}

module.exports = { compose, render, todaysEvents };
