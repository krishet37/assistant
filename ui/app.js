// Friday — the window. Talks to the app only through window.friday (preload).
// All text is inserted with textContent (never innerHTML), so mail subjects,
// transcripts and file contents can't inject markup.
"use strict";
const F = window.friday;

// ── labels (the app itself is always in English; your language setting
//    controls what Friday WRITES: summaries, replies, drafts) ──────────────
const T = {
  en: {
    "nav.home": "Today", "nav.priorities": "Priorities", "nav.meetings": "Meetings", "nav.ledger": "Ledger", "nav.timeline": "Timeline", "nav.mail": "Mail", "nav.files": "Files", "nav.habits": "Habits", "nav.settings": "Settings",
    "empty.priorities": "Nothing open — you're all caught up. 🎉", "prio.intro": "Your top {n}, ranked by urgency, who it's for and which project. Start at the top.",
    "mic.speak": "Speak", "mic.record": "Record meeting", "mic.stop": "Stop", "mic.listening": "Listening for your command…", "mic.recording": "Recording", "mic.heardNothing": "Didn't catch that.",
    "cmd.run": "Ask", "cmd.ph": "Ask Friday, or type a command — e.g. waiting on Morgan for the invoice by Friday",
    "approve.title": "Friday wants to", "approve.no": "Don't allow", "approve.yes": "Allow",
    "greet.morning": "Good morning", "greet.afternoon": "Good afternoon", "greet.evening": "Good evening",
    "dena": "You owe", "dena.gloss": "what you have to do", "lena": "Owed to you", "lena.gloss": "what others have to do for you", "late": "late", "noowner": "No owner yet:",
    "empty.dena": "Nothing you owe. Record or import a meeting and your action items land here.", "empty.lena": "Nobody owes you anything right now.",
    "done": "Done", "chase": "Chase", "reopen": "Reopen", "today": "Today", "nomeet": "No meetings on your calendar today.", "record": "Record",
    "needreply": "Waiting on your reply", "waiting": "You're waiting on", "sync": "Sync mail", "synced": "synced", "draftreply": "Draft reply", "track": "Track",
    "nomail": "Mail isn't synced yet. Friday reads classic Outlook on this PC — nothing leaves it.", "allclear": "No mail is waiting on you.",
    "noticed": "Friday noticed a habit", "allow": "Yes, offer it", "no": "No", "interrupted": "A recording was interrupted — its transcript is saved.", "summarise": "Summarise it",
    "m.record": "Record a meeting", "m.import": "Import MoM, tracker or transcript", "m.paste": "Paste MoM or transcript", "m.none": "No meetings in this dashboard yet. Record one, or import the transcript Teams or Zoom saves (.vtt / .docx).",
    "m.youowe": "You owe", "m.owedtoyou": "Owed to you", "m.others": "Between others", "m.unassigned": "No owner yet", "m.decisions": "Decisions", "m.risks": "Risks / blockers", "m.inform": "Who to tell",
    "m.drafts": "Draft messages to tell them", "m.recap": "Email the recap", "m.cal": "Add dates to calendar", "m.transcript": "Open transcript", "m.offer": "You usually do this after these meetings:", "m.doit": "Do it now",
    "tile.add": "Add to ledger", "tile.msgs": "Messages to send", "l.add": "Add", "l.iowe": "I owe them", "l.theyowe": "They owe me", "l.who": "Who", "l.what": "What", "l.by": "By when", "l.byph": "Friday, kal, 12 Dec…", "l.open": "Open", "l.closed": "Closed",
    "mail.sync": "Sync mail", "mail.flow": "Mail in and out, last 14 days", "mail.in": "received", "mail.out": "sent", "mail.reply": "you usually reply in about {n} hours", "mail.from": "You hear most from", "mail.to": "You write most to",
    "f.choose": "Choose a file", "f.replace": "Find and replace", "f.find": "Find", "f.with": "Replace with", "f.all": "Every match", "f.preview": "Preview change", "f.apply": "Apply change", "f.keep": "Keep a copy of the original",
    "f.append": "Add text at the end", "f.open": "Open in its app", "f.delete": "Delete file", "f.backups": "Copies of originals", "f.restore": "Restore", "f.delcopy": "Delete copy", "f.none": "No copies yet. Friday makes one before every change.",
    "h.intro": "Friday watches what you do after meetings. When something repeats, it asks whether to offer it next time — and still asks before doing it.", "h.none": "No habits yet. Friday needs to see the same thing after at least three meetings.", "h.stop": "Stop offering",
    "s.you": "You", "s.name": "Your name", "s.emails": "Your email addresses", "s.lang": "Language for summaries, replies and drafts", "s.model": "AI model", "s.save": "Save", "s.saved": "Saved",
    "s.ollamaOff": "Ollama isn't running. Install it from ollama.com, then run: ollama pull qwen3:8b", "s.keys": "Hotkeys", "s.data": "Everything Friday keeps is in its data folder on this PC.",
    "copy": "Copy", "save.draft": "Save to Outlook drafts", "cancel": "Cancel", "close": "Close", "working": "Working…", "generate": "Write the draft", "intent": "What do you want to say? (optional)",
  },
};
let lang = "en";
const t = (k, n) => String(T.en[k] || k).replace("{n}", n);

// ── tiny DOM helpers (text only) ─────────────────────────────────────────
function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === "class") el.className = v;
    else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "text") el.textContent = v;
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const kid of kids.flat()) if (kid != null && kid !== false) el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  return el;
}
const $ = (s) => document.querySelector(s);
const view = $("#view");
const toast = (msg) => { const el = $("#toast"); el.textContent = msg; el.classList.add("show"); clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.remove("show"), 4200); };
const fmtDate = (iso) => { if (!iso) return ""; const d = new Date(String(iso).length === 10 ? iso + "T00:00:00" : iso); return d.toLocaleDateString("en-IN", { day: "numeric", month: "short" }); };
// The timeline as Taylor's team writes it: Immediate, Ongoing, 08 Dec, 14–15 Dec, Done…
function tl(f) {
  const k = f.timelineKind;
  if (k === "ongoing") return "Ongoing";
  if (k === "immediate") return "Immediate";
  if (k === "done") return "Done";
  if (k === "range" && f.timeline) return f.timeline;
  if (f.due) return fmtDate(f.due);
  return f.timeline || "No timeline";
}
const tlClass = (f) => "when" + (f.when === "overdue" && f.timelineKind !== "ongoing" ? " is-late" : f.timelineKind === "immediate" ? " is-now" : "");
// shorten at a word boundary, with an ellipsis
const clip = (text, n) => { const x = String(text || ""); if (x.length <= n) return x; const cut = x.slice(0, n); return cut.slice(0, Math.max(cut.lastIndexOf(" "), n * 0.6)).replace(/[\s,;:–-]+$/, "") + "…"; };
const ago = (hours) => (hours < 24 ? `${Math.max(1, Math.round(hours))}h` : `${Math.round(hours / 24)}d`);
const fmtTime = (iso) => new Date(iso).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: false });

async function call(method, ...args) {
  try { return await F.call(method, ...args); }
  catch (e) { toast(String(e.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, "")); throw e; }
}
// run an action on a button: show a spinner, restore after
async function busy(btn, fn) {
  const old = [...btn.childNodes]; btn.disabled = true; btn.replaceChildren(h("span", { class: "busy" }), " ", t("working"));
  try { return await fn(); } finally { btn.disabled = false; btn.replaceChildren(...old); }
}

// ── navigation ───────────────────────────────────────────────────────────
let current = "home";
const views = { home: renderHome, priorities: renderPriorities, timeline: renderTimeline, meetings: renderMeetings, ledger: renderLedger, mail: renderMail, files: renderFiles, habits: renderHabits, settings: renderSettings };
function go(name, opts) {
  if (name !== current) $("#convo").classList.remove("open");
  current = name;
  document.querySelectorAll(".rail button[data-view]").forEach((b) => b.setAttribute("aria-current", b.dataset.view === name ? "page" : "false"));
  setTitle(t("nav." + (name === "home" ? "home" : name)), ["meetings", "ledger", "mail", "timeline", "priorities"].includes(name) ? wsName() : "");
  view.replaceChildren();
  Promise.resolve(views[name](opts)).catch(() => {});
}
function setTitle(main, sub) { $("#title").firstChild.textContent = main; $("#subtitle").textContent = sub || ""; }
document.querySelectorAll(".rail button[data-view]").forEach((b) => b.addEventListener("click", () => go(b.dataset.view)));

function applyLabels() {
  document.documentElement.lang = lang === "hi" ? "hi" : "en";
  document.querySelectorAll("[data-t]").forEach((el) => { el.textContent = t(el.dataset.t); });
  $("#cmdInput").placeholder = t("cmd.ph");
}

// ── priorities: one ranked "do first" list ───────────────────────────────
async function renderPriorities() {
  const r = await call("priorities");
  setTitle(t("nav.priorities"), r.workspace.name);
  if (!r.items.length) { view.append(h("div", { class: "empty", text: t("empty.priorities") })); return; }
  view.append(h("p", { class: "summary" }, t("prio.intro", r.items.length)));
  const list = h("ul", { class: "rows prio" });
  r.items.forEach((f, i) => list.append(h("li", { class: "prio-row", style: "display:flex;align-items:flex-start;gap:.5em" },
    h("span", { class: "rank", style: "flex:none;display:inline-flex;align-items:center;justify-content:center;min-width:1.7em;height:1.7em;border-radius:50%;background:var(--accent,#2b6);color:#fff;font-weight:600;font-size:.78em", text: String(i + 1) }),
    h("div", { class: "what", style: "flex:1" }, h("div", { text: f.what }),
      h("div", { class: "meta" },
        f.who ? h("span", { class: "who", text: f.direction === "theirs" ? `from ${f.who}` : `→ ${f.who}` }) : null,
        h("span", { class: tlClass(f), text: (f.when === "overdue" && f.timelineKind !== "ongoing" ? t("late") + ", " : "") + tl(f) }),
        h("span", { class: "why", style: "opacity:.7;font-style:italic", text: f.why }))),
    h("div", { class: "acts" },
      f.direction === "theirs" ? h("button", { class: "btn small", onclick: (e) => chase(f, e.currentTarget), text: t("chase") }) : null,
      h("button", { class: "btn small", onclick: async () => { await call("done", f.id); toastUndo(`${t("done")}: ${f.what}`, async () => { await call("reopen", f.id); refresh(); }); refresh(); }, text: t("done") })))));
  view.append(list);
}

