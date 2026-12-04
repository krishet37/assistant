#!/usr/bin/env node
// Friday — a fixed, helpful desktop assistant. Skills only: it controls the
// machine, works with your files and meetings, and chats. It does NOT learn,
// grow, build new tools, or rewrite itself.
//
// Usage:  node scripts/friday.js
// Type a request and press enter. "help" lists what Friday can do; "exit" quits.

require("dotenv").config({ quiet: true });
const readline = require("readline");
const path = require("path");
const fs = require("fs");
const theme = require("../src/friday/theme");
const banner = require("../src/friday/banner");
const { isConfigured } = require("../src/llm/client");
const { createCapabilities } = require("../src/friday/capabilities");

function makeLineReader(rl) {
  let closed = false;
  const pending = [];
  rl.on("line", (l) => pending.push(l));
  rl.on("close", () => (closed = true));
  return (promptText) => {
    if (promptText) process.stdout.write(promptText);
    return new Promise((resolve) => {
      const tryTake = () => {
        if (pending.length) return resolve(pending.shift());
        if (closed) return resolve(null);
        setImmediate(tryTake);
      };
      tryTake();
    });
  };
}

const say = (s) => console.log(`${theme.fridayLabel("friday")}${theme.bold(": ")}${theme.fridayText(s)}`);
const meta = (s) => console.log(theme.meta("  " + s));

const HELP = `Friday can:
  • Control your machine (plain English):
      "arrange my windows side by side"     "free up some RAM"
      "open notepad and type my address"    "close chrome"   "minimize word"
      "save this as my work layout"         "set up my work layout"
  • See your screen:        screen            (what's readable on screen now)
      windows           (list open windows)       sysinfo / netinfo
  • Meetings:
      hear meeting [minutes]   (listen on the mic, then classify + save)
      minutes <file|text>      (classify a transcript you already have)
    → for each: what was discussed, decisions, action items (what/who/when),
      who to inform (who·what·when·how), follow-ups, and a calendar (.ics).
  • Follow-ups (meetings + mails):
      followups                (what's still open — overdue first)
      follow up with <who> about <what> [by <date>]   (track a mail follow-up)
      done <id>                (close a follow-up)
  • People:        contacts            (who you owe things to)
                   contact <name>      (what's open with them)
  • Screen help:   copilot             (look at the screen, offer to fill a form / explain an error)
  • Live captions: caption [to <lang>] (subtitle what's being said on the mic; add "to Hindi" to translate)
  • Recall:        recall <query>      (search files + meetings + mails + follow-ups)
  • Email:         triage <file|text>  (read a thread → asks, deadline, reply owed → track it)
  • Extract:       extract <file>      (pull fields from an invoice/contract/doc)
  • PDF forms:     pdf fields <file>   (list a PDF form's fillable fields)
  • Spreadsheets:           sheet: a,b,c<newline>1,2,3   (CSV → .xlsx)
      read <file.xlsx>  (read a workbook)
  • Documents:              summarize <file>      (PDF/DOCX/TXT → gist + action items)
  • Quick tools:            calc <expression>     redact <text>
  • My day:        my day              (one board: follow-ups, machine health, recent screens)
  • Screen memory: screens             (what you've had on screen)   changed  (what changed since you looked away)
  • Jarvis mode:   jarvis              (hands-free voice: it hears, sees the screen, acts, talks back)
  • Autopilot:     do <goal>           (plans + drives multiple apps to finish it; "preview do <goal>" to see the plan first)
  • Anything else:          just ask — Friday will answer.
Type "exit" to quit.`;

// Pull a contiguous CSV block out of a (possibly prose-wrapped) request.
function extractCsvBlock(text) {
  const lines = String(text || "").split(/\r?\n/);
  const commas = (l) => (l.match(/,/g) || []).length;
  let best = [], cur = [];
  const flush = () => { if (cur.length > best.length) best = cur; cur = []; };
  for (const ln of lines) { if (ln.trim() && commas(ln) >= 1) cur.push(ln); else flush(); }
  flush();
  if (best.length < 2) return null;
  const hc = commas(best[0]);
  if (hc < 1) return null;
  if (best.filter((l) => Math.abs(commas(l) - hc) <= 1).length < best.length * 0.8) return null;
  return best.join("\n");
}

