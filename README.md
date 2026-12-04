# Friday

A desktop app for Windows that runs on a **local AI model**, so your meetings, mail
and files stay on your PC. Its screens are in English; it understands and writes
**English, Hindi and Hinglish**.

```sh
npm run app          # or double-click "Friday App.bat"
```

**Two dashboards.** A switch at the top flips between **Walmart Vriddhi** and
**Initiatives**. Each has its own ledger, a *who owes what to whom* table (you ↔ each
person, both ways, plus what's between others), its own timeline, meetings and mail.
Items mentioning Walmart or Vriddhi land in Walmart Vriddhi; everything else goes to the
dashboard that's open. Change names or keywords under `workspaces` in `data/profile.json`.

**MoMs and trackers, read exactly.**
- **Import MoM, tracker or transcript** takes:
  - a written MoM with an *Action Items* table (S. No. / Action Item / Owner / Timeline). It is read as written, with no AI.
  - the team's Excel MoM tracker (one tab per team; Theme / Description / Owner / Assigned On / Timeline / Remarks / Status). Re-importing updates timelines and status instead of duplicating.
  - Teams/Zoom transcripts, which go through the AI.
- Timelines are kept as people write them: *Immediate*, *Ongoing*, *Done*, *08-Dec-26*, *14–15 December 2026*, *By 31 March 2027*. Each also gets a real date where there is one, so lateness works.
- "Parul & Manish" makes the item yours, shared with Parul. "Share … with Deepa" means it's owed to Deepa.
- The same task appearing in both the MoM and the tracker shows once.
- The **Timeline** screen lists everything open in date order (late, today and immediate, next 7 days, next 31 days, later, ongoing), with who → whom on every item.

**The app.** A window with a button for every skill:
- **Today** shows a two-sided ledger, *You owe* and *Owed to you*, with today's meetings,
  mail waiting on your reply, and one-click shortcuts.
- **Meetings**: record, import a Teams/Zoom transcript, or paste one; then draft messages,
  email the recap, or add dates to your calendar.
- **Ledger**: add, close and chase items.
- **Mail**: sync Outlook, draft replies, track who you're waiting on.
- **Files**: preview a change, apply it with a copy of the original kept; restore copies.
- **Habits** and **Settings**.
- A command bar takes anything else, typed or spoken.

**Meetings, live.**
- **Both sides of the call.** With Whisper set up (below), *Record meeting* captures your mic and what the PC is playing (the Teams/Zoom/Meet call). Lines are labelled with your name and "Them", and transcribed on this PC, Hindi included. Your mic's copy of the call (when you're on speakers) is removed. Without Whisper it falls back to your mic, English only.
- **What should I say?** Press the button, Ctrl+Enter in the window, or Alt+Shift+S anywhere. Friday reads the last 45 seconds (with the few minutes before as background, plus the brief and your notes) and gives one line to say and up to two extra points. A question aimed at you ("Manish, can you…") is flagged on its own.
- **Brief before the meeting.** Each of today's Outlook meetings has a *Brief* button showing what you owe the attendees, what they owe you, what was discussed last time and what's still open from it, and open mail with them. A reminder pops up 10 minutes before. *Record with this brief* gives the live help that context.

**Set up Whisper (local speech-to-text, once).**
1. Download whisper.cpp for Windows (`whisper-bin-x64.zip` from github.com/ggml-org/whisper.cpp/releases) and unzip it, e.g. to `C:\whisper`.
2. Download a model into the same folder: `ggml-large-v3-turbo-q5_0.bin` (best for Hindi/Hinglish, ~550 MB) or `ggml-small.bin` (faster).
3. In `.env`: `FRIDAY_WHISPER_BIN=C:\whisper\whisper-cli.exe`, `FRIDAY_WHISPER_MODEL=C:\whisper\ggml-large-v3-turbo-q5_0.bin`, and `FRIDAY_WHISPER_LANG=auto` (or `hi` / `en`).
   Settings → Meeting audio shows whether it's working.

**The microphone is off unless you turn it on**: *Record meeting* (Alt+Shift+M) or
*Speak* (Alt+Shift+F) for one command. While it's on, a red bar runs across the window
and the tray icon turns red. Nothing else in the app is red. Closing the window keeps
Friday in the tray with the mic off.

## What Friday does

- **Meetings → summary + actions both ways.** After every meeting you get a summary,
  decisions, and the action items split into **you owe**, **owed to you**, between
  others (FYI), and no owner yet. Each item has a date, a calendar file (.ics) and a
  follow-up you can track and close. Long meetings are read in parts, so the end of a
  one-hour call isn't dropped.
  - `hear meeting` listens on the mic and saves the transcript as it goes (ENTER stops).
  - `minutes <file>` reads a Teams/Zoom/Meet transcript (.vtt, .srt, .docx, .txt).
    Those have real speaker names, so this is the most accurate route for calls.