// ── home: the ledger ─────────────────────────────────────────────────────
function itemRow(f, side) {
  const late = f.when === "overdue";
  return h("li", {},
    h("div", { class: "what", text: f.what }),
    h("div", { class: "meta" },
      f.who && side === "dena" && f.kind !== "notify" ? h("span", {}, "→ ", h("span", { class: "who", text: f.who })) : null,
      f.who && side === "lena" ? h("span", { class: "who", text: f.who }) : null,
      h("span", { class: tlClass(f), text: (late && f.timelineKind !== "ongoing" ? t("late") + ", " : "") + tl(f) }),
      f.with ? h("span", { text: `with ${f.with}` }) : null,
      f.sourceTitle && f.sourceTitle !== f.what && (f.source === "meeting" || f.source === "tracker") ? h("span", { text: f.sourceTitle }) : null,
      f.note ? h("span", { class: "note", text: clip(f.note.split("\n")[0], 140) }) : null),
    h("div", { class: "acts" },
      side === "lena" ? h("button", { class: "btn small", onclick: (e) => chase(f, e.currentTarget), text: t("chase") }) : null,
      h("button", { class: "btn small", onclick: async () => { await call("done", f.id); toastUndo(`${t("done")}: ${f.what}`, async () => { await call("reopen", f.id); refresh(); }); refresh(); }, text: t("done") })));
}

