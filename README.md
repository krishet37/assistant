# Friday

A fixed, helpful desktop assistant for Windows. Friday has a set of solid skills
and uses them well — it **does not learn, grow, or build new tools**. What it can
do today is what it can do, full stop.

## What Friday can do

- **Control your machine (plain English).** Arrange and snap windows, free up RAM
  by closing memory hogs, open an app and work inside it, close/minimize/maximize
  apps, and save & restore window layouts. It sees real UI elements (free, via
  Windows UI Automation) and acts on them — anything that changes your machine is
  gated behind a yes/no prompt first.
- **See your screen.** Read what's on screen, list open windows, report system and
  network info.
- **Meetings.** Turn a meeting transcript into clean minutes — summary, decisions,
  action items (with owners and due dates) and topics — and drop dated action
  items into a calendar (`.ics`) you can import anywhere.
- **Spreadsheets & data.** Build a real `.xlsx` from CSV, read a workbook, and
  filter/sort/dedupe/aggregate tabular data.
- **Documents.** Summarize a PDF/DOCX/TXT into a gist, key points and action items.
- **Quick tools.** A calculator, text utilities, and PII redaction.
- **Chat.** Ask it anything; it answers.

## Running it

```sh
npm install
cp .env.example .env      # then add your Anthropic API key
npm start                 # or: node scripts/friday.js
```

Machine control and the offline tools work without an API key. Chat, meeting
minutes and document summaries need an `ANTHROPIC_API_KEY` in `.env`.

Type `help` inside Friday to see everything, `exit` to quit.

### The Dynamic Island (optional)

```sh
npm run island            # HTTP island at http://localhost:4917
npm run island-app        # the Electron overlay + island
```

## What's deliberately NOT here

Friday is intentionally locked. It has no self-improvement loop, no tool- or
agent-building, no autonomous learning, and no code-sourcing. It is a helpful
assistant with a fixed, well-tested skill set — nothing more.

## Tests

```sh
npm test
```

Hermetic suites with injected fakes — no real model calls, no real shell
execution, no windows actually opened.

## Safety

Everything that changes your machine (closing an app, operating a GUI, running a
command) is gated behind an explicit approval. Untrusted content (a meeting
transcript, a document) is quarantined before the model sees it. Your API key
lives only in `.env`, which is git-ignored and never committed.
