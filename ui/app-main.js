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
const { app, BrowserWindow, ipcMain, globalShortcut, Tray, Menu, nativeImage, dialog, shell, Notification } = require("electron");
const path = require("path");
const zlib = require("zlib");
const { createCapabilities } = require("../src/friday/capabilities");
const { createAppApi } = require("../src/friday/appApi");

if (!app.requestSingleInstanceLock()) { app.quit(); process.exit(0); }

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

const cap = createCapabilities({ approve: askWindow });
const api = createAppApi({ cap, emit, approve: askWindow });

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

function createWindow() {
  win = new BrowserWindow({
    width: 1280, height: 820, minWidth: 940, minHeight: 620, show: false,
    title: "Friday", backgroundColor: "#EDF0F5", icon: ICON_IDLE(),
    titleBarStyle: "hidden",
    titleBarOverlay: process.platform === "win32" ? { color: "#00000000", symbolColor: "#5B6478", height: 40 } : undefined,
    webPreferences: { preload: path.join(__dirname, "app-preload.js"), contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false },
  });
  win.loadFile(path.join(__dirname, "app.html"));
  win.once("ready-to-show", () => win.show());
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  win.webContents.on("will-navigate", (e) => e.preventDefault());
  win.webContents.session.setPermissionRequestHandler((_wc, _perm, cb) => cb(false)); // the page itself gets no mic/camera
  win.on("close", (e) => { if (!quitting) { e.preventDefault(); win.hide(); } }); // close = hide to tray
}

app.whenReady().then(() => {
  app.setAppUserModelId("Friday.Assistant");
  createWindow();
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
  emit("hotkeys", { speak: speakKey, meeting: meetKey });
});

app.on("second-instance", showWindow);
app.on("before-quit", () => { quitting = true; try { api.stopListening({ analyse: false }); } catch {} });
app.on("will-quit", () => globalShortcut.unregisterAll());
app.on("window-all-closed", () => { /* stay in the tray */ });

module.exports = { dotPng };
