// Minimal, safe bridge for the island page: it can only ask the window to resize
// between pill and full-screen — no other Node access is exposed.
const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("islandResize", (full) => ipcRenderer.send("island-size", { full: !!full }));

// The overlay page (overlay.html) receives shape sets from the main process (which
// watches the overlay command file). Renderer only LISTENS — no Node access.
contextBridge.exposeInMainWorld("fridayOverlay", {
  onShapes: (cb) => ipcRenderer.on("overlay-shapes", (_e, shapes) => { try { cb(shapes); } catch {} }),
});

// The capture page (capture.html) is told when Node wants a webcam frame, and
// hands the frame (a data URL) + target path back for the main process to save.
contextBridge.exposeInMainWorld("fridayCapture", {
  onRequest: (cb) => ipcRenderer.on("capture-request", (_e, outFile) => { try { cb(outFile); } catch {} }),
  saveFrame: (dataUrl, outFile) => ipcRenderer.send("capture-save", { dataUrl, outFile }),
});
