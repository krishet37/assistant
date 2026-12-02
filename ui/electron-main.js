// The real floating Dynamic Island — a frameless, transparent, always-on-top
// Electron window pinned to the top of the screen, showing Friday's live pill.
// It starts the island server wired to Friday (so the pill reflects real state and
// is two-way), loads the island in app mode, registers a global hotkey to toggle
// it, and resizes to full-screen when the panel expands.
//
//   npm install electron            # one time
//   npm run island-app
const { app, BrowserWindow, globalShortcut, ipcMain, screen, session } = require("electron");
const path = require("path");
const fs = require("fs");

// Start the island server, wired to Friday's dispatch (scripts/island-live.js
// calls server.listen on load). If the port is taken, the window still loads
// whatever is already serving it.
try { require("../scripts/island-live.js"); } catch (e) { console.error("island server failed to start:", e.message); }

const PORT = Number(process.env.FRIDAY_UI_PORT) || 4917;
const PILL = { w: 540, h: 130 };
let win = null;

function pillBounds() {
  const { width } = screen.getPrimaryDisplay().workAreaSize;
  return { x: Math.round((width - PILL.w) / 2), y: 8, width: PILL.w, height: PILL.h };
}

function createWindow() {
  win = new BrowserWindow({
    ...pillBounds(),
    frame: false, transparent: true, resizable: false, movable: true,
    alwaysOnTop: true, skipTaskbar: true, hasShadow: false, fullscreenable: false,
    webPreferences: { preload: path.join(__dirname, "preload.js"), contextIsolation: true },
  });
  win.setAlwaysOnTop(true, "screen-saver"); // above full-screen apps too
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  win.loadURL(`http://localhost:${PORT}/?app`);
}

// The page asks to grow (full-screen panel) or shrink (back to pill).
ipcMain.on("island-size", (_e, { full }) => {
  if (!win) return;
  const wa = screen.getPrimaryDisplay().workAreaSize;
  if (full) win.setBounds({ x: wa.width ? Math.round((wa.width - Math.min(920, wa.width)) / 2) : 0, y: 70, width: Math.min(920, wa.width), height: Math.min(640, wa.height - 100) });
  else win.setBounds(pillBounds());
});

// --- Draw-on-screen overlay (#1): a full-screen, transparent, CLICK-THROUGH
// window that renders the shapes Friday writes to the overlay command file. The
// main process watches that file and pushes shapes to the renderer. ---
const OVERLAY_FILE = process.env.FRIDAY_OVERLAY_FILE || path.join(__dirname, "..", "data", "friday", "overlay.json");
let overlayWin = null;
function createOverlay() {
  const { width, height } = screen.getPrimaryDisplay().bounds;
  overlayWin = new BrowserWindow({
    x: 0, y: 0, width, height,
    frame: false, transparent: true, resizable: false, movable: false,
    alwaysOnTop: true, skipTaskbar: true, hasShadow: false, focusable: false, fullscreenable: false,
    webPreferences: { preload: path.join(__dirname, "preload.js"), contextIsolation: true },
  });
  overlayWin.setIgnoreMouseEvents(true, { forward: true }); // clicks pass THROUGH to the apps below
  overlayWin.setAlwaysOnTop(true, "screen-saver");
  overlayWin.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  overlayWin.loadFile(path.join(__dirname, "overlay.html"));
  const push = () => { try { const d = JSON.parse(fs.readFileSync(OVERLAY_FILE, "utf8")); overlayWin.webContents.send("overlay-shapes", d.shapes || []); } catch {} };
  overlayWin.webContents.on("did-finish-load", push);
  try { fs.mkdirSync(path.dirname(OVERLAY_FILE), { recursive: true }); if (!fs.existsSync(OVERLAY_FILE)) fs.writeFileSync(OVERLAY_FILE, JSON.stringify({ gen: 0, shapes: [] })); fs.watch(OVERLAY_FILE, { persistent: false }, push); } catch (e) { console.error("overlay watch failed:", e.message); }
}

// --- In-house webcam capture (#4): a hidden window holds the camera; when Node
// writes a capture request, forward it to the page, and save the returned frame. ---
const WEBCAM_REQ = process.env.FRIDAY_WEBCAM_REQ || path.join(__dirname, "..", "data", "friday", "webcam-request.json");
let captureWin = null;
function createCapture() {
  captureWin = new BrowserWindow({ width: 320, height: 240, show: false, webPreferences: { preload: path.join(__dirname, "preload.js"), contextIsolation: true } });
  captureWin.loadFile(path.join(__dirname, "capture.html"));
  const onReq = () => { try { const r = JSON.parse(fs.readFileSync(WEBCAM_REQ, "utf8")); if (r.outFile) captureWin.webContents.send("capture-request", r.outFile); } catch {} };
  try { fs.mkdirSync(path.dirname(WEBCAM_REQ), { recursive: true }); if (!fs.existsSync(WEBCAM_REQ)) fs.writeFileSync(WEBCAM_REQ, JSON.stringify({ gen: 0 })); fs.watch(WEBCAM_REQ, { persistent: false }, onReq); } catch (e) { console.error("webcam watch failed:", e.message); }
}
ipcMain.on("capture-save", (_e, { dataUrl, outFile }) => {
  try { const b64 = String(dataUrl).replace(/^data:image\/\w+;base64,/, ""); fs.writeFileSync(outFile, Buffer.from(b64, "base64")); } catch (err) { console.error("save frame failed:", err.message); }
});

app.whenReady().then(() => {
  // Allow the in-house capture window to use the camera (Electron blocks
  // getUserMedia by default). We only ever grant "media"; nothing else.
  try {
    session.defaultSession.setPermissionRequestHandler((_wc, permission, cb) => cb(permission === "media"));
    session.defaultSession.setPermissionCheckHandler((_wc, permission) => permission === "media");
  } catch (e) { console.error("permission handler failed:", e.message); }
  createWindow();
  createOverlay();
  createCapture();
  // Global summon/dismiss hotkey.
  globalShortcut.register("Alt+Shift+S", () => { if (win) (win.isVisible() ? win.hide() : win.show()); });
  app.on("activate", () => { if (!BrowserWindow.getAllWindows().length) createWindow(); });
});

app.on("window-all-closed", () => app.quit());
app.on("will-quit", () => globalShortcut.unregisterAll());
