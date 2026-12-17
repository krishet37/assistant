// Main-process side of call recording: opens the hidden capture window, gives it
// Windows loopback ("what the PC is playing") plus the microphone, and feeds the
// chunks to src/desktop/callAudio (local Whisper transcription).
// Shaped like src/desktop/listen's startContinuous(), so the app's meeting
// recorder can use either.
const path = require("path");
const { BrowserWindow, ipcMain, session, desktopCapturer } = require("electron");
const { createCallTranscriber } = require("../src/desktop/callAudio");

let sessionReady = false;
function captureSession() {
  const ses = session.fromPartition("friday-capture");
  if (!sessionReady) {
    // Only this hidden window may use the mic / system audio.
    ses.setPermissionRequestHandler((_wc, perm, cb) => cb(perm === "media" || perm === "display-capture"));
    ses.setPermissionCheckHandler((_wc, perm) => perm === "media" || perm === "display-capture");
    ses.setDisplayMediaRequestHandler((_req, cb) => {
      desktopCapturer.getSources({ types: ["screen"] }).then((s) => cb({ video: s[0], audio: "loopback" })).catch(() => cb({}));
    });
    sessionReady = true;
  }
  return ses;
}

function createCallListen({ meName = () => "Me" } = {}) {
  return {
    kind: "call",
    // onPcm: raw audio only (voice enrolment) — nothing is transcribed or saved
    startContinuous({ onText, onReady = () => {}, onStatus = () => {}, dir, callAudio = true, onPcm = null }) {
      const win = new BrowserWindow({ show: false, webPreferences: { preload: path.join(__dirname, "audio-capture-preload.js"), contextIsolation: true, sandbox: true, session: captureSession(), backgroundThrottling: false } });
      const tx = onPcm ? null : createCallTranscriber({ dir, onText, meName: meName(), onState: (s) => onStatus(s) });
      let resolveDone, stoppedAck;
      const done = new Promise((r) => (resolveDone = r));
      const ack = new Promise((r) => (stoppedAck = r));
      const from = (e) => e.sender === win.webContents;
      const onChunk = (e, c) => { if (!from(e)) return; const x = { ...c, pcm: new Int16Array(c.pcm) }; if (onPcm) onPcm(x); else tx.addChunk(x); };
      const onSt = (e, s) => { if (!from(e)) return; onStatus(s); if (s.me || s.them) onReady(s); else resolveDone({ ok: false, error: s.micError || s.callError || "no audio" }); };
      const onStopped = (e) => { if (from(e)) stoppedAck(); };
      ipcMain.on("capture:chunk", onChunk); ipcMain.on("capture:status", onSt); ipcMain.on("capture:stopped", onStopped);
      win.loadFile(path.join(__dirname, "audio-capture.html")).then(() => win.webContents.send("capture:start", { callAudio }));
      const cleanup = () => { ipcMain.removeListener("capture:chunk", onChunk); ipcMain.removeListener("capture:status", onSt); ipcMain.removeListener("capture:stopped", onStopped); try { win.destroy(); } catch {} };
      let finishing = null;
      const finish = ({ onProgress } = {}) => finishing || (finishing = (async () => {
        try { win.webContents.send("capture:stop"); } catch {}
        await Promise.race([ack, new Promise((r) => setTimeout(r, 3000))]);
        cleanup(); // the mic and call audio are off from here
        const r = tx ? await tx.finish({ onProgress }) : { failures: 0, dropped: 0 };
        resolveDone({ ok: true, failures: r.failures, dropped: r.dropped });
        return r;
      })());
      const cancel = () => { if (tx) tx.cancel(); return finish(); };
      return { stop: () => { finish(); }, finish, cancel, done, pending: () => (tx ? tx.pending() : 0), speakers: () => tx && tx.speakers(), rename: (a, b) => (tx ? tx.rename(a, b) : { error: "not recording" }), claimAsMe: (l) => (tx ? tx.claimAsMe(l) : { ok: false, error: "not recording" }), final: () => tx && tx.final() };
    },
  };
}

module.exports = { createCallListen };