async function renderHome() {
  const [home, st] = await Promise.all([call("home"), call("state")]);
  const name = st.me.name ? st.me.name.split(" ")[0] : "";
  setTitle(`${t("greet." + home.greeting)}${name ? ", " + name : ""}`, `${home.workspace.name} — ${new Date().toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long" })}`);
  const s = home.stats;
  const parts = [];
  if (home.ledgerCorrupt) view.append(h("div", { class: "notice", style: "border-color:var(--live);background:var(--live-soft)" },
    h("div", {}, h("b", { text: "Your ledger couldn't be read. " }), "A copy of the unreadable file was saved. Restore a recent backup (Settings → Backups & updates), then reopen Friday."),
    home.ledgerCorrupt.backup ? h("div", { class: "muted small", text: home.ledgerCorrupt.backup }) : null,
    h("div", { class: "row" },
      F.showInFolder && home.ledgerCorrupt.backup ? h("button", { class: "btn small", onclick: () => F.showInFolder(home.ledgerCorrupt.backup), text: "Show the saved copy" }) : null,
      h("button", { class: "btn small", onclick: async () => { await call("dismissCorruptionNotice"); refresh(); }, text: "Dismiss" }))));
  if (!st.me.configured) view.append(h("div", { class: "notice" }, h("div", { text: "Friday doesn't know your name yet, so it can't tell what you owe from what others owe you — everything lands in “Between others”." }),
    h("div", { class: "row" }, h("button", { class: "btn small primary", onclick: () => go("settings"), text: "Set your name in Settings" }))));
  view.append(h("p", { class: "summary" }, ...sentence(s, home)));

  const toCheck = await call("unconfirmed").catch(() => ({ items: [] }));
  if (toCheck.items.length) {
    const rows = toCheck.items.slice(0, 6).map((f) =>
      h("li", { style: "display:flex;gap:.5em;align-items:flex-start" },
        h("div", { class: "what", style: "flex:1" },
          h("div", { text: f.what }),
          h("div", { class: "meta" }, h("span", { style: "opacity:.7;font-style:italic", text: f.confirm.join("; ") }))),
        h("div", { class: "acts" },
          h("button", { class: "btn small primary", onclick: async () => { await call("confirm", f.id); toast("confirmed ✓"); refresh(); }, text: "Confirm" }),
          h("button", { class: "btn small", onclick: () => quickFixDialog(f), text: "Fix" }))));
    if (toCheck.items.length > 6) rows.push(h("li", {}, h("button", { class: "btn ghost small", onclick: () => go("ledger"), text: `+${toCheck.items.length - 6} more` })));
    view.append(h("div", { class: "notice" },
      h("div", {}, h("b", { text: `${toCheck.items.length} to check: ` }), "I wasn't sure about these — confirm them, or fix them in the Ledger."),
      h("ul", { class: "rows" }, ...rows)));
  }

  if (home.interrupted.length) view.append(h("div", { class: "notice" }, h("div", { text: t("interrupted") }),
    h("div", { class: "row" }, ...home.interrupted.slice(0, 2).map((r) => h("button", { class: "btn small", onclick: (e) => busy(e.currentTarget, async () => { const x = await call("analyzeRecording", r.id); go("meetings", { select: x.recordId }); }), text: `${t("summarise")}: ${r.title}` })))));
  for (const hb of home.habits) view.append(h("div", { class: "notice" }, h("div", {}, h("b", { text: t("noticed") + ": " }), hb.text),
    h("div", { class: "row" }, h("button", { class: "btn small primary", onclick: async () => { await call("decideHabit", hb.id, true); refresh(); }, text: t("allow") }), h("button", { class: "btn small", onclick: async () => { await call("decideHabit", hb.id, false); refresh(); }, text: t("no") }))));

  const side = (key, items, count, lateCount) => h("section", { class: `side ${key}`, "aria-label": t(key) },
    h("header", {}, h("span", { class: "count", text: String(count) }), h("div", {}, h("div", { class: "name", text: t(key) }), h("div", { class: "gloss", text: t(key + ".gloss") })),
      lateCount ? h("span", { class: "late", text: `${lateCount} ${t("late")}` }) : null),
    items.length ? h("ul", { class: "rows" }, ...items.slice(0, 12).map((f) => itemRow(f, key))) : h("div", { class: "empty", text: t("empty." + key) }),
    items.length > 12 ? h("button", { class: "btn ghost small", onclick: () => go("ledger"), text: `+${items.length - 12}` }) : null);
  const ledger = h("div", { class: "ledger" },
    side("dena", home.dena, s.iOwe, s.iOweOverdue), h("div", { class: "spine", "aria-hidden": "true" }), side("lena", home.lena, s.owedToMe, s.owedToMeOverdue),
    home.unassigned.length ? h("div", { class: "noowner" }, h("span", { text: t("noowner") }), ...home.unassigned.slice(0, 6).map((f) => h("span", { class: "chip", text: f.what }))) : null);

  const right = h("div", {});
  const cal = home.mail && home.mail.calendar ? home.mail.calendar.today : [];
  const now = Date.now();
  right.append(h("section", { class: "panel" }, h("h2", {}, t("today")),
    cal.length ? h("ul", { class: "day" }, ...cal.map((ev) => h("li", { class: new Date(ev.end || ev.start).getTime() < now ? "past" : "" },
      h("span", { class: "t", text: fmtTime(ev.start) }), h("span", { class: "s", text: ev.subject }),
      new Date(ev.end || ev.start).getTime() >= now ? h("span", { style: "display:flex;gap:4px" }, h("button", { class: "btn small", onclick: () => openBrief(ev), text: "Brief" }), h("button", { class: "btn small", title: t("m.record"), onclick: async () => { pendingBrief = (await call("brief", ev)).text; startMeeting(ev.subject); }, text: t("record") })) : h("span")))) : h("div", { class: "empty", text: home.mail ? t("nomeet") : t("nomail") })));
  const mailPanel = h("section", { class: "panel" }, h("h2", {}, t("needreply"), home.mail ? h("span", { class: "right", text: `${t("synced")} ${fmtTime(home.mail.syncedAt)}` }) : null));
  if (!home.mail) mailPanel.append(h("div", { class: "empty" }, t("nomail"), h("br"), h("button", { class: "btn primary", onclick: (e) => syncMail(e.currentTarget), text: t("sync") })));
  else if (!home.mail.needsReply.length) mailPanel.append(h("div", { class: "empty", text: t("allclear") }));
  else mailPanel.append(h("ul", { class: "mails" }, ...home.mail.needsReply.map((m) => h("li", {}, h("span", { class: "s", text: m.subject }),
    h("span", { class: "m", text: `${m.from}${m.deadline ? " · " + fmtDate(m.deadline) : ""}` }), h("button", { class: "btn small a", onclick: () => replyComposer(m), text: t("draftreply") })))),
    ...(home.mail.needsReplyTotal > home.mail.needsReply.length ? [h("button", { class: "btn ghost small", onclick: () => go("mail"), text: `+${home.mail.needsReplyTotal - home.mail.needsReply.length}` })] : []));
  right.append(mailPanel);
  if (home.mail && home.mail.waitingOn.length) right.append(h("section", { class: "panel" }, h("h2", {}, t("waiting")),
    h("ul", { class: "mails" }, ...home.mail.waitingOn.map((m) => h("li", {}, h("span", { class: "s", text: `${m.who}: ${m.subject}` }), h("span", { class: "m", text: `${m.waitingDays}d` }), h("button", { class: "btn small a", onclick: async () => { await call("track", { id: m.id, kind: "waiting" }); toast(t("track") + " ✓"); refresh(); }, text: t("track") }))))));
  const dueSpan = (f) => h("span", { class: "due" + (f.when === "overdue" && f.timelineKind !== "ongoing" ? " is-late" : ""), text: ` — ${f.when === "overdue" && f.timelineKind !== "ongoing" ? "late, " : ""}${tl(f)}` });
  const cell = (arr) => (arr.length ? h("ul", {}, ...arr.slice(0, 5).map((f) => h("li", {}, f.what, dueSpan(f))), arr.length > 5 ? h("li", {}, h("button", { class: "btn ghost small", onclick: () => go("timeline"), text: `+${arr.length - 5} more` })) : null) : h("span", { class: "none", text: "—" }));
  const me = name || "You";
  const owes = h("section", { class: "panel owes", "aria-label": "Who owes what to whom" }, h("h2", {}, "Who owes what to whom"),
    home.people.length ? h("table", {}, h("thead", {}, h("tr", {}, h("th", { text: "Person" }), h("th", { class: "d", text: `${me} owes them` }), h("th", { class: "l", text: `They owe ${me}` }))),
      h("tbody", {}, ...home.people.map((p) => h("tr", {}, h("td", { class: "p", text: p.name }), h("td", {}, cell(p.iOwe)), h("td", {}, cell(p.theyOwe))))))
      : h("div", { class: "empty", text: `Nothing open in ${home.workspace.name}. Record or import a meeting, or add an item to the ledger.` }),
    home.between.length ? h("div", { class: "between" }, h("div", { text: "Between others" }), h("ul", { style: "margin:4px 0 0;padding-left:16px" }, ...home.between.map((b) => h("li", {}, h("b", { text: b.from }), " → ", h("b", { text: b.to }), `: ${b.what}`, b.due ? ` (${fmtDate(b.due)})` : "")))) : null);
  const ico = (d) => { const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg"); svg.setAttribute("viewBox", "0 0 24 24"); const p = document.createElementNS("http://www.w3.org/2000/svg", "path"); p.setAttribute("d", d); svg.append(p); return svg; };
  const last = home.meetings[0];
  const shortcuts = h("section", { class: "shortcuts", "aria-label": "Shortcuts" },
    h("button", { class: "tile", onclick: (e) => importTranscript(e.currentTarget) }, ico("M12 4v11M7 10l5 5 5-5M5 19h14"), h("span", { class: "tt", text: t("m.import") }), h("span", { class: "td", text: "Excel tracker, Word, text, Teams" })),
    h("button", { class: "tile", onclick: () => pasteTranscript() }, ico("M8 4h8v3H8zM6 6H5v15h14V6h-1M9 12h6M9 16h4"), h("span", { class: "tt", text: t("m.paste") }), h("span", { class: "td", text: "From email or Teams" })),
    h("button", { class: "tile", onclick: (e) => syncMail(e.currentTarget) }, ico("M3 6h18v12H3zM3 7l9 6 9-6"), h("span", { class: "tt", text: t("sync") }), h("span", { class: "td", text: "Outlook" })),
    h("button", { class: "tile", onclick: () => go("ledger") }, ico("M12 5v14M5 12h14"), h("span", { class: "tt", text: t("tile.add") }), h("span", { class: "td", text: "You owe / owed to you" })),
    last ? h("button", { class: "tile", onclick: () => go("meetings", { select: last.id }) }, ico("M4 6h16M4 12h10M4 18h7"), h("span", { class: "tt", text: t("tile.msgs") }), h("span", { class: "td", text: last.title })) : null,
    h("button", { class: "tile", onclick: () => go("files") }, ico("M6 3h8l4 4v14H6zM14 3v4h4"), h("span", { class: "tt", text: t("f.choose") }), h("span", { class: "td", text: t("f.keep") })));
  const recent = home.meetings.length ? h("section", { class: "panel" }, h("h2", {}, t("nav.meetings")),
    h("ul", { class: "mails" }, ...home.meetings.map((m) => h("li", {}, h("span", { class: "s", text: m.title }), h("span", { class: "m", text: `${fmtDate(m.date)} — ${clip(m.summary, 120)}` }), h("button", { class: "btn small a", onclick: () => go("meetings", { select: m.id }), text: "Open" }))))) : null;
  view.append(h("div", { class: "homegrid" }, h("div", {}, ledger, owes, shortcuts, recent), right));
}

function sentence(s, home) {
  const B = (x) => h("b", { text: String(x) });
  const out = ["You owe ", B(s.iOwe), s.iOwe === 1 ? " thing" : " things", s.iOweOverdue ? [" (", B(s.iOweOverdue), " late)"] : "", ". ", B(s.owedToMe), s.owedToMe === 1 ? " is" : " are", " owed to you."];
  if (home.mail) out.push(" ", B(home.mail.needsReplyTotal), home.mail.needsReplyTotal === 1 ? " mail wants" : " mails want", " a reply.");
  return out.flat();
}

// ── meetings ─────────────────────────────────────────────────────────────
async function renderMeetings(opts = {}) {
  const [data, trash] = await Promise.all([call("meetings"), call("trash")]);
  view.append(h("div", { class: "bar" },
    h("button", { class: "btn primary", onclick: () => askTitleAndRecord(), text: t("m.record") }),
    h("button", { class: "btn", onclick: (e) => importTranscript(e.currentTarget), text: t("m.import") }),
    h("button", { class: "btn", onclick: () => pasteTranscript(), text: t("m.paste") }),
    h("span", { style: "flex:1" }),
    h("button", { class: "btn ghost", onclick: () => openTrash(), text: trash.length ? `Trash (${trash.length})` : "Trash" })));
  if (!data.meetings.length) { view.append(h("div", { class: "empty", text: t("m.none") })); return; }
  const detail = h("div", {});
  const list = h("ul", { class: "list" });
  const select = async (id) => {
    list.querySelectorAll("button").forEach((b) => b.setAttribute("aria-current", b.dataset.id === id ? "true" : "false"));
    detail.replaceChildren(await meetingDoc(id));
  };
  for (const m of data.meetings) list.append(h("li", {}, h("button", { "data-id": m.id, onclick: () => select(m.id) }, h("span", { class: "t1", text: m.title }), h("span", { class: "t2", text: `${fmtDate(m.date)} · ${m.source || ""}` }))));
  view.append(h("div", { class: "split" }, list, detail));
  select(opts.select || data.meetings[0].id);
}

async function meetingDoc(id) {
  const m = await call("meeting", id);
  const by = (d) => m.items.filter((f) => f.direction === d);
  const li = (f, showOwner) => h("li", {}, showOwner && f.who ? h("b", { text: f.who + ": " }) : null, f.what, !showOwner && f.who ? h("span", { class: "muted", text: ` (for ${f.who})` }) : null, f.with ? h("span", { class: "muted", text: ` (with ${f.with})` }) : null, h("span", { class: "muted", text: ` — ${f.status === "done" ? "Done" : tl(f)}` }),
    " ", h("button", { class: "btn small ghost", title: "Fix who owes this, the person, the task or the date", onclick: () => editItem(f, m.id), text: "Edit" }));
  const doc = h("article", { class: "doc" }, h("div", { class: "row", style: "display:flex;align-items:flex-start;gap:8px" }, h("h2", { text: m.title, style: "flex:1;margin:0" }),
    h("button", { class: "btn small ghost", onclick: () => renameMeeting(m), text: "Rename" }),
    h("button", { class: "btn small ghost", onclick: () => deleteMeeting(m), text: "Delete" })), h("p", { class: "lead", text: `${fmtDate(m.date)}${m.attendees && m.attendees.length ? " — " + m.attendees.map((a) => a.name).join(", ") : ""}` }), h("p", { text: m.summary }));
  if (m.habitOffers.length) doc.append(h("div", { class: "notice" }, h("div", { text: t("m.offer") }), ...m.habitOffers.map((o) => h("div", { class: "row" }, h("span", { text: o.label }), h("button", { class: "btn small primary", onclick: (e) => busy(e.currentTarget, () => runHabit(o.id, m.id)), text: t("m.doit") })))));
  doc.append(h("div", { class: "twoway" },
    h("div", { class: "d" }, h("h3", { text: t("m.youowe") }), by("mine").length ? h("ul", {}, ...by("mine").map((f) => li(f))) : h("div", { class: "muted", text: "—" })),
    h("div", { class: "l" }, h("h3", { text: t("m.owedtoyou") }), by("theirs").length ? h("ul", {}, ...by("theirs").map((f) => li(f, true))) : h("div", { class: "muted", text: "—" }))));
  if (by("unassigned").length) doc.append(h("h3", { text: t("m.unassigned") }), h("ul", {}, ...by("unassigned").map((f) => li(f))));
  if (by("others").length) doc.append(h("h3", { text: t("m.others") }), h("ul", {}, ...by("others").map((f) => li(f, true))));
  if (m.decisions.length) doc.append(h("h3", { text: t("m.decisions") }), h("ul", {}, ...m.decisions.map((d) => h("li", { text: d }))));
  if (m.risks && m.risks.length) doc.append(h("h3", { text: t("m.risks") }), h("ul", {}, ...m.risks.map((r) => h("li", { text: r.what + (r.owner ? ` (${r.owner})` : "") + (r.mitigation ? ` — ${r.mitigation}` : "") }))));
  doc.append(h("div", { class: "bar", style: "margin:20px 0 0" },
    m.notifications.length ? h("button", { class: "btn", onclick: (e) => busy(e.currentTarget, async () => notificationDrafts(await call("draftNotifications", m.id))), text: t("m.drafts") }) : null,
    h("button", { class: "btn", onclick: async () => composer(await call("recapDraft", m.id)), text: t("m.recap") }),
    h("button", { class: "btn", onclick: async () => { const p = await call("calendarFile", m.id); F.openPath(p); }, text: t("m.cal") }),
    m.transcriptPath ? h("button", { class: "btn ghost", onclick: () => F.openPath(m.transcriptPath), text: t("m.transcript") }) : null));
  return doc;
}

const DIR_LABEL = { mine: "I owe this", theirs: "Owed to me", others: "Between other people", unassigned: "No owner yet" };
function editItem(f, meetingId) {
  const dirSel = h("select", {}, ...Object.entries(DIR_LABEL).map(([v, l]) => h("option", { value: v, selected: v === f.direction, text: l })));
  const whoI = h("input", { value: f.who || "", placeholder: "The other person (e.g. Alex)", style: "width:100%" });
  const whatI = h("input", { value: f.what || "", style: "width:100%" });
  const dueI = h("input", { value: f.due ? String(f.due).slice(0, 10) : (f.timeline || ""), placeholder: "e.g. 11 Dec, Friday, kal, Immediate", style: "width:100%" });
  dialog("Edit item", [h("label", { class: "f" }, "Who owes it", dirSel), h("label", { class: "f" }, "Person", whoI), h("label", { class: "f" }, "What", whatI), h("label", { class: "f" }, "By when", dueI)],
    [{ label: t("cancel") }, { label: "Save", primary: true, run: async () => {
      await call("editItem", f.id, { direction: dirSel.value, who: whoI.value, what: whatI.value, due: dueI.value.trim() || null });
      toast("Updated."); if (meetingId) go("meetings", { select: meetingId }); else go(current || "ledger");
    } }]);
}
function renameMeeting(m) {
  const inp = h("input", { value: m.title, style: "width:100%" });
  dialog("Rename meeting", [inp], [{ label: t("cancel") }, { label: "Save", primary: true, run: async () => { await call("renameMeeting", m.id, inp.value); go("meetings", { select: m.id }); } }]);
}
function deleteMeeting(m) {
  dialog("Delete this meeting?", [h("p", { text: `“${m.title}” and its ${m.items.length} item(s) go to the Trash. You can restore them for 7 days; after that they're deleted for good.` })],
    [{ label: t("cancel") }, { label: "Move to Trash", primary: true, run: async () => { await call("deleteMeeting", m.id); toast("Moved to Trash. Restore it from Meetings → Trash within 7 days."); go("meetings"); } }]);
}
async function openTrash() {
  const items = await call("trash");
  const daysLeft = (u) => Math.max(0, Math.ceil((new Date(u) - Date.now()) / 86400000));
  const dlg = document.getElementById("genericDlg");
  const body = items.length ? items.map((x) => h("div", { class: "row", style: "display:flex;align-items:center;gap:8px;margin:6px 0" },
      h("span", { style: "flex:1" }, h("b", { text: x.title }), h("span", { class: "muted small", text: ` — ${fmtDate(x.date)}, ${x.items} item(s), deleted for good in ${daysLeft(x.until)} day(s)` })),
      h("button", { class: "btn small primary", onclick: async () => { await call("restoreMeeting", x.id); dlg.close(); toast(`Restored “${x.title}”.`); go("meetings", { select: x.id }); }, text: "Restore" }),
      h("button", { class: "btn small ghost", onclick: async () => { if (!confirm(`Delete “${x.title}” for good? This can't be undone.`)) return; await call("deleteMeetingForever", x.id); dlg.close(); openTrash(); }, text: "Delete for good" })))
    : [h("p", { class: "muted", text: "The Trash is empty. Deleted meetings stay here for 7 days." })];
  dialog("Trash", body, [{ label: t("close") }]);
}

async function runHabit(habitId, recordId) {
  const r = await call("runHabit", habitId, recordId);
  if (r.kind === "draft") composer(r.draft);
  else if (r.kind === "notifications") notificationDrafts(r.messages);
  else if (r.kind === "file") { await call("openForEdit", r.path); toast("Opened — a copy of the original is kept."); }
  else if (r.kind === "command") showConvo("", r.result.lines);
}

async function importTranscript(btn) {
  const p = await F.pickFile({ title: t("m.import"), filters: [{ name: "MoM, tracker or transcript", extensions: ["xlsx", "xlsm", "docx", "txt", "md", "vtt", "srt", "json", "pdf"] }] });
  if (!p) return;
  await busy(btn, async () => {
    const r = await call("importFile", p);
    if (r.kind === "tracker") { toast(`Tracker imported: ${r.added} new, ${r.updated} updated (${r.sheets.join(", ")}).`); go("timeline"); }
    else afterAnalysis(r);
  });
}
function pasteTranscript() {
  const ta = h("textarea", { rows: 12, placeholder: "Dana: …\nRiley: …" });
  dialog(t("m.paste"), [ta], [{ label: t("cancel") }, { label: t("summarise"), primary: true, run: async (btn) => { await busy(btn, async () => afterAnalysis(await call("analyzeText", { text: ta.value }))); } }]);
}
function afterAnalysis(r) {
  if (r.duplicate) toast("This meeting was already saved — nothing duplicated.");
  else if (r.counts) {
    const c = r.counts, parts = [c.mine && `${c.mine} you owe`, c.theirs && `${c.theirs} owed to you`, c.others && `${c.others} between others`, c.unassigned && `${c.unassigned} with no owner`].filter(Boolean);
    toast(`Saved “${r.title || "meeting"}” — ${parts.length ? parts.join(", ") : "no action items found"}. Use Edit on an item to fix who owes it.`);
  } else toast(`Saved — ${r.opened} item(s) added to your ledger.`);
  go("meetings", { select: r.recordId });
}

// ── timeline ─────────────────────────────────────────────────────────────
const expanded = new Set();
async function renderTimeline() {
  const T = await call("timeline");
  const G = T.groups;
  const sections = [["late", "Late"], ["today", "Today and immediate"], ["week", "Next 7 days"], ["month", "Next 31 days"], ["later", "Later"], ["ongoing", "Ongoing"], ["none", "No timeline yet"]];
  const total = Object.values(G).reduce((n, g) => n + g.length, 0);
  if (!total) { view.append(h("div", { class: "empty" }, `Nothing open in ${T.workspace}. Import the MoM or the tracker and every item shows up here in date order.`, h("br"), h("button", { class: "btn primary", onclick: (e) => importTranscript(e.currentTarget), text: t("m.import") }))); return; }
  const tlv = h("div", { class: "tlv" });
  for (const [k, label] of sections) {
    if (!G[k].length) continue;
    tlv.append(h("h2", { class: "tlh" + (k === "late" ? " late" : ""), text: `${label}`, }, h("span", { class: "n", text: ` ${G[k].length}` })));
    const shown = expanded.has(k) ? G[k] : G[k].slice(0, 60);
    tlv.append(h("ol", { class: "tll" }, ...shown.map((f) => h("li", { class: `dir-${f.direction}` },
      h("div", { class: "tld" }, h("span", { class: "d1", text: f.due && !["ongoing"].includes(f.timelineKind) ? new Date(f.due + "T00:00:00").getDate() : "" }), h("span", { class: "d2", text: f.due && f.timelineKind !== "ongoing" ? new Date(f.due + "T00:00:00").toLocaleDateString("en-IN", { month: "short" }) : "" })),
      h("div", { class: "tlb" },
        h("div", { class: "tlw" }, h("b", { text: f.from }), f.to ? [" → ", h("b", { text: f.to })] : null),
        h("div", { class: "what", text: f.what }),
        h("div", { class: "meta" }, h("span", { class: tlClass(f), text: tl(f) }), f.team || f.sourceTitle ? h("span", { text: f.team || f.sourceTitle }) : null, f.note ? h("span", { class: "note", text: clip(f.note.split("\n")[0], 160) }) : null)),
      h("div", { class: "acts" },
        f.direction === "theirs" ? h("button", { class: "btn small", onclick: (e) => chase(f, e.currentTarget), text: t("chase") }) : null,
        h("button", { class: "btn small", onclick: async () => { await call("done", f.id); toast(`${t("done")}: ${f.what}`); go("timeline"); }, text: t("done") }))))));
    if (shown.length < G[k].length) tlv.append(h("button", { class: "btn ghost small", onclick: () => { expanded.add(k); go("timeline"); }, text: `Show all ${G[k].length}` }));
  }
  view.append(tlv);
}

// ── ledger ───────────────────────────────────────────────────────────────
let ledgerTab = "dena", ledgerStatus = "open", newDir = "mine";
async function renderLedger() {
  const L = await call("ledger", { status: ledgerStatus });
  const who = h("input", { placeholder: t("l.who"), "aria-label": t("l.who"), style: "width:150px" });
  const what = h("input", { placeholder: t("l.what"), "aria-label": t("l.what"), style: "flex:1;min-width:200px" });
  const when = h("input", { placeholder: t("l.byph"), "aria-label": t("l.by"), style: "width:150px" });
  const seg = h("div", { class: "seg", role: "group" },
    h("button", { type: "button", class: "d", "aria-pressed": String(newDir === "mine"), onclick: () => { newDir = "mine"; go("ledger"); }, text: t("l.iowe") }),
    h("button", { type: "button", class: "l", "aria-pressed": String(newDir === "theirs"), onclick: () => { newDir = "theirs"; go("ledger"); }, text: t("l.theyowe") }));
  view.append(h("form", { class: "form", onsubmit: async (e) => {
    e.preventDefault(); if (!what.value.trim()) return what.focus();
    const r = await call("addItem", { direction: newDir, who: who.value, what: what.value, due: when.value });
    toast(r.dateNotUnderstood ? `Added. Couldn't read "${when.value}" as a date — kept as text.` : "Added.");
    go("ledger");
  } }, seg, who, what, when, h("button", { class: "btn primary", type: "submit", text: t("l.add") })));
  const tabs = [["dena", t("dena"), L.dena], ["lena", t("lena"), L.lena], ["unassigned", t("m.unassigned"), L.unassigned], ["others", t("m.others"), L.others]];
  view.append(h("div", { class: "tabs", role: "tablist" }, ...tabs.map(([k, label, arr]) => h("button", { role: "tab", "aria-selected": String(ledgerTab === k), onclick: () => { ledgerTab = k; go("ledger"); } }, label, h("span", { class: "n", text: arr.length }))),
    h("span", { style: "flex:1" }), h("button", { class: "btn ghost small", onclick: () => { ledgerStatus = ledgerStatus === "open" ? "done" : "open"; go("ledger"); }, text: ledgerStatus === "open" ? t("l.closed") : t("l.open") })));
  const arr = tabs.find((x) => x[0] === ledgerTab)[2];
  const side = ledgerTab === "lena" ? "lena" : "dena";
  if (!arr.length) { view.append(h("div", { class: "empty", text: ledgerTab === "lena" ? t("empty.lena") : t("empty.dena") })); return; }
  view.append(h("div", { class: `panel side ${side}`, style: "padding:6px 16px" }, h("ul", { class: "rows" }, ...arr.map((f) => {
    const row = itemRow(f, side);
    if (ledgerStatus === "done") row.querySelector(".acts").replaceChildren(h("button", { class: "btn small", onclick: async () => { await call("reopen", f.id); go("ledger"); }, text: t("reopen") }));
    else { const acts = row.querySelector(".acts"); if (acts) acts.append(h("button", { class: "btn small ghost", onclick: () => editItem(f, null), text: "Edit" })); }
    return row;
  }))));
}

async function chase(f, btn) {
  await busy(btn, async () => composer(await call("chaseDraft", f.id)));
}

// ── mail ─────────────────────────────────────────────────────────────────
async function syncMail(btn) {
  await busy(btn, async () => {
    try { const r = await F.call("mailSync"); toast(`Synced: ${r.received} received, ${r.sent} sent, ${r.needsReply} need a reply.`); refresh(); }
    catch (e) {
      const msg = String(e.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, "");
      dialog("Mail didn't sync", [h("p", { text: msg }), h("p", { class: "muted small", text: "Settings → Test Outlook connection shows whether Friday can reach Outlook." })], [{ label: t("close") }, { label: "Open Settings", primary: true, run: async () => go("settings") }]);
    }
  });
}
async function renderMail() {
  const M = await call("mail");
  const syncBtn = h("button", { class: "btn primary", onclick: (e) => syncMail(e.currentTarget), text: t("mail.sync") });
  view.append(h("div", { class: "bar" }, syncBtn, M ? h("span", { class: "muted", text: `${t("synced")} ${new Date(M.syncedAt).toLocaleString("en-IN")}` }) : null));
  if (!M) { view.append(h("div", { class: "empty", text: t("nomail") })); return; }
  const mailList = (arr, mk) => arr.length ? h("ul", { class: "mails" }, ...arr.map(mk)) : h("div", { class: "empty", text: "—" });
  const rightCol = h("div", {});
  view.append(h("div", { class: "grid2" },
    h("section", { class: "panel" }, h("h2", {}, t("needreply"), h("span", { class: "right", text: String(M.needsReply.length) })), mailList(M.needsReply.slice(0, 40), (m) => h("li", {},
      h("span", { class: "s", text: m.subject }),
      h("span", { class: "m", text: `${m.from} · ${ago(m.ageHours)}${m.deadline ? " · " + fmtDate(m.deadline) + (m.overdue ? " " + t("late") : "") : ""}${m.cc ? " · cc" : ""}` }),
      h("span", { class: "a" }, h("button", { class: "btn small", onclick: () => replyComposer(m), text: t("draftreply") }), " ", h("button", { class: "btn small ghost", onclick: async () => { await call("track", { id: m.id }); toast(t("track") + " ✓"); }, text: t("track") }))))),
    h("section", { class: "panel" }, h("h2", {}, t("waiting"), h("span", { class: "right", text: String(M.waitingOn.length) })), mailList(M.waitingOn.slice(0, 40), (m) => h("li", {},
      h("span", { class: "s", text: `${m.who}: ${m.subject}` }), h("span", { class: "m", text: `${m.waitingDays}d${m.deadline ? " · " + fmtDate(m.deadline) : ""}` }),
      h("button", { class: "btn small a", onclick: async () => { await call("track", { id: m.id, kind: "waiting" }); toast(t("track") + " ✓"); }, text: t("track") })))), rightCol));
  const wait = view.querySelector(".grid2 > section:nth-child(2)"); if (wait) rightCol.prepend(wait);
  // 14-day in/out bars
  const pd = M.stats.perDay, max = Math.max(3, ...pd.flatMap((p) => [p.in, p.out]));
  const W = 560, H = 56, step = W / pd.length, bw = Math.max(3, step / 2 - 3);
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", `0 0 ${W} ${H}`); svg.setAttribute("class", "spark"); svg.setAttribute("role", "img"); svg.setAttribute("aria-label", t("mail.flow"));
  pd.forEach((p, i) => [[p.in, "in", 0], [p.out, "out", bw + 2]].forEach(([v, cls, dx]) => {
    if (!v) return;
    const r = document.createElementNS("http://www.w3.org/2000/svg", "rect");
    const hh = (v / max) * (H - 2);
    r.setAttribute("x", i * step + dx + 2); r.setAttribute("y", H - hh); r.setAttribute("width", bw); r.setAttribute("height", hh); r.setAttribute("rx", 2); r.setAttribute("class", cls);
    const tt = document.createElementNS("http://www.w3.org/2000/svg", "title"); tt.textContent = `${p.day}: ${v} ${cls === "in" ? t("mail.in") : t("mail.out")}`; r.append(tt);
    svg.append(r);
  }));
  rightCol.append(h("section", { class: "panel" }, h("h2", {}, t("mail.flow")), svg,
    h("div", { class: "legend" }, h("span", {}, h("i", { class: "sw", style: "background:var(--act)" }), `${M.stats.received} ${t("mail.in")}`), h("span", {}, h("i", { class: "sw", style: "background:var(--dena)" }), `${M.stats.sent} ${t("mail.out")}`),
      M.stats.medianReplyHours != null ? h("span", { text: t("mail.reply", M.stats.medianReplyHours) }) : null)));
  const ppl = (title, arr) => h("div", {}, h("h2", { text: title }), h("ol", { class: "people" }, ...arr.slice(0, 5).map((p) => h("li", {}, h("span", { text: p.name || p.email }), h("span", { class: "num", text: p.count })))));
  rightCol.append(h("section", { class: "panel grid2", style: "gap:18px" }, ppl(t("mail.from"), M.stats.topFrom), ppl(t("mail.to"), M.stats.topTo)));
}

function replyComposer(m) {
  const intent = h("input", { placeholder: t("intent"), style: "width:100%" });
  const out = h("div", {});
  dialog(`${t("draftreply")}: ${m.subject}`, [h("p", { class: "muted small", text: `${m.from} — ${m.preview || ""}` }), intent, out], [
    { label: t("cancel") },
    { label: t("generate"), primary: true, keepOpen: true, run: async (btn) => busy(btn, async () => {
      const d = await call("draftReply", { id: m.id, intent: intent.value });
      document.getElementById("genericDlg").close();
      composer({ to: d.to, subject: d.subject, body: d.body, replyTo: d.replyTo });
    }) },
  ]);
}

// ── files ────────────────────────────────────────────────────────────────
let openFile = null;
async function renderFiles() {
  view.append(h("div", { class: "bar" }, h("button", { class: "btn primary", onclick: async () => {
    const p = await F.pickFile({ title: t("f.choose") }); if (!p) return;
    try { openFile = await call("readFile", p); go("files"); } catch {}
  }, text: t("f.choose") }), openFile ? h("span", { class: "muted", text: openFile.path }) : null));
  const grid = h("div", { class: "grid2" });
  if (openFile) {
    const f = openFile;
    const tools = h("section", { class: "panel" }, h("h2", { text: f.name }));
    if (f.office) {
      tools.append(h("p", { class: "muted small", text: "Word / Excel / PowerPoint files open in their own app. Friday keeps a copy of the original first." }),
        h("button", { class: "btn primary", onclick: async () => { const r = await call("openForEdit", f.path); toast("Opened — copy kept."); }, text: t("f.open") }));
    } else {
      const find = h("input", { placeholder: t("f.find") }), rep = h("input", { placeholder: t("f.with") }), all = h("input", { type: "checkbox" });
      const append = h("textarea", { rows: 3, placeholder: t("f.append") });
      tools.append(h("h2", { text: t("f.replace") }), h("div", { class: "fields", style: "display:grid;gap:8px" }, find, rep, h("label", { class: "small" }, all, " ", t("f.all")),
        h("div", {}, h("button", { class: "btn", onclick: () => previewThenApply(f.path, { op: "replace", find: find.value, with: rep.value, all: all.checked }), text: t("f.preview") }))),
        h("h2", { style: "margin-top:16px", text: t("f.append") }), append, h("div", { style: "margin-top:8px" }, h("button", { class: "btn", onclick: () => append.value.trim() && previewThenApply(f.path, { op: "append", text: append.value }), text: t("f.preview") })));
    }
    tools.append(h("div", { style: "margin-top:16px" }, h("button", { class: "btn ghost", onclick: () => confirmDlg(`${t("f.delete")}: ${f.name}?`, "It moves to Friday's copies — you can restore it.", async () => { await call("removeFile", f.path); openFile = null; toast("Deleted — restorable from copies."); go("files"); }), text: t("f.delete") })));
    grid.append(tools, h("section", { class: "panel" }, h("pre", { class: "filetext", text: f.text + (f.truncated ? "\n…" : "") })));
  }
  view.append(grid);
  const backups = await call("backups");
  view.append(h("section", { class: "panel" }, h("h2", { text: t("f.backups") }),
    backups.length ? h("ul", { class: "mails" }, ...backups.slice(0, 50).map((b) => h("li", {}, h("span", { class: "s", text: b.name }), h("span", { class: "m", text: `${new Date(b.at).toLocaleString("en-IN")} · ${b.reason}${b.status !== "kept" ? " · " + b.status : ""}` }),
      h("span", { class: "a" }, h("button", { class: "btn small", onclick: () => confirmDlg(`${t("f.restore")} ${b.name}?`, b.original, async () => { await call("restore", b.id); toast("Restored."); go("files"); }), text: t("f.restore") }), " ",
        h("button", { class: "btn small ghost", onclick: () => confirmDlg(`${t("f.delcopy")}?`, "This permanently deletes Friday's copy of the original. It can't be undone.", async () => { await call("deleteBackup", b.id); go("files"); }), text: t("f.delcopy") }))))) : h("div", { class: "empty", text: t("f.none") })));
}
async function previewThenApply(file, op) {
  let pv; try { pv = await call("previewEdit", file, op); } catch { return; }
  if (!pv.changed) return toast("Nothing would change.");
  const keep = h("input", { type: "checkbox", checked: true });
  dialog(t("f.preview"), [h("pre", { class: "diff", text: pv.diff }), h("label", { class: "small" }, keep, " ", t("f.keep"))], [
    { label: t("cancel") },
    { label: t("f.apply"), primary: true, run: async () => { await call("applyEdit", file, op, { keepBackup: keep.checked }); openFile = await call("readFile", file); toast(keep.checked ? "Changed — copy of the original kept." : "Changed."); go("files"); } },
  ]);
}

// ── habits ───────────────────────────────────────────────────────────────
async function renderHabits() {
  const list = await call("habits");
  view.append(h("p", { class: "summary", text: t("h.intro") }));
  if (!list.length) { view.append(h("div", { class: "empty", text: t("h.none") })); return; }
  view.append(h("section", { class: "panel" }, h("ul", { class: "mails" }, ...list.map((x) => h("li", {}, h("span", { class: "s", text: x.text }), h("span", { class: "m", text: x.status === "approved" ? "✓" : "" }),
    h("span", { class: "a" }, x.status === "new"
      ? [h("button", { class: "btn small primary", onclick: async () => { await call("decideHabit", x.id, true); go("habits"); }, text: t("allow") }), " ", h("button", { class: "btn small", onclick: async () => { await call("decideHabit", x.id, false); go("habits"); }, text: t("no") })]
      : h("button", { class: "btn small", onclick: async () => { await call("decideHabit", x.id, false); go("habits"); }, text: t("h.stop") })))))));
}

// ── settings ─────────────────────────────────────────────────────────────
let hotkeys = { speak: "Alt+Shift+F", meeting: "Alt+Shift+M" };
async function renderSettings() {
  const s = await call("settings");
  const name = h("input", { value: s.name || "", disabled: s.envLocked.name });
  const emails = h("input", { value: (s.emails || []).join(", "), style: "width:100%" });
  const langSel = h("select", {}, ...[["auto", "Auto — match the meeting or email"], ["en", "English"], ["hi", "Hindi"], ["hinglish", "Hinglish"]].map(([v, l]) => h("option", { value: v, selected: s.language === v, text: l })));
  const model = h("select", { disabled: !s.ollama.running || s.envLocked.model }, ...(s.ollama.models.length ? s.ollama.models : [{ name: s.ollama.model }]).map((m) => h("option", { value: m.name, selected: m.name === s.ollama.model, text: m.name + (m.sizeGb ? ` (${m.sizeGb} GB)` : "") })));
  const login = h("input", { type: "checkbox" }); login.checked = s.openAtLogin !== false;
  view.append(h("div", { class: "grid2" },
    h("section", { class: "panel" }, h("h2", { text: t("s.you") }),
      h("div", { style: "display:grid;gap:10px" }, h("label", { class: "f" }, t("s.name"), name), h("label", { class: "f" }, t("s.emails"), emails), h("label", { class: "f" }, t("s.lang"), langSel),
        h("label", { class: "f", style: "flex-direction:row;align-items:center;gap:8px" }, login, "Start Friday when I sign in")),
      h("p", { class: "muted small", text: "Your name is how Friday tells what you owe from what others owe you." }), h("div", { id: "saveSlot" })),
    h("section", { class: "panel" }, h("h2", { text: t("s.model") }),
      s.backend === "ollama" ? (s.ollama.running ? h("label", { class: "f" }, `Ollama · ${s.ollama.host}`, model) : h("p", { class: "muted", text: t("s.ollamaOff") })) : h("p", { text: "Claude via the Anthropic API (set in .env)" }),
      h("p", { class: "muted small", text: "Bigger models write better Hindi and Hinglish summaries. qwen3:14b or gemma3:12b if your PC has 16 GB+ memory." }),
      h("h2", { style: "margin-top:14px", text: "Outlook" }),
      h("div", { id: "olCheck", class: "small muted", text: "Friday reads classic Outlook on this PC." }),
      h("div", { style: "margin-top:8px;display:flex;gap:8px;flex-wrap:wrap" },
        h("button", { class: "btn small", onclick: (e) => busy(e.currentTarget, async () => {
          const r = await call("outlookCheck");
          $("#olCheck").replaceChildren(r.ok ? h("span", {}, h("b", { text: "Connected. " }), `${r.user || "Your mailbox"}${r.email ? ` (${r.email})` : ""} — ${r.inbox} mails in Inbox, ${r.sent} in Sent. Outlook ${r.version || ""}.`) : h("span", {}, h("b", { text: "Not connected. " }), r.error));
        }), text: "Test Outlook connection" }),
        F.makeShortcuts ? h("button", { class: "btn small", onclick: async () => { try { const m = await F.makeShortcuts(); toast(m.length ? "Shortcuts made: Friday on your Desktop and in the Start menu." : "Couldn't make the shortcut."); } catch (e) { toast(String(e.message || e)); } }, text: "Make desktop shortcut" }) : null),
      h("h2", { style: "margin-top:14px", text: "Meeting audio" }),
      h("p", { class: "small", text: s.whisper.ok ? `Both sides of the call, transcribed on this PC with Whisper (${s.whisper.model}, language: ${s.whisper.lang}).` : `Mic only, English, using Windows' speech engine. For both sides of the call and Hindi: set up Whisper — ${s.whisper.problem}.` }),
      h("h2", { style: "margin-top:14px", text: t("s.keys") }), h("p", { class: "small" }, `${t("mic.speak")}: ${hotkeys.speak}`, h("br"), `${t("mic.record")}: ${hotkeys.meeting}`, h("br"), `What should I say?: ${hotkeys.suggest || "Alt+Shift+S"}`),
      h("p", { class: "muted small", text: t("s.data") }),
      h("h2", { style: "margin-top:14px", text: "Backups & updates" }),
      s.backupDirSet ? null : h("p", { style: "color:var(--dena-ink);background:var(--dena-soft);border:1px solid var(--dena);border-radius:var(--r-s);padding:6px 10px;margin:6px 0", text: "⚠ Backups are on this PC only. Set FRIDAY_BACKUP_DIR in .env to a synced or encrypted folder so a lost laptop doesn't lose them." }),
      h("p", { class: "muted small" }, "A dated copy of your data is saved daily. Set ", h("b", { text: "FRIDAY_BACKUP_DIR" }), " in .env to a synced or encrypted folder (OneDrive, etc.) so a lost laptop doesn't lose your ledger. To update Friday, double-click ", h("b", { text: "Update Friday.bat" }), " in Friday's folder."),
      h("button", { class: "btn small", onclick: (e) => busy(e.currentTarget, async () => { const r = await call("backupNow"); toast(r && r.ok ? `Backed up ${r.files} files.` : "Backup failed: " + ((r && r.error) || "")); }), text: "Back up now" }))));
  view.querySelector("#saveSlot").append(h("button", { class: "btn primary", onclick: async () => {
    await call("saveSettings", { name: s.envLocked.name ? undefined : name.value, emails: emails.value, language: langSel.value === "auto" ? "" : langSel.value, ollamaModel: model.disabled ? undefined : model.value, openAtLogin: login.checked });
    await loadLanguage(); toast(t("s.saved")); go("settings");
  }, text: t("s.save") }));
}

// ── dialogs ──────────────────────────────────────────────────────────────
function dialog(title, body, buttons) {
  const dlg = document.getElementById("genericDlg");
  dlg.replaceChildren(h("h2", { text: title }), h("div", { class: "fields" }, ...body), h("div", { class: "acts" }, ...buttons.map((b) => h("button", { class: "btn" + (b.primary ? " primary" : ""), type: "button", onclick: async (e) => {
    if (!b.run) return dlg.close();
    try { await b.run(e.currentTarget); if (!b.keepOpen) dlg.close(); } catch {}
  }, text: b.label }))));
  dlg.showModal();
  const first = dlg.querySelector("input, textarea"); if (first) first.focus();
}
function confirmDlg(title, text, run) { dialog(title, [h("p", { text })], [{ label: t("cancel") }, { label: t("approve.yes"), primary: true, run }]); }
function composer({ to = "", subject = "", body = "", replyTo = null }) {
  const toI = h("input", { value: to, placeholder: "To", style: "width:100%", disabled: !!replyTo });
  const subI = h("input", { value: subject, placeholder: "Subject", style: "width:100%", disabled: !!replyTo });
  const bodyI = h("textarea", { rows: 12 }); bodyI.value = body;
  dialog(replyTo ? t("draftreply") : subject, [toI, subI, bodyI, h("p", { class: "muted small", text: "Friday saves this in Outlook → Drafts. It never sends — you review and send it." })], [
    { label: t("copy"), keepOpen: true, run: async () => { await navigator.clipboard.writeText(bodyI.value); toast("Copied."); } },
    { label: t("save.draft"), primary: true, run: async (btn) => busy(btn, async () => { const r = await call("saveDraft", { to: toI.value, subject: subI.value, body: bodyI.value, replyTo }); toast(r.ok ? "Saved in Outlook → Drafts." : "Not saved."); }) },
  ]);
}
function notificationDrafts(msgs) {
  if (!msgs.length) return toast("Nobody needs to be told anything from this meeting.");
  const dlg = document.getElementById("genericDlg");
  dialog(t("m.drafts"), msgs.map((m) => h("div", { class: "panel", style: "margin:0" }, h("b", { text: `${m.who}${m.channel ? " · " + m.channel : ""}` }), h("pre", { style: "white-space:pre-wrap;font:inherit;margin:6px 0", text: m.text }),
    h("button", { class: "btn small", onclick: () => { dlg.close(); composer({ to: m.to, subject: m.subject, body: m.text }); }, text: t("save.draft") }))), [{ label: t("close") }]);
}

// #1 ── who was speaking? one-click naming (no more typing "Speaker B is …") ──
function nameSpeakersDialog({ people = [], invitedNotHeard = [] } = {}) {
  if (!people.length) return;
  const makeRow = (p) => {
    const status = h("span", { class: "muted small" });
    const input = h("input", { placeholder: "type a name", style: "width:9em" });
    const row = h("div", { class: "panel", style: "margin:0;display:flex;flex-wrap:wrap;gap:6px;align-items:center" });
    const pick = async (name) => {
      try {
        const r = await call("renameSpeaker", p.label, name);
        row.querySelectorAll("button, input").forEach((b) => (b.disabled = true));
        status.replaceChildren(h("b", { text: `→ ${name === "me" ? "you" : name}` }), r && r.remembered ? h("span", { text: " · I'll know their voice next time" }) : document.createTextNode(""));
        if (current === "home") refresh(true);
      } catch (e) { status.textContent = String(e.message || e); }
    };
    row.append(h("b", { text: p.label }), p.items ? h("span", { class: "muted small", text: `${p.items} item${p.items === 1 ? "" : "s"}` }) : document.createTextNode(""),
      ...invitedNotHeard.slice(0, 6).map((n) => h("button", { class: "btn small", type: "button", onclick: () => pick(n), text: n })),
      h("button", { class: "btn small", type: "button", onclick: () => pick("me"), text: "Me" }),
      input, h("button", { class: "btn small primary", type: "button", onclick: () => input.value.trim() && pick(input.value.trim()), text: "Name" }), status);
    return row;
  };
  dialog("Who was speaking?", [h("p", { class: "muted small", text: "I couldn't match these voices to a name. Pick who each was — I'll label the transcript, move their action items, and recognise their voice next time." }), ...people.map(makeRow)], [{ label: t("close") }]);
}

// #2 ── quick fix for an unsure item, in place (no hop to the Ledger) ─────────
function quickFixDialog(f) {
  const dirSel = h("select", { style: "width:100%" }, ...[["mine", "You owe it"], ["theirs", "Owed to you"], ["unassigned", "No owner yet"], ["others", "Between other people (FYI)"]].map(([v, l]) => h("option", { value: v, selected: (f.direction || "mine") === v, text: l })));
  const whoI = h("input", { value: f.who || "", placeholder: "the other person", style: "width:100%" });
  const dueI = h("input", { value: f.timeline || (f.due ? String(f.due).slice(0, 10) : "") || "", placeholder: "Friday, 12 Dec, kal…", style: "width:100%" });
  dialog("Quick fix", [
    h("p", { class: "muted small", text: f.what }),
    h("label", { class: "f" }, "Who owes it", dirSel),
    h("label", { class: "f" }, "Person", whoI),
    h("label", { class: "f" }, "By when", dueI),
  ], [{ label: t("cancel") }, { label: "Save", primary: true, run: async () => {
    await call("editItem", f.id, { direction: dirSel.value, who: whoI.value.trim() || null, due: dueI.value.trim() });
    toast("Updated ✓"); refresh();
  } }]);
}

// #3 ── command palette (Ctrl/Cmd+K): jump to a screen or run a command ──────
const PALETTE_SCREENS = [["home", "Today"], ["priorities", "Priorities"], ["meetings", "Meetings"], ["timeline", "Timeline"], ["ledger", "Ledger"], ["mail", "Mail"], ["files", "Files"], ["habits", "Habits"], ["settings", "Settings"]];
const PALETTE_CMDS = [["priorities", "Priority list"], ["rollup", "Project rollup"], ["weekly report", "Weekly status report"], ["what's slipping", "What's slipping across meetings"], ["scan mail", "Find actions in mail"], ["chase all overdue", "Chase everyone overdue"], ["backup now", "Back up my data"], ["health", "Setup health"], ["export eval", "Export corrections as eval"], ["who owes what to whom", "Who owes what to whom"], ["confirm", "Items to confirm"], ["voices", "Whose voices I know"], ["teach friday my voice", "Teach Friday my voice"], ["mail sync", "Sync Outlook mail"], ["record meeting", "Record a meeting"], ["followups", "All follow-ups"]];
let paletteEl = null;
function openPalette() {
  if (!paletteEl) {
    paletteEl = h("div", { class: "palette" }, h("div", { class: "palette-box" }, h("input", { class: "palette-input", "aria-label": "Command palette", placeholder: "Jump to a screen, or type a command…" }), h("ul", { class: "palette-list" })));
    document.body.append(paletteEl);
    const input = paletteEl.querySelector(".palette-input"), list = paletteEl.querySelector(".palette-list");
    let items = [], sel = 0;
    const close = () => paletteEl.classList.remove("open");
    const run = (it) => { close(); if (it.view) go(it.view); else if (it.cmd) runCommand(it.cmd); };
    const render = () => {
      const q = input.value.toLowerCase().trim();
      const screens = PALETTE_SCREENS.filter(([, l]) => l.toLowerCase().includes(q)).map(([v, l]) => ({ label: l, hint: "screen", view: v }));
      const cmds = PALETTE_CMDS.filter(([c, l]) => l.toLowerCase().includes(q) || c.includes(q)).map(([c, l]) => ({ label: l, hint: "command", cmd: c }));
      items = [...screens, ...cmds];
      if (q && !items.length) items = [{ label: `Run “${input.value.trim()}”`, hint: "command", cmd: input.value.trim() }];
      sel = 0;
      list.replaceChildren(...items.map((it, i) => h("li", { class: i === 0 ? "sel" : "", onclick: () => run(it) }, h("span", { text: it.label }), h("span", { class: "muted small", text: it.hint }))));
    };
    const move = (d) => { if (!items.length) return; sel = (sel + d + items.length) % items.length; [...list.children].forEach((li, i) => li.classList.toggle("sel", i === sel)); list.children[sel] && list.children[sel].scrollIntoView({ block: "nearest" }); };
    input.addEventListener("input", render);
    input.addEventListener("keydown", (e) => {
      if (e.key === "ArrowDown") { e.preventDefault(); move(1); }
      else if (e.key === "ArrowUp") { e.preventDefault(); move(-1); }
      else if (e.key === "Enter") { e.preventDefault(); if (items[sel]) run(items[sel]); }
      else if (e.key === "Escape") { e.preventDefault(); close(); }
    });
    paletteEl.addEventListener("click", (e) => { if (e.target === paletteEl) close(); });
    paletteEl._open = () => { paletteEl.classList.add("open"); input.value = ""; render(); input.focus(); };
  }
  paletteEl._open();
}
document.addEventListener("keydown", (e) => { if ((e.ctrlKey || e.metaKey) && (e.key === "k" || e.key === "K") && !document.querySelector("dialog[open]")) { e.preventDefault(); openPalette(); } });

// #4 ── first-run onboarding: name now, voice next ───────────────────────────
async function maybeOnboard(state) {
  try { if (localStorage.getItem("friday.onboarded")) return; } catch {}
  const done = () => { try { localStorage.setItem("friday.onboarded", "1"); } catch {} };
  if (state && state.me && state.me.configured) { done(); return; }
  const nameI = h("input", { placeholder: "e.g. your first name", style: "width:100%", value: (state && state.me && state.me.name) || "" });
  dialog("Welcome to Friday", [
    h("p", { text: "One quick thing: your name, so Friday can tell what YOU owe from what others owe you." }),
    h("label", { class: "f" }, "Your name", nameI),
    h("p", { class: "muted small", text: "Next, open Settings → Meeting audio and teach Friday your voice (about 20 seconds). Then it labels you by name in meetings instead of “Room”, and names other people once you’ve named them once." }),
  ], [
    { label: "Later", run: done },
    { label: "Save", primary: true, run: async () => { if (nameI.value.trim()) { await call("saveSettings", { name: nameI.value.trim() }); done(); toast("Welcome aboard."); refresh(); renderHealth(); } } },
  ]);
}

// #5 ── a toast you can undo, and a gentle setup chip ─────────────────────────
function toastUndo(msg, onUndo) {
  const el = $("#toast");
  el.replaceChildren(document.createTextNode(msg + "  "), h("button", { class: "btn small", style: "margin-left:8px;pointer-events:auto", onclick: async () => { el.classList.remove("show"); try { await onUndo(); } catch {} } , text: "Undo" }));
  el.classList.add("show"); clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.remove("show"), 6000);
}
async function renderHealth() {
  let v = { enrolled: false }, st = {};
  try { [v, st] = await Promise.all([call("voiceStatus"), call("state")]); } catch {}
  const top = document.querySelector(".top"); if (!top) return;
  let chip = document.getElementById("healthChip");
  if (!chip) { chip = h("button", { class: "btn small ghost", id: "healthChip" }); const anchor = top.querySelector("#speakBtn"); anchor ? top.insertBefore(chip, anchor) : top.append(chip); }
  const need = !(st.me && st.me.configured) ? { t: "Set your name", view: "settings" } : !v.enrolled ? { t: "Teach my voice", cmd: "teach friday my voice" } : null;
  if (!need) { chip.hidden = true; return; }
  chip.hidden = false; chip.title = "Finish setting Friday up"; chip.replaceChildren(document.createTextNode("⚙ " + need.t));
  chip.onclick = () => (need.view ? go(need.view) : runCommand(need.cmd));
}

