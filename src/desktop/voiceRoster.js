// VOICE ROSTER — the people you meet often, remembered so "who said what" names
// them automatically next time instead of "Speaker A/B".
//
// The diarizer (voiceprint.createDiarizer) already accepts a `known` list of
// { name, print }; this is where that list is kept. When you name a speaker in
// a meeting ("Speaker B is Morgan"), Friday saves Morgan's voiceprint here, and
// each later meeting it recognises grows the print so it only gets surer.
// Local only, like the owner's voice. The owner is kept separately (voiceprint.js).

const fs = require("fs");
const path = require("path");

function dataDir() { try { return require("../friday/paths").dataPath("voice"); } catch { return path.join(process.cwd(), "data", "voice"); } }
const rosterFile = () => process.env.FRIDAY_VOICE_PEOPLE || path.join(dataDir(), "people.json");

function loadRoster(file = rosterFile()) {
  try { const j = JSON.parse(fs.readFileSync(file, "utf8")); return Array.isArray(j) ? j.filter((p) => p && p.name && p.print) : []; }
  catch { return []; }
}
function saveRoster(list, file = rosterFile()) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(list));
}

// Add a person's voice, or strengthen one already known (running-average merge).
function remember(name, print, { file = rosterFile(), minSec = 8 } = {}) {
  const nm = String(name || "").trim();
  if (!nm) return { ok: false, error: "who is it? give a name" };
  if (/^(speaker|caller)\s+[a-z]{1,2}$/i.test(nm) || /^(me|myself|i)$/i.test(nm)) return { ok: false, error: "give a real name, not a placeholder" };
  if (!print || !print.n) return { ok: false, error: "no voice to learn from" };
  const sec = print.n / 100; // 10 ms frames
  if (sec < minSec) return { ok: false, error: `only ${sec.toFixed(0)} s of ${nm}'s voice — need about ${minSec} s to recognise them` };
  const VP = require("./voiceprint");
  const list = loadRoster(file);
  const ex = list.find((p) => p.name.toLowerCase() === nm.toLowerCase());
  if (ex) { ex.print = VP.merge(ex.print, print); ex.speechSec = Math.round((ex.speechSec || 0) + sec); ex.at = new Date().toISOString(); }
  else list.push({ name: nm, print, speechSec: Math.round(sec), at: new Date().toISOString() });
  saveRoster(list, file);
  return { ok: true, person: nm, message: `learned ${nm}'s voice — I'll name them automatically next time` };
}

function forget(name, { file = rosterFile() } = {}) {
  const nm = String(name || "").trim().toLowerCase();
  const list = loadRoster(file);
  const next = list.filter((p) => p.name.toLowerCase() !== nm);
  saveRoster(next, file);
  return { ok: true, removed: list.length - next.length };
}

// The list the diarizer wants: [{ name, print }].
function known(file = rosterFile()) { return loadRoster(file).map((p) => ({ name: p.name, print: p.print })); }
// For display: who Friday can recognise, no voiceprints.
function names(file = rosterFile()) { return loadRoster(file).map((p) => ({ name: p.name, speechSec: p.speechSec || 0, at: p.at })); }

module.exports = { rosterFile, loadRoster, remember, forget, known, names };
