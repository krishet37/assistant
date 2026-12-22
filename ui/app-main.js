// Friday — the desktop app (Electron main process).
//
//   npm run app
//
// • One window with a button for every skill, plus a command bar.
// • The microphone is OFF unless you press Record / Speak (or a hotkey). While it
//   is on, the window shows a red bar with a timer and the tray icon turns red.
//   Closing the window to the tray never starts the mic, and quitting stops it.
// • Hotkeys (work from any app; change in .env):
//     FRIDAY_HOTKEY_SPEAK   default Alt+Shift+F  — speak one command
//     FRIDAY_HOTKEY_MEETING default Alt+Shift+M  — start / stop recording a meeting
// • Anything that changes your machine asks in the window first.
// • The window can't load anything from the internet (navigation and new
//   windows are blocked; the page's CSP allows only its own files).

require("dotenv").config({ quiet: true, path: require("path").join(__dirname, "..", ".env") });
// A stray async error must never silently freeze the app: log it and keep running.
process.on("unhandledRejection", (e) => { try { console.error("[friday] unhandledRejection:", (e && e.stack) || e); } catch {} });
process.on("uncaughtException", (e) => { try { console.error("[friday] uncaughtException:", (e && e.stack) || e); } catch {} });
const { app, BrowserWindow, ipcMain, globalShortcut, Tray, Menu, nativeImage, dialog, shell, Notification } = require("electron");
const path = require("path");
const zlib = require("zlib");
const { createCapabilities } = require("../src/friday/capabilities");
const { createAppApi } = require("../src/friday/appApi");

if (!app.requestSingleInstanceLock()) { app.quit(); process.exit(0); }
// Friday's window is simple, so graphics acceleration buys nothing — and on
// many company laptops it stops the window from ever appearing. Off unless
// FRIDAY_GPU=1.
if (process.env.FRIDAY_GPU !== "1") app.disableHardwareAcceleration();

let win = null, tray = null, quitting = false;
const pendingApprovals = new Map();
let approvalSeq = 0;

// Ask the window to approve something; resolves false after 5 minutes or if no window.
function askWindow(detail) {
  if (!win || win.isDestroyed()) return Promise.resolve(false);
  const id = ++approvalSeq;
  showWindow();
  return new Promise((resolve) => {
    const timer = setTimeout(() => { pendingApprovals.delete(id); resolve(false); }, 5 * 60000);
    pendingApprovals.set(id, (yes) => { clearTimeout(timer); resolve(!!yes); });
    win.webContents.send("friday:approve", { id, action: String((detail && (detail.action || detail.what)) || "this action"), diff: detail && detail.diff ? String(detail.diff).slice(0, 20000) : null });
  });
}
ipcMain.on("friday:approval", (_e, { id, yes }) => { const f = pendingApprovals.get(id); if (f) { pendingApprovals.delete(id); f(yes); } });

function emit(event, data) {
  if (event === "listen") setTrayListening(data.state === "live" || data.state === "starting", data.mode);
  if (event === "meeting" && Notification.isSupported() && win && !win.isVisible()) new Notification({ title: "Friday", body: "Your meeting summary is ready." }).show();
  if (win && !win.isDestroyed()) win.webContents.send("friday:event", { event, data });
}

// Meeting audio: both sides of the call + local Whisper when Whisper is set up
// on Windows; otherwise the built-in Windows speech engine on the mic.
function chooseListen() {
  const base = require("../src/desktop/listen");
  const w = require("../src/desktop/whisper").config();
  if (process.platform !== "win32") return base;
  const call = require("./audioCapture").createCallListen({ meName: () => require("../src/friday/profile").me().name || "Me" });
  // learning your voice needs only raw mic audio, not Whisper
  if (process.env.FRIDAY_CAPTURE === "mic" || !w.ok) return { ...base, rawCapture: call.startContinuous };
  return { ...base, startContinuous: call.startContinuous, rawCapture: call.startContinuous, kind: "call" };
}

const cap = createCapabilities({ approve: askWindow });
const api = createAppApi({ cap, emit, approve: askWindow, listenImpl: chooseListen() });