async function main() {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const readLine = makeLineReader(rl);
  const confirm = async (q) => { const a = await readLine(theme.yellow("  " + q + " ")); return a !== null && /^y/i.test(a.trim()); };
  const approve = async (info) => confirm(`allow: ${(info && (info.action || info.what)) || "this machine action"}? (y/n)`);

  const cap = createCapabilities({ approve });
  const configured = isConfigured();
  const history = [];

  console.log("\n" + banner.render() + "\n");
  if (!configured) meta("(no ANTHROPIC_API_KEY set — machine control and local tools work; chat, meeting minutes and document summaries need a key in .env)");
  meta('type "help" to see what I can do, "exit" to quit.\n');

  while (true) {
    const raw = await readLine(theme.youLabel("you") + theme.bold(": "));
    if (raw === null) break;
    const message = raw.trim();
    if (!message) continue;
    if (/^exit$/i.test(message)) break;
    if (/^help$/i.test(message)) { console.log(HELP); continue; }
    if (/^clear$/i.test(message)) { console.clear(); continue; }

    try {
      if (await handle(message, cap, { configured, history, readLine })) continue;
    } catch (e) {
      console.log(theme.fail(`  [something went wrong: ${e.message}]`));
      continue;
    }
  }
  rl.close();
  say("bye.");
}