// approvals requested by Friday (machine actions from the command bar)
F.onApprove((req) => {
  const dlg = $("#approveDlg");
  $("#approveText").textContent = req.action;
  const d = $("#approveDiff"); d.hidden = !req.diff; d.textContent = req.diff || "";
  const answer = (yes) => { F.answerApproval(req.id, yes); dlg.close(); };
  $("#approveYes").onclick = () => answer(true);
  $("#approveNo").onclick = () => answer(false);
  dlg.oncancel = () => F.answerApproval(req.id, false);
  dlg.showModal();
});

// ── the microphone ───────────────────────────────────────────────────────
let liveTimer = null, liveStart = 0, liveMode = null, heardLines = [], pendingBrief = null;
function setListening(state, mode, title, startedAt, sources) {
  const on = state === "live" || state === "starting";
  document.body.classList.toggle("listening", on);
  liveMode = on ? mode : null;
  $("#speakBtn").classList.toggle("on", on && mode === "command");
  $("#recordBtn").classList.toggle("on", on && mode === "meeting");
  $("#speakBtn").disabled = on && mode !== "command";
  $("#recordBtn").disabled = on && mode !== "meeting";
  $("#recordBtn").lastChild.textContent = on && mode === "meeting" ? t("mic.stop") : t("mic.record");
  clearInterval(liveTimer);
  if (on) {
    liveStart = startedAt ? new Date(startedAt).getTime() : Date.now();
    $("#liveWhat").replaceChildren(mode === "meeting" ? `${t("mic.recording")}: ${title || ""}` : t("mic.listening"),
      mode === "meeting" && sources ? h("span", { class: "src", text: sources.them ? "your mic + the call audio" : "your mic only" }) : "");
    $("#suggestBtn").hidden = mode !== "meeting";
    if (state === "starting") { $("#liveHeard").textContent = ""; heardLines = []; $("#assist").hidden = true; $("#liveNotes").value = ""; }
    const tick = () => { const s = Math.floor((Date.now() - liveStart) / 1000); $("#liveClock").textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };
    tick(); liveTimer = setInterval(tick, 1000);
  }
}
let recordWs = () => workspace;
async function startMeeting(title) {
  try { await call("startMeeting", { title: title || "Meeting", workspace: recordWs(), brief: pendingBrief }); recordWs = () => workspace; pendingBrief = null; setListening("starting", "meeting", title || "Meeting"); } catch {}
}
let callCapture = null;
async function audioReady() {
  if (callCapture === null) { try { callCapture = (await call("state")).callCapture; } catch { callCapture = false; } }
  return callCapture;
}
async function askTitleAndRecord() {
  if (!(await audioReady())) {
    return dialog("Transcripts will be poor without Whisper", [
      h("p", { text: "Whisper isn't set up on this PC, so Friday would use Windows' old speech engine. It gets most words wrong with Indian English, Hindi and Hinglish, and only hears your mic." }),
      h("p", {}, h("b", { text: "Fix: " }), "double-click ", h("b", { text: "Setup Whisper.bat" }), " in Friday's folder (one-time, about 600 MB), then restart Friday."),
      h("p", { class: "muted small", text: "Or, after a Teams/Zoom call, use Import MoM, tracker or transcript with the meeting's own transcript file." }),
    ], [{ label: t("cancel") }, { label: "Record anyway", keepOpen: true, run: async () => askTitleAndRecordNow() }]);
  }
  askTitleAndRecordNow();
}
function askTitleAndRecordNow() {
  const inp = h("input", { placeholder: "Meeting name", style: "width:100%" });
  const sel = h("select", {}, ...workspaces.map((w) => h("option", { value: w.id, selected: w.id === workspace, text: w.name })));
  recordWs = () => sel.value;
  dialog(t("m.record"), [inp, h("label", { class: "f" }, "Dashboard", sel), h("p", { class: "muted small", text: "The microphone stays on until you press Stop. Teams/Zoom on headphones? The mic only hears you — import the meeting's transcript afterwards instead." })],
    [{ label: t("cancel") }, { label: t("record"), primary: true, run: async () => startMeeting(inp.value.trim() || "Meeting") }]);
}
async function stopListening() {
  const wasMeeting = liveMode === "meeting";
  $("#stopBtn").disabled = true;
  setListening("stopped"); // mic off now; the transcript finishes in the background
  if (wasMeeting) toast("Stopped. Finishing the transcript…");
  try {
    const r = await call("stopListening");
    if (wasMeeting) { if (r.analysed) afterAnalysis(r); else toast(r.reason || "Stopped. The transcript is saved — summarise it from Meetings."); }
  } catch {} finally { $("#stopBtn").disabled = false; }
}
async function speak() {
  if (liveMode === "command") return;
  try {
    const r = await call("speakCommand");
    if (!r.text) return toast(t("mic.heardNothing"));
    $("#cmdInput").value = r.text;
    runCommand(r.text);
  } catch {}
}
function showAssist({ question, say, points, busy: isBusy }) {
  const box = $("#assist"); box.hidden = false;
  box.replaceChildren(...[
    question ? h("div", { class: "q", text: `Question for you: “${question}”` }) : null,
    isBusy ? h("div", {}, h("span", { class: "busy" }), " Thinking…") : say ? h("div", { class: "say", text: say }) : null,
    points && points.length ? h("ul", {}, ...points.map((p) => h("li", { text: p }))) : null,
    question && !say && !isBusy ? h("button", { class: "btn small primary", onclick: runSuggest, text: "Answer it" }) : null].filter(Boolean));
}
let suggesting = false;
async function runSuggest() {
  if (suggesting || liveMode !== "meeting") return;
  suggesting = true; showAssist({ busy: true });
  try { const r = await call("suggest"); showAssist(r); }
  catch { $("#assist").hidden = true; }
  finally { suggesting = false; }
}
$("#suggestBtn").addEventListener("click", runSuggest);
let notesTimer = null;
$("#liveNotes").addEventListener("input", () => { clearTimeout(notesTimer); notesTimer = setTimeout(() => call("setNotes", $("#liveNotes").value).catch(() => {}), 500); });

