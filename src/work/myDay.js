// "My Day" board — one composed briefing from everything Friday already senses:
// today's calendar, due/overdue follow-ups, machine health, anything unusual
// (anomaly watch), and a recap of what you had on screen yesterday. Each section
// is OPTIONAL and the data is injected, so the composer is pure and testable, and
// the SAME module serves Friday (all sources) and Friday (the subset it has).

const localDate = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

// compose({ now, calendar, followups, health, anomalies, recap }) -> a board.
//   calendar : [{ title, start? }]
//   followups: a followupDigest.digest() object { overdue, today, soon, counts }
//   health   : a string or { ram, disk, battery, ... }
//   anomalies: [{ type, name?, app? }]
//   recap    : [string] (e.g. screenMemory previews from yesterday)
function compose({ now = () => new Date(), calendar = [], followups = null, health = null, anomalies = [], recap = [] } = {}) {
  const d = now();
  const hr = d.getHours();
  const greeting = hr < 12 ? "Good morning" : hr < 17 ? "Good afternoon" : "Good evening";
  const sections = [];

  if (calendar && calendar.length) {
    sections.push({ title: "Today", items: calendar.map((e) => `${e.start ? String(e.start).slice(11, 16).padEnd(6) : ""}${e.title || "(event)"}`.trim()) });
  }

  if (followups) {
    const f = followups;
    const top = [...(f.overdue || []), ...(f.today || [])].slice(0, 5).map((x) => `${x.what}${x.who ? ` — ${x.who}` : ""}${x.when === "overdue" ? " (overdue)" : ""}`);
    if (top.length) sections.push({ title: "Follow-ups", items: top });
    else {
      const c = f.counts || {};
      const bits = [c.overdue && `${c.overdue} overdue`, c.today && `${c.today} due today`, c.soon && `${c.soon} this week`].filter(Boolean);
      if (bits.length) sections.push({ title: "Follow-ups", items: [bits.join(", ")] });
    }
  }

  if (health) {
    const items = typeof health === "string" ? [health] : [Object.entries(health).filter(([, v]) => v != null).map(([k, v]) => `${k} ${v}`).join(" · ")].filter(Boolean);
    if (items.length && items[0]) sections.push({ title: "Machine", items });
  }

  if (anomalies && anomalies.length) {
    sections.push({ title: "Unusual", items: anomalies.slice(0, 3).map((a) => (a.type === "new_process" ? `new process: ${a.name}` : `new app: ${a.app || a.title}`)) });
  }

  if (recap && recap.length) sections.push({ title: "Yesterday", items: recap.slice(0, 3) });

  return { date: localDate(d), greeting, sections };
}

function render(board) {
  const L = [`${board.greeting} — ${board.date}`];
  if (!board.sections.length) { L.push("", "All clear — nothing needs you today. 🎉"); return L.join("\n"); }
  for (const s of board.sections) { L.push(`\n${s.title}:`); for (const it of s.items) L.push(`  • ${it}`); }
  return L.join("\n");
}

module.exports = { compose, render };