// Returns true if the message was handled here.
async function handle(message, cap, ctx) {
  const low = message.toLowerCase();

  // --- see the machine ---
  if (/^(screen|what's on( the)? screen|read( the)? screen)$/.test(low)) {
    const r = cap.seeScreen();
    if (r.error) { meta("couldn't read the screen: " + r.error); return true; }
    const items = (r.texts || r.elements || []).slice(0, 25).map((t) => (typeof t === "string" ? t : t.name || t.text)).filter(Boolean);
    say(items.length ? "On screen I can read:\n  • " + items.join("\n  • ") : "(nothing readable on screen right now)");
    return true;
  }
  if (/^windows$/.test(low)) {
    const r = cap.manageWindows.list();
    if (r.error) { meta("couldn't list windows: " + r.error); return true; }
    const ws = (r.windows || []).filter((w) => w.title).slice(0, 20).map((w) => "• " + w.title);
    say(ws.length ? "Open windows:\n  " + ws.join("\n  ") : "(no user windows found)");
    return true;
  }
  if (/^sysinfo$/.test(low)) { say(fmt(cap.systemInfo())); return true; }
  if (/^netinfo$/.test(low)) { say(fmt(cap.networkInfo())); return true; }

  // --- quick tools ---
  if (low.startsWith("calc ")) {
    const r = cap.calc(message.slice(5).trim());
    say(r && r.error ? "couldn't compute that: " + r.error : `= ${r && (r.value !== undefined ? r.value : r.result !== undefined ? r.result : JSON.stringify(r))}`);
    return true;
  }
  if (low.startsWith("redact ")) { const r = cap.redact(message.slice(7)); say(typeof r === "string" ? r : (r.text || JSON.stringify(r))); return true; }

  // --- spreadsheets ---
  if (low.startsWith("sheet:") || /\bmake (a |an )?(spread ?sheet|excel|xlsx)\b/.test(low)) {
    const block = extractCsvBlock(message.replace(/^sheet:/i, ""));
    if (!block) { meta("give me the rows as CSV — e.g.  sheet: name,qty\\n apples,3"); return true; }
    const r = cap.sheets.writeFromCsv(block);
    say(`saved a spreadsheet (${r.rows} rows): ${r.path}`);
    return true;
  }
  if (low.startsWith("read ") && /\.(xlsx|xlsm)$/i.test(low)) {
    const file = message.slice(5).trim().replace(/^["']|["']$/g, "");
    const r = cap.sheets.read(file);
    if (r.error) { meta("couldn't read it: " + r.error); return true; }
    const sheetNames = (r.sheets || []).map((s) => s.name || s).join(", ");
    say(`read ${file} — sheets: ${sheetNames || "(none)"}`);
    return true;
  }

  // --- documents ---
  if (low.startsWith("summarize ")) {
    const target = message.slice(10).trim().replace(/^["']|["']$/g, "");
    if (!ctx.configured) { meta("document summaries need an ANTHROPIC_API_KEY in .env"); return true; }
    const input = fs.existsSync(target) ? target : { text: target };
    const r = await cap.documents.summarize(input);
    const parts = [r.gist || r.summary || ""];
    if (r.keyPoints && r.keyPoints.length) parts.push("\nKey points:\n  • " + r.keyPoints.join("\n  • "));
    if (r.actionItems && r.actionItems.length) parts.push("\nAction items:\n  • " + r.actionItems.map((a) => (a.what || a)).join("\n  • "));
    say(parts.join("\n"));
    return true;
  }

  // --- hear a live meeting on the mic, then classify + save ---
  if (/^(hear|listen( to)?)( a| the| my)? (meeting|call|lecture)/.test(low) || /^hear meeting/.test(low)) {
    if (!ctx.configured) { meta("classifying a meeting needs an ANTHROPIC_API_KEY in .env (the listening itself is free)"); return true; }
    const mins = (low.match(/(\d+)\s*min/) || [])[1];
    const maxSeconds = mins ? Number(mins) * 60 : 300;
    meta(`listening on the mic for up to ${Math.round(maxSeconds / 60)} min — say "stop" or press Ctrl+C in a real meeting. (Windows speech; speak clearly.)`);
    const r = await cap.meeting.run({ maxSeconds, source: "live meeting (mic)", onChunk: (t) => process.stdout.write(theme.meta("  …" + t + "\n")) });
    if (!r.ok) { meta("didn't catch enough to work with: " + (r.error || "no speech")); return true; }
    await presentMeeting(cap, r.analysis, r.saved);
    return true;
  }

  // --- classify a transcript / text you already have ---
  if (low.startsWith("minutes ") || /\b(meeting minutes|summari[sz]e (this|the) meeting)\b/.test(low)) {
    if (!ctx.configured) { meta("meeting classification needs an ANTHROPIC_API_KEY in .env"); return true; }
    let transcript = message.replace(/^minutes\s+/i, "").trim();
    if (fs.existsSync(transcript)) transcript = fs.readFileSync(transcript, "utf8");
    if (transcript.length < 20) { meta("give me the transcript text or a path to it:  minutes <file|text>"); return true; }
    const analysis = await cap.meeting.analyze(transcript);
    const saved = cap.meeting.save(analysis, { source: "transcript" });
    await presentMeeting(cap, analysis, saved);
    return true;
  }

  // --- follow-ups (meetings + mails) ---
  if (/^follow[- ]?ups?$/.test(low) || /^what('?s| is) (still )?(open|pending|due)/.test(low)) {
    presentFollowUps(cap);
    return true;
  }
  if (/^(follow up|followup|chase|remind me to follow up)\b/.test(low)) {
    const m = message.match(/follow[- ]?up (?:with )?(.+?)(?: about (.+?))?(?: by (.+))?$/i) || [];
    const who = (m[1] || "").trim() || null;
    const what = (m[2] || m[1] || message).trim();
    const due = (m[3] || "").trim() || null;
    const r = cap.followups.addMail({ who, what, due });
    if (r.error) { meta(r.error); return true; }
    say(`tracked. I'll keep "${r.followUp.what}"${who ? ` (with ${who})` : ""}${due ? ` due ${due}` : ""} on your open list — type "followups" to see it. [id ${r.followUp.id.slice(-6)}]`);
    return true;
  }
  if (/^done\s+\S+/.test(low)) {
    const idPart = message.slice(5).trim();
    const r = cap.followups.done(idPart);
    say(r.error ? r.error : `closed: ${r.followUp.what}`);
    return true;
  }

  // --- live captions / translation ---
  if (/^caption\b/.test(low) || /^(subtitle|live caption)/.test(low)) {
    const m = message.match(/\bto\s+([a-z]+)\s*$/i);
    const to = m ? m[1] : null;
    if (to && !ctx.configured) { meta("translation needs an ANTHROPIC_API_KEY in .env (captions without translation are free)"); return true; }
    meta(`live captions on the mic${to ? ` → translating to ${to}` : ""}. Speak; silence ends it. (Windows speech.)`);
    const r = await cap.liveCaption({ to, maxSeconds: 120, onCaption: (line) => process.stdout.write(theme.meta("  » ") + (line.translated ? theme.fridayText(line.text) + theme.meta(`  (${line.original})`) : line.text) + "\n") });
    meta(`captured ${r.lines.length} line(s).`);
    return true;
  }

  // --- live screen copilot ---
  if (/^(copilot|watch screen|what('?s| is) actionable)$/.test(low)) {
    const r = await cap.screenCopilot.tick();
    say(r.suggestions.length ? r.suggestions.map((s) => `  (noticed) ${s.text}`).join("\n") : "Nothing on screen needs me right now.");
    return true;
  }

  // --- my day board ---
  if (/^(my day|brief|briefing|good morning)$/.test(low)) {
    try { await cap.screenMemory.capture(); } catch {}
    say(cap.myDay().text);
    return true;
  }

  // --- screen memory / rewind ---
  if (/^screens$/.test(low)) {
    const tl = cap.screenMemory.timeline({ limit: 10 });
    say(tl.length ? "Recent screens:\n" + tl.map((s) => `  • ${String(s.when).slice(11, 16)} ${s.window || "?"} — ${s.preview}`).join("\n") : "(no screens remembered yet — I capture when a window is focused)");
    return true;
  }
  if (/^(changed|what changed)$/.test(low)) {
    say(cap.screenDiff.sinceLookAway({ awayMs: 120000 }).text);
    return true;
  }

  // --- contacts / CRM-lite ---
  if (/^contacts$/.test(low)) {
    const ppl = cap.contacts.people();
    if (!ppl.length) { say("no one on your list yet — follow-ups with a named person show up here."); return true; }
    say("People you owe things to:\n" + ppl.map((p) => `  • ${p.name} — ${p.open} open${p.overdue ? ` (${p.overdue} overdue)` : ""}`).join("\n"));
    return true;
  }
  if (/^(contact|owe|who do i owe)\s+\S+/.test(low)) {
    const name = message.replace(/^(contact|owe|who do i owe)\s+/i, "").trim();
    say(cap.contacts.render(cap.contacts.person(name)));
    return true;
  }

  // --- universal recall ---
  if (/^(recall|find anything|search)\s+\S+/.test(low)) {
    const q = message.replace(/^(recall|find anything|search)\s+/i, "").trim();
    const r = cap.recallAll(q);
    say(require("../src/work/universalRecall").render(r));
    return true;
  }

  // --- email triage ---
  if (/^triage\s+\S+/.test(low) || /^(read|check) (this )?email\b/.test(low)) {
    if (!ctx.configured) { meta("email triage needs an ANTHROPIC_API_KEY in .env"); return true; }
    let thread = message.replace(/^(triage|read email|check email|read this email|check this email)\s*/i, "").trim();
    if (fs.existsSync(thread)) thread = fs.readFileSync(thread, "utf8");
    if (thread.length < 15) { meta("paste the email text or give a path:  triage <file|text>"); return true; }
    const { triage, followUp } = await cap.mail.triageAndTrack(thread);
    const L = [`Subject: ${triage.subject}${triage.from ? `  ·  from ${triage.from}` : ""}`, triage.gist, `Priority: ${triage.priority}${triage.needsReply ? " · reply owed" : ""}${triage.deadline ? ` · by ${triage.deadline}` : ""}`];
    if (triage.asks.length) L.push("Asks:\n  - " + triage.asks.map((a) => a.what).join("\n  - "));
    if (triage.suggestedActions.length) L.push("Suggested: " + triage.suggestedActions.join("; "));
    say(L.join("\n"));
    if (followUp) meta(`tracked a follow-up [id ${followUp.id.slice(-6)}]. Say "draft a reply" and paste the thread to get a draft.`);
    return true;
  }

  // --- autopilot: plan + drive multiple apps to a goal ---
  if (/^(preview )?do\s+\S+/.test(low) && !/^do (it|that|this)\b/.test(low)) {
    if (!ctx.configured) { meta("autopilot's planner needs an ANTHROPIC_API_KEY in .env"); return true; }
    const dry = /^preview /.test(low);
    const goal = message.replace(/^(preview )?do\s+/i, "").trim();
    const r = await cap.autopilot(goal, { dryRun: dry, onState: (s) => process.stdout.write(theme.meta(`  [${s.state}] ${s.sub || ""}\n`)) });
    if (r.dryRun) { say("Plan:\n" + r.plan.map((s, i) => `  ${i + 1}. ${s.app}: ${s.goal}`).join("\n") + `\n\n${r.note}`); return true; }
    if (r.ok) say(`Done — ${r.steps} step(s): ${r.done.map((d) => d.app).join(" → ")}.`);
    else meta(`stopped at ${r.failedAt} (step ${r.atStep})${r.unverified ? " — couldn't confirm it landed" : ""}: ${r.note}`);
    return true;
  }

  // --- Jarvis mode: hands-free voice loop ---
  if (/^(jarvis|hey friday|voice mode)$/.test(low)) {
    if (!ctx.configured) { meta("Jarvis mode's chat needs an ANTHROPIC_API_KEY in .env (listening/acting work without it)"); return true; }
    meta("Jarvis mode — listening on the mic. Speak; say \"stop listening\" to end. (Windows speech.)");
    const r = await cap.jarvis({ greeting: "I'm listening.", onState: (s) => process.stdout.write(theme.meta(`  [${s.state}] ${s.sub || ""}\n`)) });
    meta(`done — ${r.turns} exchange(s).`);
    return true;
  }

  // --- document field extraction ---
  if (/^extract\s+\S+/.test(low)) {
    if (!ctx.configured) { meta("extraction needs an ANTHROPIC_API_KEY in .env"); return true; }
    const target = message.slice(8).trim().replace(/^["']|["']$/g, "");
    let txt = target, kind = null;
    if (fs.existsSync(target)) { try { txt = (await cap.documents.read(target)).text || cap.documents.read(target); } catch { txt = fs.readFileSync(target, "utf8"); } }
    if (typeof txt !== "string") txt = String(txt);
    if (/invoice/i.test(target)) kind = "invoice"; else if (/contract|agreement|nda/i.test(target)) kind = "contract";
    const r = kind === "invoice" ? await cap.docExtract.invoice(txt) : kind === "contract" ? await cap.docExtract.contract(txt) : await cap.docExtract.extract(txt);
    say(Object.entries(r).filter(([, v]) => v != null && (!Array.isArray(v) || v.length)).map(([k, v]) => `  ${k}: ${Array.isArray(v) ? v.join(", ") : v}`).join("\n") || "(no fields found)");
    return true;
  }

  // --- list a PDF form's fields ---
  if (/^pdf fields\s+\S+/.test(low)) {
    const file = message.replace(/^pdf fields\s+/i, "").trim().replace(/^["']|["']$/g, "");
    if (!fs.existsSync(file)) { meta("no such file: " + file); return true; }
    try {
      const fields = await cap.pdfForms.fields(file);
      say(fields.length ? "Fillable fields:\n" + fields.map((f) => `  • ${f.name} (${f.type})${f.options ? ` — ${f.options.join("/")}` : ""}`).join("\n") : "(no fillable form fields in that PDF)");
    } catch (e) { meta("couldn't read the PDF form: " + e.message); }
    return true;
  }

  // --- dry-run preview of a machine goal (says what it WOULD do) ---
  if (/^(preview|dry[- ]?run)\s+\S+/.test(low)) {
    const goal = message.replace(/^(preview|dry[- ]?run)\s+/i, "").trim();
    const p = cap.operateReliability.preview(goal);
    say(`${p.wouldDo}. ${p.note}`);
    return true;
  }

  // --- machine control via the deterministic plain-English router ---
  // (approvals for anything that changes the machine are already gated inside
  // the capability set — it prompts you y/n before it acts.)
  const r = await cap.desktopDo(message);
  if (r && !r.fallback) {
    if (r.ok) say(r.message || "done.");
    else meta("[" + (r.message || "couldn't do that") + "]");
    return true;
  }

  // --- fallback: conversational reply ---
  if (ctx.configured) {
    const reply = await cap.chat(message, ctx.history.slice(-6));
    say(reply);
    ctx.history.push({ role: "user", content: message }, { role: "friday", content: reply });
    return true;
  }
  meta('I\'m not sure how to handle that. Type "help" to see what I can do. (Chat needs an ANTHROPIC_API_KEY in .env.)');
  return true;
}

async function presentMeeting(cap, analysis, saved) {
  say(cap.meeting.renderNotes(analysis));
  const events = cap.meeting.toCalendar(analysis);
  if (events.length) {
    const dest = path.join(process.cwd(), "out", `meeting-${Date.now()}.ics`);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    cap.meeting.writeIcs(dest, events, { name: analysis.title });
    meta(`${events.length} dated item(s) → calendar saved: ${dest}`);
  }
  const extras = require("../src/work/meetingExtras");
  const per = extras.perAttendee(analysis);
  if (per.length) meta("Per person:\n" + extras.renderPerAttendee(per).split("\n").map((l) => "    " + l).join("\n"));
  if (saved && saved.opened) meta(`saved this meeting + ${saved.opened.length} follow-up(s) to your record book — type "followups" any time.`);
  if ((analysis.notifications || []).length) meta(`say "draft notifications" to get ready-to-send messages for the ${analysis.notifications.length} people to inform.`);
}

function presentFollowUps(cap) {
  const items = cap.followups.list({ status: "open" });
  if (!items.length) { say("nothing open — you're all caught up. 🎉"); return; }
  const s = cap.followups.stats();
  const order = ["overdue", "today", "soon", "later", "undated"];
  const labels = { overdue: "OVERDUE", today: "Today", soon: "This week", later: "Later", undated: "No date" };
  const lines = [`You have ${s.open} open follow-up(s)${s.overdue ? ` — ${s.overdue} overdue` : ""}:`];
  for (const b of order) {
    const grp = items.filter((f) => f.when === b);
    if (!grp.length) continue;
    lines.push("\n" + labels[b] + ":");
    for (const f of grp) {
      const tag = f.source === "mail" ? "✉" : f.kind === "notify" ? "📣" : "•";
      lines.push(`  ${tag} ${f.what}${f.who ? ` — ${f.who}` : ""}${f.due ? ` (${String(f.due).slice(0, 10)})` : ""}${f.channel ? ` [${f.channel}]` : ""}   [id ${f.id.slice(-6)}]`);
    }
  }
  lines.push('\n(close one with  done <id>)');
  say(lines.join("\n"));
}

function fmt(o) {
  if (!o) return "(no data)";
  if (typeof o === "string") return o;
  return Object.entries(o)
    .filter(([, v]) => v != null && typeof v !== "object")
    .map(([k, v]) => `  ${k}: ${v}`)
    .join("\n") || JSON.stringify(o, null, 2).slice(0, 800);
}

main().catch((e) => {
  console.error("friday crashed:", e.message);
  process.exit(1);
});
