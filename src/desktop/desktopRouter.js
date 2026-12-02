// Bridge plain-English machine requests to the RIGHT new capability. The problem
// this fixes (found in first-user testing): Friday HAD the powers — snap windows,
// free RAM, drive an app by element, close an app — but the conversational layer
// only knew the old keystroke planner, so "arrange my windows" / "free up memory"
// / "open notepad and type X" either gave up or used the brittle path.
//
// classifyGoal() is a deterministic keyword classifier (free, no model). It never
// GUESSES an action it isn't sure of — an unrecognised goal returns {fallback}
// and the caller keeps the old planner. runDesktopGoal() dispatches to the live
// capability. Every dep is injected, so the whole thing is unit-testable.

// A few app words -> the executable to launch / the window title to match.
const APP_ALIASES = {
  notepad: { exe: "notepad", title: "Notepad" }, calculator: { exe: "calc", title: "Calculator" }, calc: { exe: "calc", title: "Calculator" },
  chrome: { exe: "chrome", title: "Chrome" }, edge: { exe: "msedge", title: "Edge" }, firefox: { exe: "firefox", title: "Firefox" },
  word: { exe: "winword", title: "Word" }, excel: { exe: "excel", title: "Excel" }, powerpoint: { exe: "powerpnt", title: "PowerPoint" },
  "power bi": { exe: "PBIDesktop", title: "Power BI" }, powerbi: { exe: "PBIDesktop", title: "Power BI" },
  paint: { exe: "mspaint", title: "Paint" }, explorer: { exe: "explorer", title: "" }, settings: { exe: "ms-settings:", title: "Settings" },
  terminal: { exe: "wt", title: "Terminal" }, spotify: { exe: "spotify", title: "Spotify" }, discord: { exe: "discord", title: "Discord" },
};

function findApp(text) {
  const t = String(text || "").toLowerCase();
  for (const key of Object.keys(APP_ALIASES).sort((a, b) => b.length - a.length)) {
    if (new RegExp(`\\b${key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`).test(t)) return { key, ...APP_ALIASES[key] };
  }
  return null;
}