// Only these may be called from the window.
const ALLOWED = new Set(Object.keys(api));
ipcMain.handle("friday:call", async (_e, method, args) => {
  if (!ALLOWED.has(method)) throw new Error(`unknown action ${method}`);
  return api[method](...(Array.isArray(args) ? args : []));
});
ipcMain.handle("friday:pickFile", async (_e, { title = "Choose a file", filters } = {}) => {
  const r = await dialog.showOpenDialog(win, { title, properties: ["openFile"], filters: filters || [{ name: "All files", extensions: ["*"] }] });
  return r.canceled ? null : r.filePaths[0];
});
ipcMain.handle("friday:openPath", async (_e, p) => {
  const resolved = path.resolve(String(p || ""));
  const dataDir = require("../src/friday/paths").dataDir();
  const ok = resolved.startsWith(dataDir) || require("../src/desktop/fileOps").withinAllowed(resolved);
  if (!ok) throw new Error("Friday only opens files in its own data folder or your allowed folders");
  const err = await shell.openPath(resolved);
  if (err) throw new Error(err);
  return true;
});
// Desktop + Start-menu shortcuts that start Friday without a terminal.
ipcMain.handle("friday:makeShortcuts", () => {
  if (process.platform !== "win32") throw new Error("shortcuts are for Windows");
  const exe = process.execPath, root = path.join(__dirname, "..");
  const opts = { target: exe, args: `"${path.join(__dirname, "app-main.js")}"`, cwd: root, icon: exe, iconIndex: 0, description: "Start Friday" };
  const made = [];
  for (const dir of [app.getPath("desktop"), path.join(app.getPath("appData"), "Microsoft", "Windows", "Start Menu", "Programs")]) {
    const p = path.join(dir, "Friday.lnk");
    if (shell.writeShortcutLink(p, "create", opts) || shell.writeShortcutLink(p, "replace", opts)) made.push(p);
  }
  const code = path.join(app.getPath("desktop"), "Friday code.lnk");
  shell.writeShortcutLink(code, "replace", { target: root, description: "Friday's code folder" }) || shell.writeShortcutLink(code, "create", { target: root, description: "Friday's code folder" });
  return made;
});
ipcMain.handle("friday:showInFolder", (_e, p) => { shell.showItemInFolder(path.resolve(String(p || ""))); return true; });

