// The only bridge between the Friday window and the rest of the app. The page
// gets these few functions — no Node, no file system, no shell.
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("friday", {
  call: (method, ...args) => ipcRenderer.invoke("friday:call", method, args),
  pickFile: (opts) => ipcRenderer.invoke("friday:pickFile", opts || {}),
  openPath: (p) => ipcRenderer.invoke("friday:openPath", p),
  showInFolder: (p) => ipcRenderer.invoke("friday:showInFolder", p),
  makeShortcuts: () => ipcRenderer.invoke("friday:makeShortcuts"),
  onEvent: (fn) => ipcRenderer.on("friday:event", (_e, msg) => fn(msg)),
  onApprove: (fn) => ipcRenderer.on("friday:approve", (_e, req) => fn(req)),
  answerApproval: (id, yes) => ipcRenderer.send("friday:approval", { id, yes: !!yes }),
});