async function openBrief(ev) {
  const b = await call("brief", ev);
  const sec = (title, items) => (items.length ? [h("h3", { text: title }), h("ul", {}, ...items)] : []);
  const owe = b.people.flatMap((p) => p.iOwe.map((f) => h("li", {}, h("b", { text: p.name + ": " }), f.what, h("span", { class: "muted", text: ` — ${tl(f)}` }))));
  const owed = b.people.flatMap((p) => p.theyOwe.map((f) => h("li", {}, h("b", { text: p.name + ": " }), f.what, h("span", { class: "muted", text: ` — ${tl(f)}` }))));
  const past = b.past.map((m) => h("li", {}, h("b", { text: `${fmtDate(m.date)} ${m.title}: ` }), clip(m.summary, 220)));
  const mail = b.mail.map((m) => h("li", { text: `${m.kind === "reply" ? "Waiting on your reply" : "You're waiting on"}: ${m.subject} (${m.who})` }));
  const carried = (b.openFromLast || []).map((f) => h("li", {}, h("b", { text: `${f.direction === "mine" ? "You" : f.who || "?"}: ` }), f.what, h("span", { class: "muted", text: ` — ${tl(f)}` })));
  const body = h("div", { class: "brief" },
    h("p", { class: "muted", text: `${ev.start ? new Date(ev.start).toLocaleString("en-IN", { weekday: "long", hour: "2-digit", minute: "2-digit" }) : ""}${b.people.length ? " — with " + b.people.map((p) => p.name).join(", ") : ""}` }),
    ...sec("You owe them", owe), ...sec("They owe you", owed), ...sec("Last time", past), ...sec("Still open from last time", carried), ...sec("Open mail with them", mail),
    !owe.length && !owed.length && !past.length && !mail.length && !carried.length ? h("p", { class: "muted", text: "Nothing open with these people yet." }) : null);
  dialog(`Brief: ${ev.subject}`, [body], [
    { label: t("copy"), keepOpen: true, run: async () => { await navigator.clipboard.writeText(b.text); toast("Copied."); } },
    { label: "Record with this brief", primary: true, run: async () => { pendingBrief = b.text; await startMeeting(ev.subject); } },
  ]);
}

