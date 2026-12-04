// Your dashboard — one local page built around what's coming IN and going OUT:
//
//   top row    You owe · Owed to you · Mails to answer · Waiting on replies · Meetings today
//   left       YOU OWE      meeting actions + emails that need your reply (overdue first)
//   right      OWED TO YOU  what others owe you from meetings + mails you're waiting on
//   below      today's calendar · recent meetings · mail in vs out (14 days) · who you
//              hear from / write to most · habits Friday noticed
//
// Built only from local data (follow-ups, the Outlook cache, meeting records,
// habits). Self-contained HTML — no internet, no fonts or scripts from anywhere.
// Labels in English, Hindi or Hinglish (FRIDAY_LANG / "language hinglish").
// Served at http://127.0.0.1:4917/dashboard by `npm run island`, or written to
// <data>/dashboard.html by the "dashboard" command.

const records = require("./records");
const mailInsights = require("./mailInsights");
const language = require("../friday/language");

const L = {
  en: { moreMail: "more mails need a reply — say \"mail needs reply\" in Friday", title: "Friday — your day", iOwe: "You owe", owedToMe: "Owed to you", toAnswer: "Mails to answer", waiting: "Waiting on replies", meetings: "Meetings today", overdue: "overdue", due: "due", from: "from", waitingDays: "waiting {n}d", ago: "{n}h ago", today: "Today", upcoming: "Coming up", recent: "Recent meetings", mailFlow: "Mail in vs out — last 14 days", received: "Received", sent: "Sent", topFrom: "You hear most from", topTo: "You write most to", habits: "Habits Friday noticed", nothingOwe: "Nothing you owe right now.", nothingOwed: "Nobody owes you anything right now.", noCal: "No meetings.", noMail: "Mail not synced yet — say \"mail sync\" in Friday.", synced: "Mail synced", replySpeed: "you usually reply in ~{n}h", unread: "unread", unassigned: "No owner yet", newHabit: "say \"habits\" in Friday to approve", cc: "cc" },
  hi: { moreMail: "और मेल जवाब का इंतज़ार कर रहे हैं — Friday में \"mail needs reply\" लिखें", title: "Friday — आपका दिन", iOwe: "आपको करना है", owedToMe: "आपको मिलना है", toAnswer: "जवाब देने वाले मेल", waiting: "जवाब का इंतज़ार", meetings: "आज की मीटिंग", overdue: "देर हो गई", due: "तक", from: "से", waitingDays: "{n} दिन से इंतज़ार", ago: "{n} घंटे पहले", today: "आज", upcoming: "आगे", recent: "हाल की मीटिंग", mailFlow: "आए और भेजे मेल — पिछले 14 दिन", received: "आए", sent: "भेजे", topFrom: "सबसे ज़्यादा मेल इनसे आते हैं", topTo: "आप सबसे ज़्यादा इन्हें लिखते हैं", habits: "Friday ने ये आदतें देखीं", nothingOwe: "अभी आपको कुछ नहीं करना है।", nothingOwed: "अभी किसी पर आपका कुछ बाकी नहीं।", noCal: "कोई मीटिंग नहीं।", noMail: "मेल अभी सिंक नहीं हुए — Friday में \"mail sync\" लिखें।", synced: "मेल सिंक", replySpeed: "आप आमतौर पर ~{n} घंटे में जवाब देते हैं", unread: "बिना पढ़े", unassigned: "किसी को नहीं सौंपा", newHabit: "मंज़ूरी के लिए Friday में \"habits\" लिखें", cc: "cc" },
  hinglish: { moreMail: "aur mails reply ka wait kar rahe hain — Friday mein \"mail needs reply\" likho", title: "Friday — aapka din", iOwe: "Aapko karna hai", owedToMe: "Aapko milna hai", toAnswer: "Reply karne wale mails", waiting: "Reply ka wait", meetings: "Aaj ki meetings", overdue: "late ho gaya", due: "tak", from: "se", waitingDays: "{n} din se wait", ago: "{n}h pehle", today: "Aaj", upcoming: "Aage", recent: "Recent meetings", mailFlow: "Mail aaye vs bheje — last 14 din", received: "Aaye", sent: "Bheje", topFrom: "Sabse zyada mail inse", topTo: "Aap sabse zyada inko likhte ho", habits: "Friday ne ye habits notice ki", nothingOwe: "Abhi aapko kuch nahi karna.", nothingOwed: "Abhi kisi pe aapka kuch baaki nahi.", noCal: "Koi meeting nahi.", noMail: "Mail abhi sync nahi hue — Friday mein \"mail sync\" likho.", synced: "Mail sync", replySpeed: "aap usually ~{n}h mein reply karte ho", unread: "unread", unassigned: "Kisi ko assign nahi", newHabit: "approve karne ke liye Friday mein \"habits\" likho", cc: "cc" },
};

