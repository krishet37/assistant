// Meeting transcripts: saved as the meeting happens, kept, searchable.
//
//   <data>/meetings/<YYYY-MM-DD_HHMM>-<slug>/transcript.txt   (appended live)
//                                            meta.json        (title, times, status)
//
// Before this, the transcript lived only in memory until the meeting ended, so
// Ctrl+C or a crash lost the whole meeting, and only the summary was kept.
//
// Also reads transcript FILES from meeting apps — Teams/Zoom/Meet .vtt, .srt,
// Teams .docx, or plain .txt/.md — into "Speaker: text" lines. Those files
// carry real speaker names, which makes "who owes whom" much more accurate than
// a laptop mic.

const fs = require("fs");
const path = require("path");
const { dataPath, dataDir, writeJson, readJson } = require("../friday/paths");

const pad = (n) => String(n).padStart(2, "0");
const stamp = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}`;
const slug = (s) => String(s || "meeting").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "").slice(0, 40) || "meeting";

function root() { return path.join(dataDir(), "meetings"); }

// Start a live transcript. Returns { id, dir, append(text, speaker?), finish(extra) }.
function start({ title = "meeting", source = "mic", now = () => new Date() } = {}) {
  const id = `${stamp(now())}-${slug(title)}`;
  const dir = path.join(root(), id);
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, "transcript.txt");
  const metaFile = path.join(dir, "meta.json");
  const meta = { id, title, source, startedAt: now().toISOString(), endedAt: null, status: "recording", chars: 0 };
  writeJson(metaFile, meta);
  fs.writeFileSync(file, "");
  return {
    id, dir, file,
    append(text, speaker = null) {
      const t = String(text || "").trim();
      if (!t) return;
      const line = `${speaker ? speaker + ": " : ""}${t}\n`;
      fs.appendFileSync(file, line);
      meta.chars += line.length;
    },
    text: () => fs.readFileSync(file, "utf8"),
    finish(extra = {}) {
      Object.assign(meta, { endedAt: now().toISOString(), status: "done" }, extra);
      writeJson(metaFile, meta);
      return meta;
    },
  };
}

// Save a transcript that already exists (a pasted text or an imported file).
function saveCopy(text, { title = "meeting", source = "file" } = {}) {
  const t = start({ title, source });
  fs.writeFileSync(t.file, String(text));
  t.finish({ chars: String(text).length });
  return t;
}

function setMeta(id, patch) {
  const f = path.join(root(), id, "meta.json");
  const m = readJson(f, null);
  if (!m) return null;
  writeJson(f, { ...m, ...patch });
  return { ...m, ...patch };
}

function list({ limit = 20 } = {}) {
  if (!fs.existsSync(root())) return [];
  return fs.readdirSync(root()).sort().reverse().slice(0, limit)
    .map((id) => readJson(path.join(root(), id, "meta.json"), null))
    .filter(Boolean);
}

function read(id) {
  const f = path.join(root(), id, "transcript.txt");
  return fs.existsSync(f) ? fs.readFileSync(f, "utf8") : null;
}

// Recordings that never finished (Friday was closed mid-meeting) — still readable.
function unfinished() { return list({ limit: 200 }).filter((m) => m.status === "recording"); }

// ---- transcript files from meeting apps -----------------------------------

function parseVtt(text) {
  const out = [];
  let last = null;
  for (const block of String(text).replace(/\r/g, "").split(/\n\n+/)) {
    const lines = block.split("\n").filter((l) => l.trim() && !/^WEBVTT|^NOTE|^\d+$|-->/.test(l.trim()));
    for (const l of lines) {
      let speaker = null, said = l.trim();
      const v = said.match(/^<v(?:\.[^ >]+)?\s+([^>]+)>(.*?)(?:<\/v>)?$/);
      if (v) { speaker = v[1].trim(); said = v[2]; }
      else { const c = said.match(/^([\p{L}][\p{L} .'-]{0,40}):\s+(.+)$/u); if (c) { speaker = c[1].trim(); said = c[2]; } }
      said = said.replace(/<[^>]+>/g, "").trim();
      if (!said) continue;
      if (last && last.speaker === speaker) last.text += " " + said;
      else { last = { speaker, text: said }; out.push(last); }
    }
  }
  return out.map((x) => (x.speaker ? `${x.speaker}: ${x.text}` : x.text)).join("\n");
}

// Read any supported transcript file into plain "Speaker: text" lines.
function readTranscriptFile(file) {
  const ext = path.extname(file).toLowerCase();
  if (ext === ".vtt" || ext === ".srt") return parseVtt(fs.readFileSync(file, "utf8"));
  if (ext === ".docx" || ext === ".pdf") return require("./documents").read(file).text;
  if (ext === ".json") {
    const j = readJson(file, null);
    const segs = j && (j.segments || j.transcript || j.transcripts);
    if (Array.isArray(segs)) return segs.map((s) => (s.speaker ? `${s.speaker}: ` : "") + (s.text || s.content || "")).join("\n");
  }
  return fs.readFileSync(file, "utf8");
}

module.exports = { start, saveCopy, setMeta, list, read, unfinished, parseVtt, readTranscriptFile, root };