- **Follow-ups both ways.** `followups`, `i owe`, `owed to me`,
  `waiting on Rahul for the invoice by Friday`, `chase <id>` (drafts a polite reminder),
  `contacts` (per person: you owe them / they owe you).
- **Outlook (classic desktop).** `mail sync` reads Inbox, Sent Items and Calendar. Friday
  works out which mails need your reply, who you're waiting on, deadlines written in the
  text ("by Friday", "kal tak"), and who you talk to most. `draft reply <n>` writes a
  reply in the email's own language. **Friday only saves drafts. It never sends mail.**
- **Dashboard.** The app's Today screen. From the console, `dashboard` writes a page
  version, or open http://127.0.0.1:4917/dashboard while `npm run island` is running.
- **Language.** Type or say commands in Hinglish or Hindi ("kya pending hai", "mujhe kisse
  kya milna hai"). Summaries, replies and drafts come back in the meeting's or email's
  language, or the one you pick in Settings. The app's own screens stay in English.
- **Habits, with permission.** Friday notices what you do after meetings: emailing the
  recap to attendees, updating a tracker file, opening the dashboard. Once the same
  thing has followed 3+ meetings, Friday asks whether to start offering it. After that it
  offers it after each matching meeting and runs it only on your "yes" each time.
  `habits` lists them; `forget habit <id>` stops one.
- **Files, safely.** `edit <file>: replace "old" with "new"`, `append to <file>: …`,
  `create file …`, `open for edit <file.docx>`. Friday shows the change, asks, and
  **copies the original into backups first**. The copy, and any file, is deleted only when
  you say so. `delete <file>` moves it to backups (recoverable); `backups`, `restore <id>`,
  `delete backup <id>`.
- **Also:** machine control in plain English (windows, RAM, apps), screen reading, PDF
  forms, spreadsheets, document summaries, calculator, PII redaction, chat.

Type `help` inside Friday for every command.

## Setup (Windows)

1. Install **Node.js** (LTS) from nodejs.org and **Ollama** from ollama.com, then run `ollama pull qwen3:8b`.
2. `git clone https://github.com/krishet37/assistant.git C:\friday\assistant` (a short folder outside OneDrive).
3. Double-click **Setup Friday.bat**. It installs everything, makes sure Electron really downloaded, creates `.env`, and puts a **Friday** shortcut on the Desktop and in the Start menu.
4. Start Friday from the Desktop icon.

After every `git pull`, double-click **Setup Friday.bat** again. It only fetches what's missing.
In PowerShell, use `npm.cmd` instead of `npm` if scripts are disabled on the PC.

**Local AI (default).** Install [Ollama](https://ollama.com), then:

```sh
ollama pull qwen3:8b          # ~5 GB; qwen3:14b or gemma3:12b give better Hinglish if you have the memory
```

Friday talks to Ollama on `127.0.0.1` only. It refuses remote hosts and Ollama "cloud"
models unless you set `FRIDAY_ALLOW_REMOTE_LLM=1`. To use Claude instead, set
`FRIDAY_LLM=anthropic` and `ANTHROPIC_API_KEY`.

**Outlook.** Needs classic Outlook installed and signed in ("new Outlook" has no
interface Friday can use). If Outlook says *"a program is trying to access e-mail"*,
that's Outlook's own guard: allow it, or ask IT.

```sh
npm run app                   # the Friday app
npm start                     # the console version
npm run island                # floating island + live dashboard at http://127.0.0.1:4917/dashboard
```

## Where your data is

Everything is in `./data` (or `FRIDAY_DATA_DIR`), which is git-ignored:
`records/` (follow-ups), `meetings/` (transcripts), `mail/cache.json` (Outlook cache),
`habits/`, `backups/` (copies of originals), `profile.json`, `dashboard.html`.
The island/dashboard server only answers requests from this PC.

## Known limits

- The laptop-mic route uses Windows' built-in speech engine. It's fine for clear English,
  weak for fast multi-speaker calls, and has **no Hindi**. For Hindi/Hinglish calls, or
  calls on headphones (the mic only hears you), use the meeting app's transcript with
  `minutes <file>`.
- A local 8B model is noticeably weaker than Claude on long, messy, code-mixed meetings:
  expect more missed or mis-assigned action items. A 14B–30B model closes much of the gap.
- Word/Excel files aren't edited in place. Friday backs them up and opens them for you.

## Tests

```sh
npm test
```

Hermetic: fake model, fake Outlook, temp data folder. No real model calls, no mail
touched, no windows opened.