function build({ now = new Date(), cache, me } = {}) {
  const fu = records.listFollowUps({ status: "open", now: () => now });
  const mail = (() => {
    try {
      const c = cache === undefined ? require("./outlook").load() : cache;
      return c ? mailInsights.analyze(c, { me: me || require("../friday/profile").me(), now }) : null;
    } catch { return null; }
  })();
  let habits = [];
  try { habits = require("./habits").pending(); } catch {}
  const meetings = records.listRecords().filter((r) => r.kind === "meeting").slice(0, 5);
  const mine = fu.filter((f) => f.direction === "mine");
  const theirs = fu.filter((f) => f.direction === "theirs");
  const unassigned = fu.filter((f) => f.direction === "unassigned");
  return {
    now: now.toISOString(),
    kpi: {
      iOwe: mine.length, iOweOverdue: mine.filter((f) => f.when === "overdue").length,
      owedToMe: theirs.length, owedToMeOverdue: theirs.filter((f) => f.when === "overdue").length,
      toAnswer: mail ? mail.needsReply.length : null, waiting: mail ? mail.waitingOn.length : null,
      meetingsToday: mail ? mail.calendar.today.length : null,
    },
    mine, theirs, unassigned, mail, meetings, habits,
  };
}

const esc = (s) => String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const t = (lang, key, n) => String((L[lang] || L.en)[key] || L.en[key]).replace("{n}", n);
const time = (iso) => { const d = new Date(iso); return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`; };
const day = (iso) => String(iso || "").slice(0, 10);

function renderHtml(model, { lang = language.preference() === "auto" ? "en" : language.preference() } = {}) {
  const tt = (k, n) => esc(t(lang, k, n));
  const k = model.kpi;
  const kpi = (label, value, sub, tone) => `<div class="kpi ${tone || ""}"><div class="kv">${value == null ? "–" : value}</div><div class="kl">${label}</div>${sub ? `<div class="ks">${sub}</div>` : ""}</div>`;
  const dueTag = (f) => (f.due ? `<span class="tag ${f.when === "overdue" ? "bad" : f.when === "today" ? "warn" : ""}">${f.when === "overdue" ? tt("overdue") + " · " : ""}${esc(day(f.due))}</span>` : f.dueText ? `<span class="tag">${esc(f.dueText)}</span>` : "");

  const owe = [
    ...model.mine.map((f) => ({ sort: f.due || "9999", html: `<li><span class="ic">☐</span><div><div>${esc(f.what)}${f.who && f.kind !== "notify" ? ` <span class="muted">→ ${esc(f.who)}</span>` : ""}</div><div class="meta">${dueTag(f)}<span class="muted">${esc(f.sourceTitle || "")}</span> <span class="id">#${esc(f.id.slice(-6))}</span></div></div></li>` })),
    ...(model.mail ? model.mail.needsReply.slice(0, 10).map((m) => ({ sort: m.deadline || "9998", html: `<li><span class="ic">✉</span><div><div>${esc(m.subject)}</div><div class="meta">${m.deadline ? `<span class="tag ${m.overdue ? "bad" : ""}">${m.overdue ? tt("overdue") + " · " : ""}${esc(m.deadline)}</span>` : ""}<span class="muted">${tt("from")} ${esc(m.from)} · ${tt("ago", m.ageHours)}${m.cc ? " · " + tt("cc") : ""}</span></div></div></li>` })) : []),
  ].sort((a, b) => a.sort.localeCompare(b.sort));
  const owed = [
    ...model.theirs.map((f) => ({ sort: f.due || "9999", html: `<li><span class="ic">⏳</span><div><div><b>${esc(f.who || "?")}</b>: ${esc(f.what)}</div><div class="meta">${dueTag(f)}<span class="muted">${esc(f.sourceTitle || "")}</span> <span class="id">#${esc(f.id.slice(-6))}</span></div></div></li>` })),
    ...(model.mail ? model.mail.waitingOn.slice(0, 15).map((m) => ({ sort: m.deadline || "9998", html: `<li><span class="ic">↩</span><div><div><b>${esc(m.who)}</b>: ${esc(m.subject)}</div><div class="meta">${m.deadline ? `<span class="tag ${m.overdue ? "bad" : ""}">${esc(m.deadline)}</span>` : ""}<span class="tag ${m.waitingDays >= 3 ? "warn" : ""}">${tt("waitingDays", m.waitingDays)}</span></div></div></li>` })) : []),
  ].sort((a, b) => a.sort.localeCompare(b.sort));

  const cal = model.mail ? model.mail.calendar : null;
  const calList = (items) => (items.length ? `<ul class="cal">${items.map((e) => `<li><span class="time">${esc(time(e.start))}</span>${esc(e.subject)}${e.location ? ` <span class="muted">· ${esc(e.location)}</span>` : ""}</li>`).join("")}</ul>` : `<p class="muted">${tt("noCal")}</p>`);

  // mail in vs out — grouped bars, 14 days, one axis, hover per bar
  let chart = `<p class="muted">${tt("noMail")}</p>`;
  if (model.mail) {
    const pd = model.mail.stats.perDay;
    const W = 560, H = 160, padL = 28, padB = 22, max = Math.max(4, ...pd.flatMap((p) => [p.in, p.out]));
    const step = (W - padL) / pd.length, bw = Math.max(4, Math.min(14, step / 2 - 3));
    const y = (v) => H - padB - (v / max) * (H - padB - 8);
    const ticks = [0, Math.round(max / 2), max];
    const bar = (x, v, cls, label) => { const top = y(v), h = H - padB - top; return v ? `<path class="${cls}" d="M${x},${H - padB} V${top + Math.min(4, h)} q0,-4 4,-4 h${bw - 8} q4,0 4,4 V${H - padB} Z"><title>${esc(label)}</title></path>` : ""; };
    chart = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${tt("mailFlow")}">${ticks.map((v) => `<line class="grid" x1="${padL}" x2="${W}" y1="${y(v)}" y2="${y(v)}"/><text class="ax" x="${padL - 6}" y="${y(v) + 4}" text-anchor="end">${v}</text>`).join("")}${pd.map((p, i) => { const x = padL + i * step + (step - 2 * bw - 2) / 2; return bar(x, p.in, "s1", `${p.day}: ${t(lang, "received")} ${p.in}`) + bar(x + bw + 2, p.out, "s2", `${p.day}: ${t(lang, "sent")} ${p.out}`) + (i % 2 === 0 ? `<text class="ax" x="${x + bw}" y="${H - 6}" text-anchor="middle">${p.day.slice(8)}</text>` : ""); }).join("")}</svg>
      <div class="legend"><span><i class="sw s1"></i>${tt("received")} ${model.mail.stats.received}</span><span><i class="sw s2"></i>${tt("sent")} ${model.mail.stats.sent}</span><span class="muted">${model.mail.stats.unread} ${tt("unread")}${model.mail.stats.medianReplyHours != null ? " · " + tt("replySpeed", model.mail.stats.medianReplyHours) : ""}</span></div>`;
  }
  const people = (list) => (list && list.length ? `<ol class="people">${list.map((p) => `<li><span>${esc(p.name || p.email)}</span><span class="num">${p.count}</span></li>`).join("")}</ol>` : `<p class="muted">–</p>`);

  return `<!DOCTYPE html><html lang="${lang === "hi" ? "hi" : "en"}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${tt("title")}</title>
<style>
:root{--bg:#f9f9f9;--card:#ffffff;--ink:#191919;--ink2:#666666;--line:#e6e6e6;--s1:#257de0;--s2:#f47230;--bad:#dc3c3d;--warn:#fbb315;--good:#0aac23}
@media (prefers-color-scheme:dark){:root{--bg:#0b0b0b;--card:#191919;--ink:#efefef;--ink2:#9c9c9c;--line:#2c2c2c;--s1:#338ced;--s2:#e76624}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:14px/1.45 "Segoe UI",system-ui,sans-serif}
main{max-width:1180px;margin:0 auto;padding:24px}h1{font-size:20px;margin:0 0 4px}h2{font-size:13px;text-transform:uppercase;letter-spacing:.04em;color:var(--ink2);margin:0 0 10px}
.sub{color:var(--ink2);margin-bottom:18px}.grid5{display:grid;grid-template-columns:repeat(5,1fr);gap:12px;margin-bottom:16px}
.kpi,.card{background:var(--card);border:1px solid var(--line);border-radius:10px;padding:14px 16px}.kv{font-size:28px;font-weight:600}.kl{color:var(--ink2)}.ks{font-size:12px;color:var(--bad);margin-top:2px}
.kpi.alert{border-color:var(--bad)}.cols{display:grid;grid-template-columns:1fr 1fr;gap:16px;margin-bottom:16px}.cols3{display:grid;grid-template-columns:2fr 1fr 1fr;gap:16px;margin-bottom:16px}
ul.items{list-style:none;margin:0;padding:0}ul.items li{display:flex;gap:10px;padding:8px 0;border-top:1px solid var(--line)}ul.items li:first-child{border-top:0}
.ic{width:18px;color:var(--ink2);flex:none}.meta{font-size:12px;margin-top:2px;display:flex;gap:6px;flex-wrap:wrap;align-items:center}.muted{color:var(--ink2)}.id{color:var(--ink2);font-family:Consolas,monospace;font-size:11px}
.tag{font-size:11px;border:1px solid var(--line);border-radius:4px;padding:0 5px}.tag.bad{border-color:var(--bad);color:var(--bad)}.tag.warn{border-color:var(--warn)}
ul.cal{list-style:none;margin:0;padding:0}ul.cal li{padding:5px 0}.time{display:inline-block;width:52px;font-variant-numeric:tabular-nums;color:var(--ink2)}
svg{width:100%;height:auto}.grid{stroke:var(--line)}.ax{fill:var(--ink2);font-size:10px}.s1{fill:var(--s1)}.s2{fill:var(--s2)}path.s1:hover,path.s2:hover{opacity:.75}
.legend{display:flex;gap:16px;flex-wrap:wrap;font-size:12px;margin-top:6px}.sw{display:inline-block;width:10px;height:10px;border-radius:2px;margin-right:5px;vertical-align:-1px}.sw.s1{background:var(--s1)}.sw.s2{background:var(--s2)}
ol.people{margin:0;padding-left:18px}ol.people li{padding:3px 0}ol.people li span.num{float:right;color:var(--ink2);font-variant-numeric:tabular-nums}
.meeting{padding:8px 0;border-top:1px solid var(--line)}.meeting:first-child{border-top:0}.meeting p{margin:2px 0 0;color:var(--ink2)}
@media (max-width:900px){.grid5{grid-template-columns:repeat(2,1fr)}.cols,.cols3{grid-template-columns:1fr}}
</style></head><body><main>
<h1>${tt("title")}</h1><div class="sub">${esc(new Date(model.now).toLocaleString())}${model.mail ? ` · ${tt("synced")} ${esc(new Date(model.mail.syncedAt).toLocaleString())}` : ""}</div>
<section class="grid5">
${kpi(tt("iOwe"), k.iOwe, k.iOweOverdue ? `${k.iOweOverdue} ${tt("overdue")}` : "", k.iOweOverdue ? "alert" : "")}
${kpi(tt("owedToMe"), k.owedToMe, k.owedToMeOverdue ? `${k.owedToMeOverdue} ${tt("overdue")}` : "", "")}
${kpi(tt("toAnswer"), k.toAnswer)}${kpi(tt("waiting"), k.waiting)}${kpi(tt("meetings"), k.meetingsToday)}
</section>
<section class="cols">
<div class="card"><h2>${tt("iOwe")}</h2>${owe.length ? `<ul class="items">${owe.map((x) => x.html).join("")}</ul>` : `<p class="muted">${tt("nothingOwe")}</p>`}${model.mail && model.mail.needsReply.length > 10 ? `<p class="muted">+${model.mail.needsReply.length - 10} ${tt("moreMail")}</p>` : ""}
${model.unassigned.length ? `<h2 style="margin-top:14px">${tt("unassigned")}</h2><ul class="items">${model.unassigned.map((f) => `<li><span class="ic">?</span><div>${esc(f.what)}<div class="meta"><span class="muted">${esc(f.sourceTitle)}</span> <span class="id">#${esc(f.id.slice(-6))}</span></div></div></li>`).join("")}</ul>` : ""}</div>
<div class="card"><h2>${tt("owedToMe")}</h2>${owed.length ? `<ul class="items">${owed.map((x) => x.html).join("")}</ul>` : `<p class="muted">${tt("nothingOwed")}</p>`}</div>
</section>
<section class="cols3">
<div class="card"><h2>${tt("mailFlow")}</h2>${chart}</div>
<div class="card"><h2>${tt("topFrom")}</h2>${people(model.mail && model.mail.stats.topFrom)}</div>
<div class="card"><h2>${tt("topTo")}</h2>${people(model.mail && model.mail.stats.topTo)}</div>
</section>
<section class="cols">
<div class="card"><h2>${tt("today")}</h2>${cal ? calList(cal.today) : `<p class="muted">${tt("noMail")}</p>`}${cal && cal.upcoming.length ? `<h2 style="margin-top:14px">${tt("upcoming")}</h2><ul class="cal">${cal.upcoming.map((e) => `<li><span class="time">${esc(day(e.start).slice(5))}</span>${esc(e.subject)}</li>`).join("")}</ul>` : ""}</div>
<div class="card"><h2>${tt("recent")}</h2>${model.meetings.length ? model.meetings.map((m) => `<div class="meeting"><b>${esc(m.title)}</b> <span class="muted">· ${esc(m.date)}</span><p>${esc(String(m.summary || "").slice(0, 260))}</p></div>`).join("") : `<p class="muted">–</p>`}
${model.habits.length ? `<h2 style="margin-top:14px">${tt("habits")}</h2><ul class="items">${model.habits.map((h) => `<li><span class="ic">✦</span><div>${esc(require("./habits").describe(h))}<div class="meta muted">${tt("newHabit")}</div></div></li>`).join("")}</ul>` : ""}</div>
</section>
</main></body></html>`;
}

function writeFile({ lang } = {}) {
  const file = require("../friday/paths").dataPath("dashboard.html");
  require("fs").writeFileSync(file, renderHtml(build(), lang ? { lang } : {}));
  return file;
}

module.exports = { build, renderHtml, writeFile, LABELS: L };