$("#recordBtn").addEventListener("click", () => (liveMode === "meeting" ? stopListening() : askTitleAndRecord()));
$("#speakBtn").addEventListener("click", speak);
$("#stopBtn").addEventListener("click", stopListening);
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && liveMode && !document.querySelector("dialog[open]")) stopListening();
  if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && liveMode === "meeting") { e.preventDefault(); runSuggest(); }
});

// ── command bar ──────────────────────────────────────────────────────────
function showConvo(you, lines) {
  const c = $("#convo");
  if (!c.classList.contains("open")) c.replaceChildren(h("button", { class: "btn ghost small close", onclick: () => c.classList.remove("open"), text: t("close") }));
  if (you) c.append(h("div", { class: "you", text: you }));
  for (const l of lines) c.append(h("pre", { class: l.kind === "meta" ? "meta" : l.kind === "error" ? "err" : "", text: l.text }));
  c.classList.add("open");
  c.scrollTop = c.scrollHeight;
}
async function runCommand(text) {
  if (!text.trim()) return;
  showConvo(text, [{ kind: "meta", text: t("working") }]);
  const c = $("#convo"); const pending = c.lastChild;
  try { const r = await call("command", text); pending.remove(); showConvo("", r.lines.length ? r.lines : [{ kind: "meta", text: "✓" }]); refresh(true); }
  catch (e) { pending.remove(); showConvo("", [{ kind: "error", text: String(e.message || e) }]); }
}
$("#cmdForm").addEventListener("submit", (e) => { e.preventDefault(); const v = $("#cmdInput").value; $("#cmdInput").value = ""; runCommand(v); });

