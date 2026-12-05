// Anomaly watch — defensive security. Friday learns what's NORMAL on your machine
// (which processes run, which apps you have open) from repeated snapshots, then
// flags the abnormal: a process it's never seen, an app that's never been open.
// It's a statistical baseline, not self-modification — it changes nothing, it
// just notices. Store path is injected; learn/detect are pure -> testable.

const fs = require("fs");
const path = require("path");

function file() {
  return process.env.FRIDAY_ANOMALY_FILE || path.join(process.cwd(), "data", "friday", "anomaly-baseline.json");
}
const normProc = (p) => String(p || "").trim().toLowerCase().replace(/\.exe$/, "");
const normApp = (w) => String(w || "").split(/[-—|:]/).pop().trim().toLowerCase(); // the app, not the doc title

function emptyBaseline() { return { processes: {}, apps: {}, samples: 0 }; }
function loadBaseline() {
  try { const j = JSON.parse(fs.readFileSync(file(), "utf8")); return { processes: j.processes || {}, apps: j.apps || {}, samples: j.samples || 0 }; }
  catch { return emptyBaseline(); }
}
function saveBaseline(b) { fs.mkdirSync(path.dirname(file()), { recursive: true }); fs.writeFileSync(file(), JSON.stringify(b)); }

// Build a baseline model from snapshots [{ processes:[], windows:[] }].
function learn(snapshots = []) {
  const b = emptyBaseline();
  for (const s of snapshots) fold(b, s);
  return b;
}
function fold(b, snap = {}) {
  b.samples++;
  for (const p of snap.processes || []) { const k = normProc(p); if (k) b.processes[k] = (b.processes[k] || 0) + 1; }
  for (const w of snap.windows || []) { const k = normApp(w); if (k) b.apps[k] = (b.apps[k] || 0) + 1; }
  return b;
}

// Detect anomalies in a current snapshot vs a baseline. Needs `minSamples` of
// learned history before it trusts itself (else returns learning:true).
function detect(current = {}, baseline = loadBaseline(), { minSamples = 3 } = {}) {
  if (baseline.samples < minSamples) return { learning: true, samples: baseline.samples, anomalies: [] };
  const anomalies = [];
  const seenP = new Set();
  for (const p of current.processes || []) {
    const k = normProc(p);
    if (k && !baseline.processes[k] && !seenP.has(k)) { anomalies.push({ type: "new_process", name: p }); seenP.add(k); }
  }
  const seenA = new Set();
  for (const w of current.windows || []) {
    const k = normApp(w);
    if (k && !baseline.apps[k] && !seenA.has(k)) { anomalies.push({ type: "new_app", app: k, title: w }); seenA.add(k); }
  }
  return { learning: false, samples: baseline.samples, anomalies };
}

// observe: report anomalies vs the baseline SO FAR, then fold this snapshot in.
function observe(current = {}, { minSamples = 3 } = {}) {
  const b = loadBaseline();
  const r = detect(current, b, { minSamples });
  fold(b, current);
  saveBaseline(b);
  return r;
}

function reset() { saveBaseline(emptyBaseline()); return { ok: true }; }

module.exports = { learn, detect, observe, fold, loadBaseline, saveBaseline, reset, file, normProc, normApp };
