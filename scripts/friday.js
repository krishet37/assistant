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
  • Meetings:               minutes <file|text>   (transcript → clean minutes + .ics)
  • Spreadsheets:           sheet: a,b,c<newline>1,2,3   (CSV → .xlsx)
      read <file.xlsx>  (read a workbook)
  • Documents:              summarize <file>      (PDF/DOCX/TXT → gist + action items)
  • Quick tools:            calc <expression>     redact <text>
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

  // --- meetings ---
  if (low.startsWith("minutes ") || /\b(meeting minutes|summari[sz]e (this|the) meeting)\b/.test(low)) {
    if (!ctx.configured) { meta("meeting minutes need an ANTHROPIC_API_KEY in .env"); return true; }
    let transcript = message.replace(/^minutes\s+/i, "").trim();
    if (fs.existsSync(transcript)) transcript = fs.readFileSync(transcript, "utf8");
    if (transcript.length < 20) { meta("give me the transcript text or a path to it:  minutes <file|text>"); return true; }
    const min = await cap.meeting.minutes(transcript);
    say(cap.meeting.render(min));
    const events = cap.meeting.toCalendar(min);
    if (events.length) {
      const dest = path.join(process.cwd(), "out", `meeting-${Date.now()}.ics`);
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      cap.meeting.writeIcs(dest, events, { name: min.title });
      meta(`${events.length} dated action item(s) → calendar saved: ${dest}`);
    }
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
