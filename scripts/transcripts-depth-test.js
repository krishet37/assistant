// DEPTH battery for transcripts — 23 adversarial scenarios. A meeting transcript is
// saved live (so a crash never loses it) and app-exported files (VTT/SRT/JSON) are
// read into clean "Speaker: text" lines. Covers the live lifecycle, meta status,
// and the VTT/SRT/JSON parsing quirks (voice tags, cue colons, tag stripping,
// speaker-run merging, skipped headers/timestamps). No model.
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "friday-tx-"));
process.env.FRIDAY_DATA_DIR = TMP;
const TX = require("../src/work/transcripts");

let pass = 0, fail = 0;
const T = (name, fn) => { try { fn(); pass++; } catch (e) { fail++; console.log("FAIL ", name, "\n      ", String((e && e.message) || e).split("\n")[0]); } };
const tmpfile = (name, body) => { const p = path.join(TMP, name); fs.writeFileSync(p, body); return p; };

// ── parseVtt ─────────────────────────────────────────────────────────────────
T("WebVTT <v Name> tag → 'Name: text'", () => assert.strictEqual(TX.parseVtt("WEBVTT\n\n00:00:01.000 --> 00:00:03.000\n<v Priya>Hello there</v>"), "Priya: Hello there"));
T("a <v.class Name> variant keeps the name", () => assert.strictEqual(TX.parseVtt("<v.loud Priya>Yes</v>"), "Priya: Yes"));
T("a plain 'Name: text' cue is honoured", () => assert.strictEqual(TX.parseVtt("00:00:01.000 --> 00:00:02.000\nRahul: morning all"), "Rahul: morning all"));
T("inline tags are stripped from the text", () => assert.strictEqual(TX.parseVtt("<v Priya>the <b>budget</b> is fine</v>"), "Priya: the budget is fine"));
T("consecutive lines from the same speaker merge", () => assert.strictEqual(TX.parseVtt("<v Priya>one</v>\n\n<v Priya>two</v>"), "Priya: one two"));
T("different speakers stay separate", () => assert.strictEqual(TX.parseVtt("<v Priya>hi</v>\n\n<v Rahul>hi</v>"), "Priya: hi\nRahul: hi"));
T("WEBVTT / NOTE / index / timestamp lines are skipped", () => assert.strictEqual(TX.parseVtt("WEBVTT\n\nNOTE recording\n\n1\n00:00:01.000 --> 00:00:03.000\nHello"), "Hello"));
T("a line with no speaker becomes bare text", () => assert.strictEqual(TX.parseVtt("00:00:01.000 --> 00:00:02.000\njust some words"), "just some words"));
T("SRT (comma timestamps + numeric index) parses", () => assert.strictEqual(TX.parseVtt("1\n00:00:01,000 --> 00:00:03,000\nPriya: hello\n\n2\n00:00:03,000 --> 00:00:05,000\nRahul: hi"), "Priya: hello\nRahul: hi"));
T("empty input → empty", () => assert.strictEqual(TX.parseVtt(""), ""));

// ── readTranscriptFile ───────────────────────────────────────────────────────
T("JSON {segments:[...]} → Speaker: text lines", () => assert.strictEqual(TX.readTranscriptFile(tmpfile("a.json", JSON.stringify({ segments: [{ speaker: "A", text: "hi" }, { speaker: "B", text: "yo" }] }))), "A: hi\nB: yo"));
T("JSON with a 'transcript' key also works", () => assert.strictEqual(TX.readTranscriptFile(tmpfile("b.json", JSON.stringify({ transcript: [{ speaker: "A", content: "hi" }] }))), "A: hi"));
T("JSON segment with no speaker → bare text", () => assert.strictEqual(TX.readTranscriptFile(tmpfile("c.json", JSON.stringify({ segments: [{ text: "anon" }] }))), "anon"));
T("a .vtt file is parsed", () => assert.strictEqual(TX.readTranscriptFile(tmpfile("d.vtt", "WEBVTT\n\n<v Priya>hi</v>")), "Priya: hi"));
T("a .txt file is returned as-is", () => assert.strictEqual(TX.readTranscriptFile(tmpfile("e.txt", "raw notes here")), "raw notes here"));

// ── live lifecycle ───────────────────────────────────────────────────────────
const NOW = new Date("2026-12-17T14:05:00");
T("start creates the dir + files, meta is 'recording'", () => { const t = TX.start({ title: "Q4 Review!", now: () => NOW }); assert.ok(fs.existsSync(t.file)); const m = TX.list()[0]; assert.strictEqual(m.status, "recording"); });
T("the id is YYYY-MM-DD_HHMM-slug (title slugified)", () => { const t = TX.start({ title: "Walmart / Vriddhi sync", now: () => NOW }); assert.ok(/^2026-12-17_1405-walmart-vriddhi-sync$/.test(t.id)); });
T("append writes 'Speaker: text', text() reads it back", () => { const t = TX.start({ title: "m1", now: () => NOW }); t.append("hello", "Priya"); t.append("hi", "Rahul"); assert.strictEqual(t.text(), "Priya: hello\nRahul: hi\n"); });
T("append with no speaker is a bare line; empty appends nothing", () => { const t = TX.start({ title: "m2", now: () => NOW }); t.append("solo"); t.append("   "); assert.strictEqual(t.text(), "solo\n"); });
T("finish marks it done, sets endedAt, and stores extra", () => { const t = TX.start({ title: "m3", now: () => NOW }); const m = t.finish({ speakers: 2 }); assert.strictEqual(m.status, "done"); assert.ok(m.endedAt); assert.strictEqual(m.speakers, 2); });
T("saveCopy stores a whole pasted transcript as done", () => { const t = TX.saveCopy("Priya: hi\nRahul: bye", { title: "pasted" }); assert.strictEqual(TX.read(t.id), "Priya: hi\nRahul: bye"); });
T("setMeta patches an existing meta", () => { const t = TX.start({ title: "m4", now: () => NOW }); const m = TX.setMeta(t.id, { title: "Renamed" }); assert.strictEqual(m.title, "Renamed"); });
T("unfinished lists only still-recording meetings", () => { const t = TX.start({ title: "crashme", now: () => NOW }); assert.ok(TX.unfinished().some((m) => m.id === t.id)); t.finish(); assert.ok(!TX.unfinished().some((m) => m.id === t.id)); });

try { fs.rmSync(TMP, { recursive: true, force: true }); } catch {}
console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
