#!/usr/bin/env node
// Friday — a desktop assistant for Windows. It controls the machine, runs your
// meetings (summary + actions both ways), reads your Outlook mail, works with
// your files (always keeping a copy of the original), speaks English / Hindi /
// Hinglish, and learns your after-meeting habits — which it only ever OFFERS.
// It does not build new tools or rewrite itself.
//
// Usage:  node scripts/friday.js
// Type a request and press enter. "help" lists what Friday can do; "exit" quits.

require("dotenv").config({ quiet: true });
const readline = require("readline");
const path = require("path");
const fs = require("fs");
const theme = require("../src/friday/theme");
const banner = require("../src/friday/banner");
const { isConfigured, describeBackend } = require("../src/llm/client");
const { createCapabilities } = require("../src/friday/capabilities");
const commands = require("../src/friday/commands");
const language = require("../src/friday/language");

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

// Output goes through a sink so the desktop app can capture it (runCommand below).
const consoleSink = {
  say: (s) => console.log(`${theme.fridayLabel("friday")}${theme.bold(": ")}${theme.fridayText(s)}`),
  meta: (s) => console.log(theme.meta("  " + s)),
};
let sink = consoleSink;
const say = (s) => sink.say(s);
const meta = (s) => sink.meta(s);

const HELP = `Friday can:
  • Meetings (summary + actions BOTH ways):
      hear meeting [title]     listen on the mic; ENTER stops. Saved as it goes.
      minutes <file|text>      a transcript you have — Teams/Zoom .vtt, .docx, .txt, or pasted
      recordings               saved transcripts (resume an interrupted one)
      draft notifications      ready-to-send messages for "who to inform" (→ Outlook drafts)
      prebrief <names>         what's open with these people before you meet
  • Follow-ups:   followups                    you owe · owed to you · no owner
                  i owe  /  owed to me
                  follow up with <who> about <what> [by <date>]     (you owe)
                  waiting on <who> for <what> [by <date>]           (they owe you)
                  done <id> · reopen <id> · chase <id>  (drafts a polite reminder)
                  contacts · contact <name>   (you owe them / they owe you)
  • Outlook (classic desktop):
      mail sync                read Inbox + Sent + Calendar (stays on this PC)
      mail needs reply · mail waiting · draft reply <n> [what to say] · track <n>
      Friday only SAVES DRAFTS — it never sends.
  • Dashboard:    dashboard                   your day: owe / owed / mail / calendar
  • Habits:       habits · forget habit <id>  (what you do after meetings — offered, never automatic)
  • Files (a copy of the original is always kept):
      edit <file>: replace "old" with "new" [everywhere]
      append to <file>: <text>    create file <path>: <text>    open for edit <file.docx>
      delete <file> (recoverable) · backups · restore <id> · delete backup <id>
      show <file> · find files <pattern> [in <folder>]
  • Language:     language english|hindi|hinglish|auto   — you can also type commands in Hinglish:
                  "kya pending hai", "mujhe kya karna hai", "mujhe kisse kya milna hai", "dashboard dikhao"
  • Dashboards:   workspace walmart · workspace initiatives · who owes what to whom
  • About you:    i am <your name> · my email is <address>
  • Machine control (plain English): "arrange my windows side by side", "free up some RAM", "close chrome"
      screen · windows · sysinfo · netinfo · do <goal> · preview do <goal>
  • Documents:    summarize <file> · extract <file> · pdf fields <file> · sheet: a,b<newline>1,2 · read <file.xlsx>
  • Email text:   triage <file|text>
  • Other:        my day · screens · changed · copilot · caption [to <lang>] · recall <query> · calc · redact · jarvis
  • Anything else: just ask.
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

  const io = { say, meta, confirm, readLine };

  console.log("\n" + banner.render() + "\n");
  meta("AI: " + describeBackend());
  if (!configured) meta("(no AI model configured — machine control and local tools work; set FRIDAY_LLM=ollama in .env for summaries and chat)");
  if (!cap.profile.me().configured) meta('tip: tell me who you are so meetings split "you owe" from "owed to you":  i am <your name>');
  try { const u = cap.transcripts.unfinished(); if (u.length) meta(`${u.length} meeting recording(s) were interrupted — "recordings" to see them`); } catch {}
  try { const p = cap.habits.pending(); if (p.length) meta(`I noticed ${p.length} new after-meeting habit(s) — say "habits"`); } catch {}
  meta('type "help" to see what I can do, "exit" to quit.\n');

  while (true) {
    const raw = await readLine(theme.youLabel("you") + theme.bold(": "));
    if (raw === null) break;
    const message = language.normalizeCommand(raw.trim());
    if (!message) continue;
    if (/^exit$/i.test(message)) break;
    if (/^help$/i.test(message)) { console.log(HELP); continue; }
    if (/^clear$/i.test(message)) { console.clear(); continue; }

    try {
      const handled = await handle(message, cap, { configured, history, readLine, io });
      try { cap.habits.recordCommand(message.toLowerCase()); } catch {}
      if (handled) continue;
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

  // meetings, follow-ups (both ways), Outlook, dashboard, habits, files, language
  if (await commands.handle(message, cap, ctx, ctx.io)) return true;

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
    if (!ctx.configured) { meta("document summaries need an AI model (FRIDAY_LLM in .env)"); return true; }
    const input = fs.existsSync(target) ? target : { text: target };
    const r = await cap.documents.summarize(input);
    const parts = [r.gist || r.summary || ""];
    if (r.keyPoints && r.keyPoints.length) parts.push("\nKey points:\n  • " + r.keyPoints.join("\n  • "));
    if (r.actionItems && r.actionItems.length) parts.push("\nAction items:\n  • " + r.actionItems.map((a) => (a.what || a)).join("\n  • "));
    say(parts.join("\n"));
    return true;
  }

  // --- live captions / translation ---
  if (/^caption\b/.test(low) || /^(subtitle|live caption)/.test(low)) {
    const m = message.match(/\bto\s+([a-z]+)\s*$/i);
    const to = m ? m[1] : null;
    if (to && !ctx.configured) { meta("translation needs an AI model (FRIDAY_LLM in .env) (captions without translation are free)"); return true; }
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
    if (!ctx.configured) { meta("email triage needs an AI model (FRIDAY_LLM in .env)"); return true; }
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
    if (!ctx.configured) { meta("autopilot's planner needs an AI model (FRIDAY_LLM in .env)"); return true; }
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
    if (!ctx.configured) { meta("Jarvis mode's chat needs an AI model (FRIDAY_LLM in .env) (listening/acting work without it)"); return true; }
    meta("Jarvis mode — listening on the mic. Speak; say \"stop listening\" to end. (Windows speech.)");
    const r = await cap.jarvis({ greeting: "I'm listening.", onState: (s) => process.stdout.write(theme.meta(`  [${s.state}] ${s.sub || ""}\n`)) });
    meta(`done — ${r.turns} exchange(s).`);
    return true;
  }

  // --- document field extraction ---
  if (/^extract\s+\S+/.test(low)) {
    if (!ctx.configured) { meta("extraction needs an AI model (FRIDAY_LLM in .env)"); return true; }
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
  meta('I\'m not sure how to handle that. Type "help" to see what I can do. (Chat needs an AI model (FRIDAY_LLM in .env).)');
  return true;
}

function fmt(o) {
  if (!o) return "(no data)";
  if (typeof o === "string") return o;
  return Object.entries(o)
    .filter(([, v]) => v != null && typeof v !== "object")
    .map(([k, v]) => `  ${k}: ${v}`)
    .join("\n") || JSON.stringify(o, null, 2).slice(0, 800);
}

// For the desktop app: run one typed command and collect what Friday says.
// io must provide confirm(question) and readLine(); say/meta are captured.
async function runCommand(message, cap, { configured, history = [], io }) {
  const lines = [];
  const prev = sink;
  sink = { say: (s) => lines.push({ kind: "say", text: String(s) }), meta: (s) => lines.push({ kind: "meta", text: String(s) }) };
  const capIo = { ...io, say, meta };
  try {
    const msg = language.normalizeCommand(String(message || "").trim());
    if (!msg) return { lines };
    if (/^help$/i.test(msg)) { lines.push({ kind: "say", text: HELP }); return { lines }; }
    await handle(msg, cap, { configured, history, readLine: io.readLine, io: capIo });
    try { cap.habits.recordCommand(msg.toLowerCase()); } catch {}
  } catch (e) {
    lines.push({ kind: "error", text: e.message });
  } finally { sink = prev; }
  return { lines };
}

module.exports = { runCommand, handle, HELP };

if (require.main === module) {
  main().catch((e) => {
    console.error("friday crashed:", e.message);
    process.exit(1);
  });
}
