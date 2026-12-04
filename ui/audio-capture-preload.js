// Bridge for the hidden audio-capture window: it can only receive start/stop
// and hand audio chunks back to Friday. No Node, no files.
const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("capture", {
  onStart: (fn) => ipcRenderer.on("capture:start", (_e, o) => fn(o || {})),
  onStop: (fn) => ipcRenderer.on("capture:stop", () => fn()),
  chunk: (c) => ipcRenderer.send("capture:chunk", c),
  status: (s) => ipcRenderer.send("capture:status", s),
  stopped: () => ipcRenderer.send("capture:stopped"),
});