// ── tray icons, drawn in code (no image files to ship) ────────────────────────
function dotPng(size, [r, g, b], ring = false) {
  const rows = [];
  const c = (size - 1) / 2, R = size / 2 - 1;
  for (let y = 0; y < size; y++) {
    const row = [0];
    for (let x = 0; x < size; x++) {
      const d = Math.hypot(x - c, y - c);
      const inside = ring ? d <= R && d >= R - size * 0.16 || d <= R * 0.45 : d <= R;
      const a = inside ? Math.max(0, Math.min(1, R + 0.5 - d)) : 0;
      row.push(r, g, b, Math.round((ring ? (inside ? 1 : 0) : a) * 255));
    }
    rows.push(Buffer.from(row));
  }
  const crc = (buf) => { let c2 = ~0; for (const byte of buf) { c2 ^= byte; for (let k = 0; k < 8; k++) c2 = (c2 >>> 1) ^ (0xedb88320 & -(c2 & 1)); } return ~c2 >>> 0; };
  const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const cr = Buffer.alloc(4); cr.writeUInt32BE(crc(td)); return Buffer.concat([len, td, cr]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", zlib.deflateSync(Buffer.concat(rows))), chunk("IEND", Buffer.alloc(0))]);
}
const ICON_IDLE = () => nativeImage.createFromBuffer(dotPng(32, [51, 70, 168], true));
const ICON_LIVE = () => nativeImage.createFromBuffer(dotPng(32, [224, 54, 44]));

function trayMenu(listening) {
  return Menu.buildFromTemplate([
    { label: "Open Friday", click: showWindow },
    { type: "separator" },
    listening
      ? { label: "Stop listening", click: () => api.stopListening().catch(() => {}) }
      : { label: "Record a meeting", click: () => { showWindow(); try { api.startMeeting({ title: "Meeting" }); } catch {} } },
    { type: "separator" },
    { label: "Quit Friday", click: () => { quitting = true; app.quit(); } },
  ]);
}
function setTrayListening(on, mode) {
  if (!tray) return;
  tray.setImage(on ? ICON_LIVE() : ICON_IDLE());
  tray.setToolTip(on ? `Friday — listening (${mode === "meeting" ? "recording a meeting" : "your command"})` : "Friday — microphone off");
  tray.setContextMenu(trayMenu(on));
  if (win && process.platform === "win32") win.setOverlayIcon(on ? ICON_LIVE() : null, on ? "Listening" : "");
}

function showWindow() {
  if (!win) return createWindow();
  if (win.isMinimized()) win.restore();
  win.show(); win.focus();
}

function createWindow(hidden) {
  win = new BrowserWindow({
    width: 1280, height: 820, minWidth: 940, minHeight: 620, show: false,
    title: "Friday", backgroundColor: "#EDF0F5", icon: ICON_IDLE(),
    titleBarStyle: "hidden",
    titleBarOverlay: process.platform === "win32" ? { color: "#00000000", symbolColor: "#5B6478", height: 40 } : undefined,
    webPreferences: { preload: path.join(__dirname, "app-preload.js"), contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false },
  });
  win.loadFile(path.join(__dirname, "app.html"));
  if (!hidden) { // --hidden (start-at-login) stays in the tray until the user opens it
    win.once("ready-to-show", () => win.show());
    setTimeout(() => { if (win && !win.isDestroyed() && !win.isVisible()) win.show(); }, 5000); // never stay invisible
  }
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  win.webContents.on("will-navigate", (e) => e.preventDefault());
  win.webContents.session.setPermissionRequestHandler((_wc, _perm, cb) => cb(false)); // the page itself gets no mic/camera
  win.on("close", (e) => {
    if (quitting) return;
    e.preventDefault();
    const live = (() => { try { return api.state().listening; } catch { return null; } })();
    if (!live) { win.hide(); return; } // nothing recording: close = hide to tray
    // Closing the window while recording: people expect that to stop it, so ask.
    const choice = dialog.showMessageBoxSync(win, {
      type: "question", title: "Friday is recording",
      message: live.mode === "meeting" ? "Stop recording this meeting?" : "Stop listening?",
      detail: "Friday will save the transcript and write the summary and action items.",
      buttons: ["Stop and save", "Keep recording in the background", "Cancel"], defaultId: 0, cancelId: 2, noLink: true,
    });
    if (choice === 2) return;
    win.hide();
    if (choice === 0) {
      api.stopListening().then((r) => {
        if (r && r.analysed && Notification.isSupported()) new Notification({ title: "Meeting saved", body: "Summary and action items are ready in Friday." }).show();
      }).catch(() => {});
    } else if (Notification.isSupported()) {
      new Notification({ title: "Friday is still recording", body: "Right-click the red Friday icon by the clock and choose Stop listening." }).show();
    }
  });
}

// Daily chores: a dated backup of the data folder (throttled to once a day) and
// a one-line "what needs you today" notification. Point FRIDAY_BACKUP_DIR at a
// synced/encrypted folder so a dead laptop doesn't lose the ledger.
function startDailyChores() {
  const profile = require("../src/friday/profile");
  const DAY = 24 * 3600 * 1000;
  const backup = () => { try { const last = profile.load().lastBackup; if (!last || Date.now() - Date.parse(last) > 23 * 3600 * 1000) { const r = require("../src/work/backup").backupNow(); if (r && r.ok) profile.save({ lastBackup: new Date().toISOString() }); } } catch {} };
  const summary = () => { try { const sum = api.dailySummary(); if (Notification.isSupported() && (sum.overdue || sum.today || sum.meetings || sum.slipping)) new Notification({ title: "Friday — today", body: sum.line }).show(); } catch {} };
  // Back up soon after launch; show the summary at ~9:00 local, then daily.
  setTimeout(backup, 8000); setInterval(backup, DAY);
  const now = new Date(), next = new Date(now); next.setHours(9, 0, 0, 0); if (next <= now) next.setDate(next.getDate() + 1);
  setTimeout(() => { summary(); setInterval(summary, DAY); }, next - now);
}

app.whenReady().then(() => {
  app.setAppUserModelId("Friday.Assistant");
  // Start with Windows unless the user turned it off in Settings.
  // Register the REAL executable + the entry script, not a bare electron.exe, or
  // sign-in would launch Electron's default window instead of Friday. --hidden
  // starts it quietly in the tray.
  try { app.setLoginItemSettings({ openAtLogin: require("../src/friday/profile").load().openAtLogin !== false, path: process.execPath, args: [path.resolve(__dirname, "app-main.js"), "--hidden"] }); } catch {}
  createWindow(process.argv.includes("--hidden"));
  tray = new Tray(ICON_IDLE());
  tray.on("click", showWindow);
  setTrayListening(false);
  const speakKey = process.env.FRIDAY_HOTKEY_SPEAK || "Alt+Shift+F";
  const meetKey = process.env.FRIDAY_HOTKEY_MEETING || "Alt+Shift+M";
  try { globalShortcut.register(speakKey, () => { showWindow(); emit("hotkey", { action: "speak" }); }); } catch {}
  try {
    globalShortcut.register(meetKey, () => {
      const st = api.state().listening;
      if (st && st.mode === "meeting") api.stopListening().catch((e) => emit("error", { message: e.message }));
      else if (!st) { showWindow(); try { api.startMeeting({ title: "Meeting" }); } catch (e) { emit("error", { message: e.message }); } }
    });
  } catch {}
  const suggestKey = process.env.FRIDAY_HOTKEY_SUGGEST || "Alt+Shift+S";
  try { globalShortcut.register(suggestKey, () => { const st = api.state().listening; if (st && st.mode === "meeting") emit("hotkey", { action: "suggest" }); }); } catch {}
  emit("hotkeys", { speak: speakKey, meeting: meetKey, suggest: suggestKey });
  startMeetingReminders();
  startMailAutoSync();
  startDailyChores();
});

// Keep mail and the calendar fresh while the app is open — only once you've
// synced by hand at least once (so Outlook's own access prompt was answered).
function startMailAutoSync() {
  const every = Number(process.env.FRIDAY_MAIL_AUTOSYNC_MIN ?? 30);
  if (!every || process.platform !== "win32") return;
  let running = false;
  const tick = async () => {
    if (running) return;
    let cache; try { cache = require("../src/work/outlook").load(); } catch {}
    if (!cache) return;
    running = true;
    try { await api.mailSync(); emit("meeting", {}); } catch {} finally { running = false; }
  };
  setTimeout(tick, 15000);
  setInterval(tick, every * 60000);
}

// A few minutes before each Outlook meeting: a notification with the brief.
const reminded = new Set();
function startMeetingReminders() {
  const lead = (Number(process.env.FRIDAY_BRIEF_MINUTES) || 10) * 60000;
  setInterval(() => {
    let cache; try { cache = require("../src/work/outlook").load(); } catch { return; }
    if (!cache || !Array.isArray(cache.calendar)) return;
    const now = Date.now();
    for (const ev of cache.calendar) {
      const t = new Date(ev.start).getTime(), key = `${ev.subject}|${ev.start}`;
      if (t - now > 0 && t - now <= lead && !reminded.has(key)) {
        reminded.add(key);
        emit("brief-due", { event: ev });
        if (Notification.isSupported()) { const n = new Notification({ title: `In ${Math.round((t - now) / 60000)} min: ${ev.subject}`, body: "Friday has a brief ready — what's open with these people." }); n.on("click", () => { showWindow(); emit("open-brief", { event: ev }); }); n.show(); }
      }
    }
  }, 60000);
}

app.on("second-instance", showWindow);
// Quitting while recording: stop the mic and save the transcript first (it can
// be analysed later from Meetings), then quit. Never leave the mic running.
let stoppingForQuit = false;
app.on("before-quit", (e) => {
  quitting = true;
  const live = (() => { try { return api.state().listening; } catch { return null; } })();
  if (!live || stoppingForQuit) return;
  e.preventDefault();
  stoppingForQuit = true;
  const done = () => { for (const w of BrowserWindow.getAllWindows()) { try { w.destroy(); } catch {} } app.quit(); };
  Promise.race([api.stopListening({ analyse: false, cancel: true }).catch(() => {}), new Promise((r) => setTimeout(r, 8000))]).then(done, done);
});
app.on("will-quit", () => globalShortcut.unregisterAll());
app.on("window-all-closed", () => { /* stay in the tray */ });

module.exports = { dotPng };