// ── live events from the app ─────────────────────────────────────────────
F.onEvent(({ event, data }) => {
  if (event === "listen") setListening(data.state, data.mode, data.title, data.startedAt, data.sources);
  else if (event === "heard") {
    heardLines.push(data); heardLines = heardLines.slice(-2);
    $("#liveHeard").replaceChildren(...heardLines.flatMap((l, i) => [i ? "\n" : "", l.speaker ? h("span", { class: "spk", text: l.speaker + ": " }) : "", l.text]));
  }
  else if (event === "question") showAssist({ question: data.text });
  else if (event === "brief-due") toast(`${data.event.subject} starts soon — open Today for the brief.`);
  else if (event === "open-brief") openBrief(data.event);
  else if (event === "progress") { if (data && data.label) toast(data.of > 1 ? `${data.label}: ${data.part}/${data.of}` : data.label); }
  else if (event === "meeting") { if (current === "home") refresh(); }
  else if (event === "speakers-unnamed") nameSpeakersDialog(data);
  else if (event === "hotkey" && data.action === "speak") speak();
  else if (event === "hotkey" && data.action === "suggest") runSuggest();
  else if (event === "hotkeys") hotkeys = data;
  else if (event === "error") toast(data.message);
});

let workspaces = [], workspace = null;
function renderSwitch() {
  const box = $("#wsSwitch");
  box.replaceChildren(...workspaces.map((w) => h("button", { role: "radio", "aria-checked": String(w.id === workspace), onclick: async () => {
    if (w.id === workspace) return;
    const st = await call("setWorkspace", w.id); workspace = st.workspace; renderSwitch(); go(current);
  }, text: w.name })));
}
const wsName = () => (workspaces.find((w) => w.id === workspace) || { name: "" }).name;

function refresh(quiet) { if (quiet && !["home", "ledger"].includes(current)) return; go(current); }
async function loadLanguage() {
  const st = await call("state");
  applyLabels();
  workspaces = st.workspaces || []; workspace = st.workspace; renderSwitch();
  if (st.listening) setListening("live", st.listening.mode, st.listening.title, st.listening.startedAt);
  return st;
}
// An error that escapes a handler shouldn't leave the window silently stuck —
// surface it (call() already toasts the errors it catches).
window.addEventListener("error", (e) => { try { toast("Something went wrong: " + ((e && e.message) || "unknown")); } catch {} });
window.addEventListener("unhandledrejection", (e) => { try { toast("Something went wrong: " + ((e && e.reason && (e.reason.message || e.reason)) || "unknown")); } catch {} });

loadLanguage().then((st) => { go("home"); renderHealth(); maybeOnboard(st); });
