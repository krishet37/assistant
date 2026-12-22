// Friday's meeting / follow-up / mail / habits / files / language commands.
// scripts/friday.js calls handle() first; anything not handled here falls
// through to the older commands (machine control, documents, chat ...).
//
// io = { say, meta, confirm(question) -> bool, readLine(prompt) -> string|null }

const fs = require("fs");
const path = require("path");
const records = require("../work/records");
const priority = require("../work/priority");
const MC = require("../work/meetingCompanion");
const transcripts = require("../work/transcripts");
const habits = require("../work/habits");
const files = require("../work/safeEdit");
const outlook = require("../work/outlook");
const mailInsights = require("../work/mailInsights");
const profile = require("./profile");
const language = require("./language");
const { outDir } = require("./paths");
const ws = require("./workspaces");

const unquote = (s) => String(s || "").trim().replace(/^["']|["']$/g, "");
const short = (id) => String(id).slice(-6);
const due = (f) => {
  const late = f.when === "overdue" && f.timelineKind !== "ongoing" ? "LATE " : "";
  if (f.timeline) return ` (${late}${f.timeline}${f.due && !/\d/.test(f.timeline) && f.timelineKind !== "immediate" ? `, ${String(f.due).slice(0, 10)}` : ""})`;
  return f.due ? ` (${late}${String(f.due).slice(0, 10)})` : f.dueText ? ` (${f.dueText})` : "";
};

// last mail lists shown, so "draft reply 2" / "track 3" refer to what you saw
const session = { needsReply: [], waitingOn: [] };

// Saving an Outlook DRAFT is auto-approved: a draft is never sent (you review and
// send it yourself in Outlook), and the user just typed the command that drafts
// it, so the typed command is the consent. Any step that actually sends, deletes
// or changes the machine still goes through the real approval prompt.
const saveDraftApprove = async () => true;

async function handle(message, cap, ctx, io) {
  const low = message.toLowerCase().trim();
  const { say, meta, confirm } = io;
  const needModel = () => { if (!ctx.configured) { meta("that needs an AI model — set FRIDAY_LLM=ollama (local) in .env and start Ollama"); return true; } return false; };

  // ── who I am / language ─────────────────────────────────────────────────
  let m;
  if ((m = message.match(/^(?:i am|i'm|my name is|mera naam)\s+(.+?)(?:\s+hai)?$/i)) && looksLikeName(m[1], /^(my name|mera naam)/i.test(low))) {
    const name = m[1].trim();
    profile.save({ name });
    say(`got it — you're ${name}. Meeting items you own will show under "you owe", and what others owe you under "owed to you".`);
    return true;
  }
  if ((m = message.match(/^(?:my (?:e-?mail|email address)s? (?:is|are)|my emails?)\s+(.+)$/i))) {
    const emails = m[1].split(/[\s,;]+/).filter((e) => /@/.test(e)).map((e) => e.toLowerCase());
    const p = profile.load();
    profile.save({ emails: [...new Set([...(p.emails || []), ...emails])] });
    say(`saved: ${emails.join(", ")}`);
    return true;
  }
  if ((m = low.match(/^(?:language|bhasha|lang)\s+(auto|english|en|hindi|hi|hinglish)$/))) {
    const v = { english: "en", en: "en", hindi: "hi", hi: "hi", hinglish: "hinglish", auto: "auto" }[m[1]];
    profile.save({ language: v === "auto" ? null : v });
    say({ en: "OK — I'll answer in English.", hi: "ठीक है — अब मैं हिंदी में जवाब दूँगा।", hinglish: "Theek hai — ab main Hinglish mein reply karunga.", auto: "OK — I'll answer in whatever language you write in." }[v]);
    return true;
  }

  // ── dashboards (workspaces) ─────────────────────────────────────────────
  if ((m = message.match(/^(?:workspace|dashboard|switch to|open)\s+(acme.*|program.*|initiatives?|.+ workspace)$/i))) {
    const w = ws.find(m[1].replace(/\s+workspace$/i, "").replace(/^program$/i, "acme"));
    if (!w) { meta(`dashboards: ${ws.list().map((x) => x.name).join(", ")}`); return true; }
    ws.setCurrent(w.id);
    say(`switched to ${w.name}.`);
    showFollowUps(io);
    return true;
  }
  if (/^(workspaces|dashboards)$/.test(low)) {
    say("Dashboards:\n" + ws.list().map((w) => `  ${w.id === ws.current() ? "▸" : " "} ${w.name}`).join("\n"));
    return true;
  }
  if (/^(who owes (what|whom)|who owes what to whom|people owes)\??$/.test(low)) {
    const r = records.whoOwesWhom({ workspace: ws.current() });
    const me = profile.me().name || "You";
    if (!r.people.length && !r.between.length) { say(`nothing open in ${ws.name(ws.current())}.`); return true; }
    say(`${ws.name(ws.current())} — who owes what to whom:\n` + r.people.map((p) => `  ${p.name}\n${p.iOwe.map((f) => `     ${me} → ${p.name}: ${f.what}${due(f)}`).join("\n")}${p.iOwe.length && p.theyOwe.length ? "\n" : ""}${p.theyOwe.map((f) => `     ${p.name} → ${me}: ${f.what}${due(f)}`).join("\n")}`).join("\n") +
      (r.between.length ? "\n  Between others:\n" + r.between.map((b) => `     ${b.from} → ${b.to}: ${b.what}`).join("\n") : ""));
    return true;
  }

  // ── priority list ─────────────────────────────────────────────────────────
  if (/^(priorities|priority(\s+list)?|top priorities|do first)\??$/.test(low) || /^what (?:should i|to|do i|shall i)\s+(?:do|tackle|focus on|work on|start with)(?:\s+(?:first|next|now|today))?\??$/.test(low)) {
    showPriorities(io);
    return true;
  }
  if ((m = message.match(/^vip\s+(add|remove|rm|clear|list)\b\s*(.*)$/i)) || /^vips$/.test(low)) {
    const action = m ? m[1].toLowerCase() : "list";
    const name = m ? m[2].trim() : "";
    const p = profile.load();
    let vips = Array.isArray(p.vips) ? p.vips.slice() : [];
    if (action === "add" && name) { if (!vips.some((v) => v.toLowerCase() === name.toLowerCase())) vips.push(name); profile.save({ vips }); say(`added ${name} to your VIPs — their items now rank higher.`); }
    else if ((action === "remove" || action === "rm") && name) { vips = vips.filter((v) => v.toLowerCase() !== name.toLowerCase()); profile.save({ vips }); say(`removed ${name} from your VIPs.`); }
    else if (action === "clear") { profile.save({ vips: [] }); say("cleared your VIP list."); }
    else { say(vips.length ? "VIPs (their items rank higher):\n" + vips.map((v) => `  • ${v}`).join("\n") : 'no VIPs yet — add one with  "vip add <name>"'); }
    return true;
  }
  if ((m = message.match(/^(?:project weight|priority project)\s+(.+?)\s+(\d{1,3})$/i))) {
    const w = ws.find(m[1]);
    if (!w) { meta(`which project? one of: ${ws.list().map((x) => x.name).join(", ")}`); return true; }
    const p = profile.load();
    const pw = { ...(p.projectWeights || {}) };
    pw[w.id] = Number(m[2]);
    profile.save({ projectWeights: pw });
    say(`${w.name} priority weight set to ${m[2]} (0–100). Its open items now rank higher.`);
    return true;
  }

  // ── person aliases ("AT" means "Avery Taylor") ───────────────────────────
  if (/^aliases$/.test(low)) {
    const l = require("../work/aliases").list();
    say(l.length ? "Aliases:\n" + l.map((x) => `  ${x.from} → ${x.to}`).join("\n") : 'no aliases yet — add one with  "alias AT = Avery Taylor"');
    return true;
  }
  if ((m = message.match(/^alias\s+(?:remove|rm|forget)\s+(.+)$/i))) {
    const r = require("../work/aliases").forget(m[1].trim());
    say(r.removed ? `forgot alias "${m[1].trim()}".` : `no alias "${m[1].trim()}".`);
    return true;
  }
  if ((m = message.match(/^alias\s+(?:add\s+)?(.+?)\s*(?:=|->|:|\bis\b|\bas\b)\s*(.+)$/i))) {
    const r = require("../work/aliases").learn(m[1].trim(), m[2].trim());
    say(r.ok ? `got it — "${r.from}" means ${r.to}.` : "couldn't add that alias (a name can't alias itself or a placeholder).");
    return true;
  }

  // ── health + feedback export ──────────────────────────────────────────────
  if (/^(health|status check|setup status)$/.test(low)) {
    const p = profile.load();
    let wh = { ok: false }; try { wh = require("../desktop/whisper").config(); } catch {}
    let mailAt = null; try { const c = outlook.load(); mailAt = c ? c.syncedAt : null; } catch {}
    let voice = false; try { voice = !!require("../desktop/voiceprint").loadOwner(); } catch {}
    say([`name: ${profile.me().name ? "set" : "not set"}`, `Whisper: ${wh.ok ? "on" : "off"}`, `mail: ${mailAt ? "synced " + String(mailAt).slice(0, 10) : "not synced"}`, `backup: ${p.lastBackup ? "last " + String(p.lastBackup).slice(0, 10) : "none"}${process.env.FRIDAY_BACKUP_DIR ? "" : " (this PC only)"}`, `voice: ${voice ? "enrolled" : "not taught"}`].join(" · "));
    return true;
  }
  if (/^export (eval|corrections|feedback)( cases)?$/.test(low)) {
    const fs = require("fs"), path = require("path"), FE = require("../work/feedbackExport");
    const dir = path.join(require("./paths").ROOT, "eval", "cases"); fs.mkdirSync(dir, { recursive: true });
    let written = 0, skipped = 0;
    for (const r of records.listRecords().filter((x) => x.kind === "meeting")) {
      let tx = ""; try { if (r.transcriptPath && fs.existsSync(r.transcriptPath)) tx = fs.readFileSync(r.transcriptPath, "utf8"); } catch {}
      if (!tx) { skipped++; continue; }
      const fus = records.listFollowUps({ status: "all" }).filter((f) => f.sourceId === r.id);
      try { fs.writeFileSync(path.join(dir, `meeting-${r.id}.json`), JSON.stringify(FE.toEvalCase({ ...r, transcript: tx }, fus), null, 2)); written++; } catch { skipped++; }
    }
    say(written ? `wrote ${written} eval case(s) to eval/cases (skipped ${skipped}). run: node scripts/eval-extraction.js` : "no meetings with a saved transcript to export yet.");
    return true;
  }

  // ── confirm low-confidence items ────────────────────────────────────────
  if ((m = message.match(/^confirm\s+(all|.+)$/i))) {
    if (/^all$/i.test(m[1].trim())) { const items = records.listUnconfirmed({ workspace: ws.current() }); items.forEach((f) => records.confirmFollowUp(f.id)); say(`confirmed ${items.length} item(s).`); return true; }
    const r = records.confirmFollowUp(m[1].trim());
    if (r.error) meta(r.error + ' — tip: run "confirm" to see the ids, or "confirm all"'); else say(`confirmed: "${r.followUp.what}".`);
    return true;
  }
  if (/^(confirm|review|to confirm|unconfirmed|needs? (a )?check|what needs checking)\??$/.test(low)) {
    showUnconfirmed(io);
    return true;
  }
  if (/^(rollup|projects|project (?:rollup|summary|status)|by project|where do things stand)\??$/.test(low)) {
    const PR = require("../work/projectRollup");
    say(PR.render(PR.rollup()));
    return true;
  }
  if (/^(weekly(?: status)?(?: report)?|status report|weekly summary|what did i (?:get )?done this week)\??$/.test(low)) {
    const WR = require("../work/weeklyReport");
    say(WR.render(WR.report()));
    return true;
  }
  if (/^(carry[- ]?overs?|carried[- ]over|recurring(?: items?)?|slipping|what(?:'s| is)? slipping|what keeps (?:slipping|coming up|carrying over)|loose ends(?: across meetings)?)\??$/.test(low)) {
    const MSE = require("../work/meetingSeries");
    say(MSE.render(MSE.fromRecords(require("../work/records").listRecords())));
    return true;
  }
  if ((m = message.match(/^(?:prep(?: for)?|dossier(?: for)?|1:1 with|one on one with|brief me on)\s+(.{1,40}?)\??$/i))) {
    const PD = require("../work/personDossier");
    say(PD.render(PD.dossier(m[1].trim())));
    return true;
  }
  if (/^(scan mail|find actions?(?: in| from) mail|mail actions?|pull actions? from mail)\??$/.test(low)) {
    let cache = null; try { cache = outlook.load(); } catch {}
    if (!cache) { meta('mail isn\'t synced — say "mail sync" first'); return true; }
    const items = require("../work/mailActions").scan(cache, { isMe: (x) => profile.isMe(x) });
    if (!items.length) { say("no clear commitments found in recent mail."); return true; }
    let added = 0;
    for (const it of items) { const r = records.addFollowUp({ direction: it.direction, who: it.who || null, what: it.what, due: it.timeline || it.due || null, source: "mail" }); if (r && !r.error && !r.duplicate) added++; }
    say(`found ${items.length} commitment(s) in mail; added ${added} to the ledger (a best guess — edit or close any that aren't right).`);
    return true;
  }
  if (/^back ?up( now)?$/.test(low)) {
    const r = require("../work/backup").backupNow();
    say(r.ok ? `backed up ${r.files} file(s) to ${r.path}` : "backup failed: " + (r.error || ""));
    return true;
  }
  if ((m = message.match(/^merge\s+(\S+)\s+into\s+(\S+)$/i)) || (m = message.match(/^merge\s+(\S+)\s+(\S+)$/i))) {
    const into = /\binto\b/i.test(message);
    const keep = into ? m[2] : m[1], drop = into ? m[1] : m[2];
    const r = records.mergeFollowUps(keep, drop);
    if (r.error) meta(r.error); else say(`merged — kept "${r.what}" [id ${short(r.keptId)}], dropped ${short(r.dropped)}.`);
    return true;
  }

  // ── meetings ────────────────────────────────────────────────────────────
  if ((m = message.match(/^(?:hear|listen to|record)(?: a| the| my)? (?:meeting|call|lecture)(?:\s+(.+))?$/i))) {
    return hearMeeting(cap, ctx, io, (m[1] || "").replace(/\b\d+\s*min(ute)?s?\b/i, "").trim() || "meeting");
  }
  if ((m = message.match(/^(?:minutes|import)\s+(.+)$/is)) || /^(meeting minutes|summari[sz]e (this|the) meeting)\b/i.test(low)) {
    if (needModel()) return true;
    let arg = m ? m[1].trim() : message.replace(/^(meeting minutes|summari[sz]e (this|the) meeting)\s*/i, "");
    let text = arg, title = "meeting", source = "pasted transcript", saved;
    const rec = arg.match(/^recording\s+(\S+)/i);
    if (rec) {
      const hit = transcripts.list({ limit: 200 }).find((x) => x.id.endsWith(rec[1]) || x.id.startsWith(rec[1]));
      if (!hit) { meta(`no recording '${rec[1]}' — type "recordings" to see them`); return true; }
      text = transcripts.read(hit.id); title = hit.title; source = "recording"; saved = { id: hit.id, file: path.join(transcripts.root(), hit.id, "transcript.txt") };
    } else if (fs.existsSync(unquote(arg)) && /\.(xlsx|xlsm)$/i.test(unquote(arg))) {
      const r = require("../work/trackerImport").importFile(unquote(arg), { workspace: ws.current() });
      say(`tracker imported into ${ws.name(ws.current())}: ${r.added} new, ${r.updated} updated, ${r.unchanged} unchanged (${r.sheets.join(", ")}).`);
      return true;
    } else if (fs.existsSync(unquote(arg))) {
      const file = unquote(arg);
      text = transcripts.readTranscriptFile(file); title = path.basename(file, path.extname(file)); source = `file ${path.basename(file)}`;
    }
    if (!text || text.trim().length < 20) { meta("give me the transcript: minutes <file.vtt|.docx|.txt> or paste the text"); return true; }
    if (!saved) saved = transcripts.saveCopy(text, { title, source });
    await analyzeAndPresent(cap, ctx, io, text, { source, transcriptPath: saved.file, transcriptId: saved.id });
    return true;
  }
  if (/^(recordings|transcripts|meetings)$/.test(low)) {
    const list = transcripts.list({ limit: 15 });
    if (!list.length) { say("no meeting transcripts saved yet."); return true; }
    say("Saved meeting transcripts:\n" + list.map((t) => `  • ${t.id}${t.status === "recording" ? "  (interrupted — say: minutes recording " + t.id.slice(0, 15) + ")" : ""}`).join("\n"));
    return true;
  }
  if (/^draft notifications?$/.test(low)) {
    if (needModel()) return true;
    const last = records.lastMeeting();
    if (!last || !last.analysis) { meta("no saved meeting to draft from yet."); return true; }
    const r = await cap.meetingExtras.draftNotifications(last.analysis, { language: language.preference() === "auto" ? last.language : language.preference() });
    if (!r.messages.length) { say(`nobody needs to be informed from "${last.title}".`); return true; }
    say(`Messages to send after "${last.title}":\n\n` + r.messages.map((x, i) => `${i + 1}. To ${x.who}${x.channel ? ` [${x.channel}]` : ""}:\n${x.text}`).join("\n\n"));
    if (process.platform === "win32" && (await confirm("save these as drafts in Outlook? (y/n)"))) {
      for (const x of r.messages) {
        const to = lookupEmail(x.who);
        const d = await outlook.createDraft({ to: to || "", subject: `${last.title} — update`, body: x.text, approve: saveDraftApprove });
        meta(d.ok ? `draft for ${x.who}${to ? ` <${to}>` : " (add the address)"} saved in Outlook → Drafts` : `couldn't save the draft for ${x.who}: ${d.error || "declined"}`);
      }
    }
    return true;
  }
  if ((m = message.match(/^(?:pre-?brief|before meeting with|prep for)\s+(.+)$/i))) {
    const names = m[1].split(/,|\band\b|\baur\b/).map((s) => s.trim()).filter(Boolean);
    const contacts = require("../work/contacts");
    const out = names.map((n) => contacts.render(contacts.person(n)));
    say(out.join("\n\n"));
    return true;
  }

  // ── follow-ups, both ways ───────────────────────────────────────────────
  if (/^(follow[- ]?ups?|what('?s| is) (still )?(open|pending|due)\??)$/.test(low)) { showFollowUps(io); return true; }
  if (/^(i owe|what do i owe\??|my (tasks|to-?dos?))$/.test(low)) { showList(io, "mine", "You owe"); return true; }
  if (/^(owed to me|who owes me( what)?\??|waiting on( others)?|what am i waiting (on|for)\??)$/.test(low)) { showList(io, "theirs", "Owed to you"); return true; }
  if ((m = message.match(/^(?:waiting on|waiting for)\s+(.+?)\s+(?:for|about|to send|re)\s+(.+?)(?:\s+(?:by|before|till|until)\s+(.+?))?(?:\s+tak)?$/i)) ||
      (m = message.match(/^(.+?)\s+owes me\s+(.+?)(?:\s+(?:by|before|till|until)\s+(.+))?$/i))) {
    const r = records.addFollowUp({ direction: "theirs", who: m[1].trim(), what: m[2].trim(), due: m[3] || null, workspace: ws.current() });
    if (r.error) { meta(r.error); return true; }
    say(`${r.duplicate ? "already tracking" : "tracking"}: ${r.followUp.who} owes you "${r.followUp.what}"${due(r.followUp)}. [id ${short(r.followUp.id)}]`);
    if (m[3] && !r.followUp.due) meta(`couldn't read "${m[3]}" as a date — kept it as text. Use e.g. "Friday", "12 Dec", "kal".`);
    return true;
  }
  if ((m = message.match(/^(?:remind me to |i need to |i have to )?(?:follow[- ]?up with|follow[- ]?up|chase|ping|reply to|get back to)\s+(.+?)(?:\s+(?:about|on|re|regarding|for)\s+(.+?))?(?:\s+(?:by|before|till|until)\s+(.+?))?$/i)) && !isChaseId(low)) {
    const who = m[1].trim(), what = (m[2] || `follow up with ${who}`).trim();
    const r = records.addFollowUp({ direction: "mine", who, what, due: m[3] || null, channel: "email", workspace: ws.current() });
    if (r.error) { meta(r.error); return true; }
    say(`${r.duplicate ? "already on your list" : "tracked"}: you owe ${who} "${r.followUp.what}"${due(r.followUp)}. [id ${short(r.followUp.id)}]`);
    if (m[3] && !r.followUp.due) meta(`couldn't read "${m[3]}" as a date — kept it as text.`);
    return true;
  }
  if ((m = low.match(/^(done|close|reopen)\s+(\S+)$/))) {
    const r = m[1] === "reopen" ? records.reopen(m[2]) : records.markDone(m[2]);
    say(r.error ? r.error : `${m[1] === "reopen" ? "reopened" : "closed"}: ${r.followUp.what}`);
    return true;
  }
  if (isChaseId(low) && (m = low.match(/^chase\s+(\S+)$/))) {
    if (needModel()) return true;
    const g = records.getFollowUp(m[1]);
    if (g.error) { meta(g.error); return true; }
    const f = g.followUp;
    if (f.direction !== "theirs") { meta("that's something you owe, not something owed to you."); return true; }
    const lang = language.preference() === "auto" ? "en" : language.preference();
    const r = await draftChaser(f, lang);
    say(`Reminder for ${f.who}:\n\n${r.body}`);
    if (process.platform === "win32" && (await confirm("save it as a draft in Outlook? (y/n)"))) {
      const to = lookupEmail(f.who);
      const d = await outlook.createDraft({ to: to || "", subject: r.subject || `Following up: ${f.what}`, body: r.body, approve: saveDraftApprove });
      meta(d.ok ? `saved in Outlook → Drafts${to ? ` (to ${to})` : " — add the address"}. Friday never sends.` : "couldn't save the draft: " + (d.error || "declined"));
    }
    return true;
  }
  if (/^contacts$/.test(low)) {
    const ppl = cap.contacts.people().filter((p) => !profile.isMe(p.name));
    if (!ppl.length) { say("no one on your list yet."); return true; }
    say("People:\n" + ppl.map((p) => `  • ${p.name} — you owe ${p.iOwe || 0}, they owe you ${p.theyOwe || 0}${p.overdue ? ` (${p.overdue} overdue)` : ""}`).join("\n"));
    return true;
  }

  // ── Outlook mail ────────────────────────────────────────────────────────
  if (/^(mail|email|outlook) sync$|^sync (mail|outlook|email)$/.test(low)) {
    meta("reading Outlook (Inbox, Sent Items, Calendar) — this can take a minute…");
    try {
      const c = await outlook.sync();
      const ins = mailInsights.analyze(c, { me: profile.me() });
      session.needsReply = ins.needsReply; session.waitingOn = ins.waitingOn;
      say(`synced ${c.inbox.length} received + ${c.sent.length} sent mails (last ${c.days} days), ${c.calendar.length} calendar items.\n` +
        `  ${ins.needsReply.length} need your reply · waiting on ${ins.waitingOn.length} · ${ins.calendar.today.length} meetings today`);
      meta('say "mail needs reply", "mail waiting", or "dashboard".');
    } catch (e) { meta(e.message); }
    return true;
  }
  if (/^(mail|inbox)$|^mail (needs reply|to answer|reply)$|^needs reply$/.test(low)) {
    const ins = insights(io); if (!ins) return true;
    session.needsReply = ins.needsReply;
    if (!ins.needsReply.length) { say("no mail is waiting on your reply. 🎉"); return true; }
    say("Mails that need your reply:\n" + ins.needsReply.slice(0, 15).map((x, i) => `  ${i + 1}. ${x.subject} — ${x.from} · ${x.ageHours}h ago${x.deadline ? ` · due ${x.deadline}${x.overdue ? " (OVERDUE)" : ""}` : ""}${x.cc ? " · cc" : ""}${x.language !== "en" ? ` · ${language.NAMES[x.language]}` : ""}`).join("\n"));
    meta('"draft reply <n> [what you want to say]" · "track <n>"');
    return true;
  }
  if (/^mail waiting$|^(waiting on replies|who hasn'?t replied\??)$/.test(low)) {
    const ins = insights(io); if (!ins) return true;
    session.waitingOn = ins.waitingOn;
    if (!ins.waitingOn.length) { say("nobody owes you a reply right now."); return true; }
    say("You're waiting on:\n" + ins.waitingOn.slice(0, 15).map((x, i) => `  ${i + 1}. ${x.who} — ${x.subject} · ${x.waitingDays}d${x.deadline ? ` · due ${x.deadline}` : ""}`).join("\n"));
    meta('"track waiting <n>" adds one to your "owed to you" list');
    return true;
  }
  if ((m = message.match(/^draft (?:a )?reply\s+(\d+)(?:\s+(.+))?$/i))) {
    if (needModel()) return true;
    const x = session.needsReply[Number(m[1]) - 1];
    if (!x) { meta('say "mail needs reply" first, then pick a number'); return true; }
    const thread = mailInsights.threadText(outlook.load(), x.conv, x.id);
    const lang = language.preference() === "auto" ? x.language : language.preference();
    const d = await cap.mail.draftReply(thread, { intent: m[2] || "", language: lang });
    say(`Draft reply (${language.NAMES[lang]}) to "${x.subject}":\n\n${d.body}`);
    if (process.platform === "win32" && (await confirm("save it as a reply draft in Outlook? (y/n)"))) {
      const r = await outlook.createDraft({ replyTo: x.id, replyAll: false, subject: x.subject, body: d.body, approve: saveDraftApprove });
      meta(r.ok ? r.note : "couldn't save it: " + (r.error || "declined"));
    }
    return true;
  }
  if ((m = low.match(/^track (waiting )?(\d+)$/))) {
    const list = m[1] ? session.waitingOn : session.needsReply;
    const x = list[Number(m[2]) - 1];
    if (!x) { meta(`say "${m[1] ? "mail waiting" : "mail needs reply"}" first`); return true; }
    const r = m[1]
      ? records.addFollowUp({ direction: "theirs", who: x.who, what: `reply on "${x.subject}"`, due: x.deadline, channel: "email", source: "mail", ref: x.id, subject: x.subject })
      : records.addFollowUp({ direction: "mine", who: x.from, what: `reply to "${x.subject}"`, due: x.deadline, channel: "email", source: "mail", ref: x.id, subject: x.subject });
    say(`${r.duplicate ? "already tracked" : "tracked"} [id ${short(r.followUp.id)}]`);
    return true;
  }

  // ── dashboard ───────────────────────────────────────────────────────────
  if (/^(dashboard|my dashboard|open dashboard)$/.test(low)) {
    const file = cap.dashboard.writeFile();
    say(`dashboard saved: ${file}`);
    if (process.platform === "win32") { try { require("child_process").spawn("cmd", ["/c", "start", "", file], { detached: true, stdio: "ignore", windowsHide: true }).unref(); } catch {} }
    meta("live version (refreshes on reload): npm run island → http://127.0.0.1:4917/dashboard");
    return true;
  }

  // ── habits ──────────────────────────────────────────────────────────────
  if (/^(habits|my habits)$/.test(low)) {
    habits.refresh();
    const all = habits.loadHabits();
    if (!all.length) { say("I haven't noticed any after-meeting habits yet (I need to see the same thing after at least 3 meetings)."); return true; }
    for (const h of all.filter((x) => x.status === "new")) await askToLearn(h, io);
    const ok = habits.loadHabits().filter((x) => x.status === "approved");
    say(ok.length ? "Habits I'll offer after meetings (I always ask first):\n" + ok.map((h) => `  • ${habits.describe(h)}  [${short(h.id)}]`).join("\n") : "No habits approved.");
    meta('"forget habit <id>" stops offering one');
    return true;
  }
  if ((m = low.match(/^forget habit\s+(\S+)$/))) {
    const r = habits.forget(m[1]);
    say(r.error || `OK — I won't offer "${r.habit.label}" again.`);
    return true;
  }

  // ── files: edit with a backup copy ──────────────────────────────────────
  const approveFile = async (d) => { if (d && d.diff) console.log(d.diff.split("\n").slice(0, 40).map((l) => "    " + l).join("\n")); return confirm(`${d.action}? (y/n)`); };
  const keepBackup = async (b) => !(await confirm(`done. A copy of the original is in Friday's backups [${short(b.id)}]. Delete that copy now? (y/N)`));
  const report = (r, okMsg) => { if (r.error) meta(r.error); else if (r.declined) meta("OK — nothing changed."); else if (r.unchanged) say("nothing to change."); else say(okMsg(r)); };
  if ((m = message.match(/^(?:edit|update|change)\s+(.+?):\s*replace\s+["“](.+?)["”]\s+with\s+["“]([\s\S]*?)["”](\s+everywhere)?$/i))) {
    report(await files.edit(m[1], { op: "replace", find: m[2], with: m[3], all: !!m[4] }, { approve: approveFile, keepBackup }), (r) => `updated ${r.path}${r.backup ? `  (original kept: backup ${short(r.backup.id)})` : ""}`);
    return true;
  }
  if ((m = message.match(/^(append|add|prepend)\s+to\s+(.+?):\s*([\s\S]+)$/i))) {
    report(await files.edit(m[2], { op: /prepend/i.test(m[1]) ? "prepend" : "append", text: m[3] }, { approve: approveFile, keepBackup }), (r) => `updated ${r.path}${r.backup ? `  (original kept: backup ${short(r.backup.id)})` : ""}`);
    return true;
  }
  if ((m = message.match(/^(?:create|new) file\s+(.+?):\s*([\s\S]*)$/i))) {
    report(await files.create(m[1], m[2], { approve: (d) => confirm(`${d.action}? (y/n)`) }), (r) => `created ${r.path}`);
    return true;
  }
  if ((m = message.match(/^open (?:for edit|to edit)\s+(.+)$/i))) {
    report(await files.openForEdit(m[1], { approve: (d) => confirm(`${d.action}? (y/n)`) }), (r) => `opened ${path.basename(r.path)} — the original is kept as backup ${short(r.backup.id)}`);
    return true;
  }
  if ((m = message.match(/^delete (?:file\s+)?(.+\.[a-z0-9]{1,5})$/i)) && !/^delete backup/i.test(low)) {
    report(await files.remove(m[1], { approve: (d) => confirm(`${d.action}? (y/n)`) }), (r) => `deleted ${path.basename(r.path)} — recoverable with: restore ${short(r.backup.id)}`);
    return true;
  }
  if (/^backups$/.test(low)) {
    const list = files.list().slice(0, 25);
    say(list.length ? "Backups (copies of originals):\n" + list.map((b) => `  • [${short(b.id)}] ${b.original}  — ${b.at.slice(0, 16).replace("T", " ")} · ${b.reason}${b.status !== "kept" ? ` · ${b.status}` : ""}`).join("\n") : "no backups.");
    meta('"restore <id>" · "delete backup <id>"');
    return true;
  }
  if ((m = low.match(/^restore\s+(\S+)$/))) { report(await files.restore(m[1], { approve: (d) => confirm(`${d.action}? (y/n)`) }), (r) => `restored ${r.path}${r.savedCurrent ? ` (the version it replaced is backup ${short(r.savedCurrent.id)})` : ""}`); return true; }
  if ((m = low.match(/^delete backup\s+(\S+)$/))) { report(await files.deleteBackup(m[1], { approve: (d) => confirm(`${d.action}? This can't be undone. (y/n)`) }), () => "backup deleted."); return true; }
  if ((m = message.match(/^(?:show|view|cat)\s+(.+\.[a-z0-9]{1,5})$/i))) {
    const f = path.resolve(unquote(m[1]));
    if (!require("../desktop/fileOps").withinAllowed(f)) { meta("that's outside the folders Friday may read"); return true; }
    if (!fs.existsSync(f)) { meta("no such file: " + f); return true; }
    const txt = files.OFFICE_EXT.has(path.extname(f).toLowerCase()) ? require("../work/documents").read(f).text : fs.readFileSync(f, "utf8");
    say(txt.split(/\r?\n/).slice(0, 40).map((l, i) => `${String(i + 1).padStart(3)}  ${l}`).join("\n") + (txt.split(/\r?\n/).length > 40 ? "\n  …" : ""));
    return true;
  }
  if ((m = message.match(/^find files?\s+(.+?)(?:\s+in\s+(.+))?$/i))) {
    const roots = m[2] ? [unquote(m[2])] : require("../sandbox/fileAccess").allowedRoots().filter((r) => fs.existsSync(r));
    const hits = roots.flatMap((r) => { const x = require("../desktop/fileOps").findFiles(r, m[1], { max: 30 }); return x.files || x.matches || x.results || []; });
    say(hits.length ? hits.slice(0, 30).map((h) => "  • " + (h.path || h)).join("\n") : "nothing found.");
    return true;
  }

  return false;
}

// ── helpers ──────────────────────────────────────────────────────────────

// "chase 3f9a2c" (an id on your list) vs "chase Dana about the deck" (a new item)
function isChaseId(low) {
  const m = low.match(/^chase\s+(\S+)$/);
  return !!(m && !records.getFollowUp(m[1]).error);
}

const NOT_NAMES = new Set("not going busy in at on done free back tired ok okay fine good here ready late sick sorry happy confused stuck working trying looking sure new home out off away online available unable able afraid".split(" "));
function looksLikeName(s, explicit) {
  const w = String(s).trim().split(/\s+/);
  if (!w.length || w.length > 4 || NOT_NAMES.has(w[0].toLowerCase())) return false;
  return explicit || w.every((x) => /^[\p{L}][\p{L}.'-]*$/u.test(x));
}

function insights(io) {
  const c = outlook.load();
  if (!c) { io.meta('mail isn\'t synced yet — say "mail sync" (needs classic Outlook on this PC)'); return null; }
  return mailInsights.analyze(c, { me: profile.me() });
}

function lookupEmail(name) {
  const c = outlook.load();
  if (!c || !name) return null;
  const n = String(name).toLowerCase().trim();
  if (/@/.test(n)) return n;
  for (const msg of [...(c.sent || []), ...(c.inbox || [])]) {
    if ((msg.fromName || "").toLowerCase().startsWith(n) && msg.from) return msg.from;
    for (const r of msg.to || []) if ((r.name || "").toLowerCase().startsWith(n) && r.email) return r.email;
  }
  return null;
}

async function draftChaser(f, lang) {
  const llm = require("../llm/client");
  const r = await llm.structured({
    system: "Write a short, polite reminder email asking someone for something they owe the user. Friendly, specific, no guilt-tripping, no invented facts. " + language.instruction(lang),
    prompt: `Person: ${f.who}\nWhat they owe: ${f.what}\n${f.due ? `It was due: ${f.due}\n` : ""}From: ${f.sourceTitle || "a meeting"}\nReturn subject and body.`,
    schema: { type: "object", required: ["subject", "body"], properties: { subject: { type: "string" }, body: { type: "string" } } },
    schemaName: "chaser_email", maxTokens: 600,
  });
  return r;
}

function showPriorities(io, { limit = 12 } = {}) {
  const items = priority.list({ workspace: ws.current(), limit });
  io.meta(`priorities: ${ws.name(ws.current())} — ranked by urgency, who it's for and project`);
  if (!items.length) { io.say("nothing open — you're all caught up. 🎉"); return; }
  const icon = (f) => (f.direction === "theirs" ? "⏳" : f.direction === "unassigned" ? "❓" : "☐");
  io.say(items.map((f, i) => `  ${String(i + 1).padStart(2)}. ${icon(f)} ${f.what}${f.who && f.direction !== "theirs" ? ` → ${f.who}` : ""}${f.direction === "theirs" ? ` (from ${f.who || "?"})` : ""}   — ${f.why}   [id ${short(f.id)}]`).join("\n"));
  io.meta('rank who matters with  "vip add <name>"  ·  a project with  "project weight <name> <0-100>"  ·  close with  done <id>');
}

function showUnconfirmed(io) {
  const items = records.listUnconfirmed({ workspace: ws.current() });
  if (!items.length) { io.say("nothing to confirm — your ledger is clean. ✓"); return; }
  io.meta(`${items.length} item(s) I wasn't sure about:`);
  io.say(items.map((f) => `  ⚠ ${f.what}${f.who ? ` (${f.direction === "theirs" ? "from " : "→ "}${f.who})` : ""}  — ${f.confirm.join("; ")}   [id ${short(f.id)}]`).join("\n"));
  io.meta('confirm one with  "confirm <id>"  ·  all with  "confirm all"  ·  fix with  "edit <id> who=… due=…"');
}

function showFollowUps(io) {
  const s = records.stats({ workspace: ws.current() });
  io.meta(`dashboard: ${ws.name(ws.current())}  (switch with "workspace initiatives" / "workspace acme")`);
  if (!s.open) { io.say("nothing open — you're all caught up. 🎉"); return; }
  io.say(`You owe ${s.iOwe}${s.iOweOverdue ? ` (${s.iOweOverdue} overdue)` : ""} · owed to you ${s.owedToMe}${s.owedToMeOverdue ? ` (${s.owedToMeOverdue} overdue)` : ""}${s.unassigned ? ` · ${s.unassigned} with no owner` : ""}`);
  showList(io, "mine", "YOU OWE", true);
  showList(io, "theirs", "OWED TO YOU", true);
  showList(io, "unassigned", "NO OWNER YET", true);
  const fyi = records.listFollowUps({ direction: "others", workspace: ws.current() }).length;
  if (fyi) io.meta(`(${fyi} item(s) between other people — FYI, not shown)`);
  io.meta("close one with  done <id>  ·  remind someone with  chase <id>");
}

function showList(io, direction, title, quietIfEmpty = false) {
  const items = records.listFollowUps({ direction, workspace: ws.current() });
  if (!items.length) { if (!quietIfEmpty) io.say(`${title}: nothing open.`); return; }
  const line = (f) => direction === "theirs"
    ? `  ⏳ ${f.who || "?"}: ${f.what}${due(f)}${f.daysOpen ? ` · ${f.daysOpen}d` : ""}   [id ${short(f.id)}]`
    : `  ${f.kind === "notify" ? "📣" : f.source === "mail" ? "✉" : "☐"} ${f.what}${f.who && direction === "mine" && f.kind !== "notify" ? ` → ${f.who}` : ""}${due(f)}   [id ${short(f.id)}]`;
  io.say(`${title}:\n` + items.map(line).join("\n"));
}

async function hearMeeting(cap, ctx, io, title) {
  const { meta, say } = io;
  const t = transcripts.start({ title, source: "mic" });
  const maxMin = Number(process.env.FRIDAY_MAX_MEETING_MIN) || 180;
  meta(`listening on the mic — press ENTER to stop (stops by itself after ${maxMin} min). Saved as it goes: ${t.file}`);
  meta("tip: for Teams/Zoom calls on headphones the mic only hears you — import the meeting's transcript instead:  minutes <file.vtt>");
  const h = require("../desktop/listen").startContinuous({
    onReady: () => meta("…ready, listening"),
    onText: (txt) => { t.append(txt); process.stdout.write(require("./theme").meta("  …" + txt + "\n")); },
  });
  const timer = setTimeout(() => h.stop(), maxMin * 60000);
  const ended = await Promise.race([io.readLine("").then(() => "enter"), h.done.then(() => "engine")]);
  clearTimeout(timer);
  h.stop();
  const res = await h.done;
  const text = t.text();
  t.finish();
  if (ended === "engine" && !res.ok) meta("the speech engine stopped: " + (res.error || "unknown") + " — what was heard is saved.");
  if (text.trim().length < 20) { meta("didn't catch enough to work with."); return true; }
  if (!ctx.configured) { meta(`transcript saved (${t.file}); set up the AI model to get the summary.`); return true; }
  await analyzeAndPresent(cap, ctx, io, text, { source: "live meeting (mic)", transcriptPath: t.file, transcriptId: t.id });
  return true;
}

async function analyzeAndPresent(cap, ctx, io, text, { source, transcriptPath, transcriptId }) {
  const { say, meta, confirm } = io;
  const parts = MC.splitTranscript(text, MC.chunkSize()).length;
  if (parts > 1) meta(`long meeting — reading it in ${parts} parts…`);
  const analysis = await MC.analyze(text, { onProgress: (p) => meta(`  part ${p.part}/${p.of}`) });
  const saved = records.saveMeeting(analysis, { source, transcriptPath, workspace: ws.current() });
  if (transcriptId) transcripts.setMeta(transcriptId, { title: analysis.title, recordId: saved.record.id });
  say(MC.renderNotes(analysis));
  const events = MC.toCalendarEvents(analysis);
  if (events.length) {
    const dest = path.join(outDir(), `meeting-${Date.now()}.ics`);
    require("../work/calendar").writeIcs(dest, events, { name: analysis.title });
    meta(`${events.length} dated item(s) → calendar file: ${dest}`);
  }
  if (saved.duplicate) meta("this meeting was already saved — no duplicate follow-ups added.");
  else meta(`saved + ${saved.opened.length} follow-up(s). "followups" shows both ways · "draft notifications" drafts the who-to-inform messages`);
  if (!profile.me().configured) meta('tell me who you are so I can split "you owe" from "owed to you":  i am <your name>');

  if (saved.duplicate) return;
  // habits: log the meeting, ask about newly noticed habits, then offer approved ones
  habits.recordMeeting({ id: saved.record.id, title: analysis.title, attendees: analysis.attendees });
  for (const h of habits.refresh().fresh) await askToLearn(h, io);
  for (const h of habits.forMeeting(analysis.title)) {
    if (await confirm(`you usually ${h.label} after ${h.keyword ? `"${h.keyword}" ` : ""}meetings. Do it now? (y/n)`)) await runHabit(h, saved.record, cap, ctx, io);
  }
}

async function askToLearn(h, io) {
  const yes = await io.confirm(`I noticed: ${habits.describe(h)}. Want me to offer to do this after future meetings? I'll always ask first. (y/n)`);
  habits.decide(h.id, yes);
  io.meta(yes ? "OK — I'll offer it next time." : "OK — I won't suggest that again.");
}

async function runHabit(h, rec, cap, ctx, io) {
  const sig = h.sig;
  if (sig.startsWith("cmd:")) return handle(sig.slice(4), cap, ctx, io);
  if (sig.startsWith("file:")) return handle(`open for edit ${sig.slice(5)}`, cap, ctx, io);
  if (sig.startsWith("mail:")) {
    const att = (rec.attendees || []).map((a) => a.email || lookupEmail(a.name)).filter((e) => e && !profile.isMe(e));
    const to = sig === "mail:recap" ? att.join("; ") : sig.slice(8);
    const body = MC.renderNotes(rec.analysis || {});
    const d = await outlook.createDraft({ to, subject: `${rec.title} — notes & action items`, body, approve: saveDraftApprove });
    io.meta(d.ok ? `saved in Outlook → Drafts${to ? ` (to ${to})` : " — add recipients"}. Review and send it yourself.` : "couldn't save the draft: " + (d.error || "declined"));
  }
}

module.exports = { handle, lookupEmail, session };