// Pull the layout's name out of a phrase: "my WORK layout", "set up CODING
// layout", "save this as WORK". Layout names are single words; the word right
// before "layout" is the name unless it's a command/filler word, in which case
// we look for "as/called/named NAME". Returns "" when no real name is present.
const LAYOUT_STOP = new Set(["this", "that", "the", "my", "a", "an", "current", "same", "save", "set", "up", "restore", "load", "open", "arrange", "use", "make", "create", "window", "windows", "it", "new", "default"]);
function extractLayoutName(goal) {
  const g = String(goal || "").toLowerCase();
  let m = g.match(/\b([a-z0-9]+)\s+layout\b/);
  if (m && !LAYOUT_STOP.has(m[1])) return m[1];
  m = g.match(/\b(?:as|called|named)\s+(?:my\s+|the\s+)?["']?([a-z0-9]+)/);
  if (m && !LAYOUT_STOP.has(m[1])) return m[1];
  return "";
}

// Match a plain-English reference to one of Friday's LEARNED skills. A user says
// "run my calc skill" / "do the export thing again" — we match against the saved
// skill's name words AND its id tokens (so "calc" finds the "Compute 48 x 7"
// skill whose id is "calc-48x7"). Returns the best skill or null.
function matchSkill(goal, learnedSkills) {
  const g = String(goal || "").toLowerCase();
  let best = null, bestScore = 0;
  for (const s of learnedSkills || []) {
    const tokens = new Set([
      ...String(s.name || "").toLowerCase().split(/\W+/),
      ...String(s.id || "").toLowerCase().split(/[^a-z0-9]+/),
    ].filter((w) => w.length >= 3));
    let score = 0;
    for (const tok of tokens) if (g.includes(tok)) score++;
    if (score > bestScore) { bestScore = score; best = s; }
  }
  return bestScore >= 1 ? best : null;
}

// Bilingual command vocabulary — English + Hinglish (romanized Hindi, how people
// actually type) + Devanagari. Each concept is one regex so the classifier reads
// the same for both languages. "ram khaali karo", "रैम खाली करो" and "free up RAM"
// all land on free_ram; "विंडो व्यवस्थित करो" / "windows side by side" on arrange.
const TERMS = {
  ram: /\b(ram|memory|mem)\b|रैम|मेमोरी/,
  freeUp: /\b(free|freeup|reduce|clear|lower|reclaim|khali|khaali|saaf|saf|halka)\b|खाली|साफ|हल्का/,
  slow: /\b(slow|laggy|dheema|dhima|hang|lag)\b|धीम|स्लो/,
  snapArrange: /\b(snap|tile|arrange|cascade|vyavasthit|vyvasthit|sajao|sajana)\b|व्यवस्थित|सजाओ/,
  sideBySide: /\bside[-\s]?by[-\s]?side\b|अगल[-\s]?बगल|साथ[-\s]?साथ/,
  windowWord: /\b(window|windows|screen|app|apps|khidki|khidkiyan)\b|विंडो|खिड़की|स्क्रीन/,
  organize: /\b(organi[sz]e|tidy|vyavasthit)\b|व्यवस्थित/,
  closeV: /\b(close|quit|exit|shut|band|bandh|bnd)\b|बंद/,
  openV: /\b(open|launch|start|run|kholo|khol|chaalu|chalu|shuru|chalao|chala|chalaao)\b|खोलो|चालू|शुरू|चलाओ/,
  minimize: /\b(minimi[sz]e|chhota|chota)\b|छोटा/,
  maximize: /\b(maximi[sz]e|bada|bda|poora|pura)\b|बड़ा|पूरा/,
  restore: /\brestore\b|वापस/,
  focusV: /\b(focus|bring up|switch to|go to|dikhao|dikha|laao|lao|samne)\b|दिखाओ|लाओ|सामने/,
  runV: /\b(run|replay|redo|re-?do|repeat|execute|play|perform|chalao|chala|chalaao|dobara|dubara|dobaara|firse)\b|चलाओ|दोबारा|फिर से|वापस/,
  skillWord: /\bskill\b|स्किल/,
  again: /\b(again|dobara|dubara|dobaara|firse)\b|दोबारा|फिर/,
  saveV: /\b(save|remember|store|keep|capture|yaad|yad|rakho)\b|याद|रखो|सेव/,
  layoutWord: /\blayout\b|लेआउट/,
  actV: /\b(type|likho|likh|enter|click|press|dabao|compute|calculate|fill|bharo|select|export|save|do|karo)\b|लिखो|दबाओ|करो|भरो/,
  heavyApp: /\b(heavy|useless|unused|background|bhaari|faltu)\b|भारी|फालतू/,
};

// classifyGoal(goal, { learnedSkills }) -> { kind, app?, verb?, skill?, rest? }
// kinds: run_skill | save_layout | restore_layout | free_ram | arrange | window_op | close_app | operate | unknown
function classifyGoal(goal, { learnedSkills = [] } = {}) {
  const g = String(goal || "").toLowerCase().trim();
  if (!g) return { kind: "unknown" };
  const hasWindowWord = TERMS.windowWord.test(g);

  // Run / replay a LEARNED skill — check first, because "run my calc skill" /
  // "calc skill chalao" also contains an app word we must not mistake for operate.
  if (TERMS.runV.test(g) && learnedSkills.length) {
    const sk = matchSkill(g, learnedSkills);
    if (sk && (TERMS.skillWord.test(g) || TERMS.runV.test(g) || TERMS.again.test(g))) return { kind: "run_skill", skill: sk };
  }

  // Named window LAYOUTS — "save this as my work layout" / "set up my work layout".
  if (TERMS.layoutWord.test(g)) {
    const layoutName = extractLayoutName(g);
    if (TERMS.saveV.test(g)) return { kind: "save_layout", layoutName };
    return { kind: "restore_layout", layoutName };
  }

  // Free RAM / close heavy apps.
  if ((TERMS.freeUp.test(g) && TERMS.ram.test(g)) || (TERMS.closeV.test(g) && TERMS.heavyApp.test(g)) || (TERMS.slow.test(g) && TERMS.ram.test(g))) {
    return { kind: "free_ram" };
  }
  // Arrange / snap / tile windows.
  if (TERMS.snapArrange.test(g) || TERMS.sideBySide.test(g) || (TERMS.organize.test(g) && hasWindowWord)) {
    return { kind: "arrange" };
  }
  // Minimize / maximize / restore / focus a window.
  if (TERMS.minimize.test(g) || TERMS.maximize.test(g) || TERMS.restore.test(g) || TERMS.focusV.test(g)) {
    const verb = TERMS.minimize.test(g) ? "minimize" : TERMS.maximize.test(g) ? "maximize" : TERMS.restore.test(g) ? "restore" : "focus";
    return { kind: "window_op", verb, app: findApp(g) };
  }
  // Open an app (and maybe do something in it) -> drive it.
  if (TERMS.openV.test(g)) {
    const app = findApp(g);
    if (app) return { kind: "operate", app };
  }
  // Close / quit a specific app.
  if (TERMS.closeV.test(g)) {
    const app = findApp(g);
    if (app) return { kind: "close_app", app };
  }
  // "In Excel, do X" / "notepad me likho ..." -> operate a named app.
  if (findApp(g) && TERMS.actV.test(g)) {
    return { kind: "operate", app: findApp(g) };
  }
  return { kind: "unknown" };
}

// runDesktopGoal(goal, deps) -> { handled, kind, ok, message, ... } | { fallback:true }
// deps: { manageWindows, closeApp, processControl, operateApp, approve, onEvent }
async function runDesktopGoal(goal, {
  manageWindows, closeApp, processControl, operateApp,
  learnedSkills = [], skillsRun, layouts,
  approve = async () => false, onEvent = () => {}, closeWhenDone = false,
} = {}) {
  const c = classifyGoal(goal, { learnedSkills });
  onEvent({ type: "classified", kind: c.kind, app: c.app && c.app.key, skill: c.skill && c.skill.id });
  try {
    return await dispatch(c, goal, { manageWindows, closeApp, processControl, operateApp, skillsRun, layouts, approve, onEvent, closeWhenDone });
  } catch (e) {
    // A capability threw (a shell failure, a dead window handle). Never let it
    // crash the turn — report it as a clean, honest failure.
    return { handled: true, ok: false, kind: c.kind, message: `that machine action hit an error: ${e.message}` };
  }
}

async function dispatch(c, goal, { manageWindows, closeApp, processControl, operateApp, skillsRun, layouts, approve, onEvent, closeWhenDone }) {
  if (c.kind === "save_layout") {
    if (!layouts) return { fallback: true };
    if (!c.layoutName) return { handled: true, ok: false, kind: c.kind, message: "what should I call this layout? e.g. \"save this as my work layout\"" };
    const r = layouts.save(c.layoutName);
    return { handled: true, ok: !!r.ok, kind: c.kind, message: r.ok ? `saved your "${r.name}" layout (${r.count} window${r.count === 1 ? "" : "s"}) — say "set up my ${r.name} layout" any time to restore it` : `couldn't save the layout: ${r.error}` };
  }
  if (c.kind === "restore_layout") {
    if (!layouts) return { fallback: true };
    let nm = c.layoutName;
    const all = layouts.list();
    if (!nm && all.length === 1) nm = all[0].name;
    if (!nm) return { handled: true, ok: false, kind: c.kind, message: all.length ? `which layout? you have: ${all.map((l) => l.name).join(", ")}` : "you haven't saved any layouts yet — arrange your windows and say \"save this as my work layout\"" };
    const r = await layouts.restore(nm);
    if (r.error) return { handled: true, ok: false, kind: c.kind, message: r.error };
    return { handled: true, ok: !!r.ok, kind: c.kind, message: `set up your "${r.name}" layout — moved ${r.restored.length} window${r.restored.length === 1 ? "" : "s"} back${r.missing.length ? `; ${r.missing.length} not open now (${r.missing.join(", ")})` : ""}` };
  }

  if (c.kind === "run_skill") {
    if (!skillsRun) return { fallback: true };
    const r = await skillsRun(c.skill.id, { approve, onEvent });
    return {
      handled: true, ok: !!(r && r.ok), kind: c.kind, skill: c.skill.name,
      declined: r && r.declined, needsReheal: r && r.needsReheal, drift: r && r.drift,
      message: (r && r.ok) ? `replayed "${c.skill.name}" — ${r.note || "done"} (free, no model)`
        : (r && r.declined) ? `you didn't approve running "${c.skill.name}"`
        : (r && r.needsReheal) ? `"${c.skill.name}" needs re-recording — the app changed: ${r.note || ""}`
        : `couldn't replay "${c.skill.name}": ${(r && (r.note || r.error)) || "?"}`,
    };
  }

  if (c.kind === "arrange") {
    if (!manageWindows) return { fallback: true };
    const l = manageWindows.list();
    if (l.error) return { handled: true, ok: false, kind: c.kind, message: `couldn't read windows: ${l.error}` };
    const user = (l.windows || []).filter((w) => w.title && w.title !== "Program Manager" && !w.minimized).slice(0, 2);
    if (user.length < 2) return { handled: true, ok: false, kind: c.kind, message: "need at least two open windows to arrange side by side" };
    const a = await manageWindows.snapLeft(user[0].title);
    const b = await manageWindows.snapRight(user[1].title);
    const ok = (a && a.ok) && (b && b.ok);
    return { handled: true, ok, kind: c.kind, message: ok ? `snapped "${user[0].title}" left and "${user[1].title}" right` : "couldn't snap one or both windows" };
  }

  if (c.kind === "window_op") {
    if (!manageWindows || !c.app) return { fallback: true };
    const fn = manageWindows[c.verb];
    if (!fn) return { fallback: true };
    const r = await fn(c.app.title || c.app.key);
    return { handled: true, ok: !!(r && r.ok), kind: c.kind, message: (r && r.ok) ? `${c.verb} ${c.app.title || c.app.key}` : `couldn't ${c.verb} ${c.app.title || c.app.key}: ${(r && r.error) || "not found"}` };
  }

  if (c.kind === "close_app") {
    if (!closeApp || !c.app) return { fallback: true };
    const r = await closeApp(c.app.title || c.app.key, approve);
    return { handled: true, ok: !!(r && r.ok), kind: c.kind, declined: r && r.declined, message: (r && r.ok) ? `closed ${c.app.title || c.app.key}` : (r && r.declined) ? "you didn't approve closing it" : `couldn't close ${c.app.title || c.app.key}: ${(r && (r.error || r.note)) || "not found"}` };
  }

  if (c.kind === "free_ram") {
    if (!processControl) return { fallback: true };
    const sug = processControl.suggestClosable(300);
    if (sug.error) return { handled: true, ok: false, kind: c.kind, message: `couldn't inspect memory: ${sug.error}` };
    if (!sug.suggestions || !sug.suggestions.length) return { handled: true, ok: true, kind: c.kind, noAction: true, message: "nothing is safe to auto-close — the big users are system/background apps or protected. Tell me a specific app to close." };
    const top = sug.suggestions[0];
    const r = await processControl.kill(top.name, approve);
    return { handled: true, ok: !!(r && r.ok), kind: c.kind, declined: r && r.declined, target: top.name, freedMB: top.ramMB, message: (r && r.ok) ? `closed ${top.name} (~${top.ramMB}MB freed)` : (r && r.declined) ? `you didn't approve closing ${top.name}` : `couldn't close ${top.name}: ${(r && r.error) || "?"}`, candidates: sug.suggestions.map((s) => `${s.name} (${s.ramMB}MB)`) };
  }

  if (c.kind === "operate") {
    if (!operateApp || !c.app) return { fallback: true };
    const r = await operateApp(goal, { launch: c.app.exe, window: c.app.title, approve, onEvent, closeWhenDone });
    return { handled: true, ok: !!(r && r.ok), kind: c.kind, needsUser: r && r.needsUser, message: (r && r.ok) ? (r.note || `did it in ${c.app.title || c.app.key}`) : `couldn't finish in ${c.app.title || c.app.key}: ${(r && (r.note || r.error)) || "?"}`, steps: r && r.steps, learnedSkill: r && r.learnedSkill };
  }

  return { fallback: true };
}

module.exports = { classifyGoal, runDesktopGoal, findApp, APP_ALIASES };
