#!/usr/bin/env node
// Hermetic tests for the new desktop capabilities (clipboard, window info,
// notify, gated media control). Injected runners — nothing real happens.
require("dotenv").config({ quiet: true });
const assert = require("assert");
const fs = require("fs");
const clipboard = require("../src/desktop/clipboard");
const windowInfo = require("../src/desktop/windowInfo");
const notify = require("../src/desktop/notify");
const media = require("../src/desktop/mediaControl");
const { recentGates, LOG_PATH } = require("../src/safety/gateLog");

let pass = 0, fail = 0;
const t = async (name, fn) => { try { await fn(); pass++; console.log(`PASS  ${name}`); } catch (e) { fail++; console.log(`FAIL  ${name}\n      ${e.message}`); } };

(async () => {
  const saved = fs.existsSync(LOG_PATH) ? fs.readFileSync(LOG_PATH, "utf8") : null;
  if (fs.existsSync(LOG_PATH)) fs.rmSync(LOG_PATH);
  try {
    await t("clipboard.read returns the clipboard text", async () => {
      const r = clipboard.read({ run: () => "copied text\r\n" });
      assert(r.ok && r.text === "copied text\n", JSON.stringify(r));
    });
    await t("clipboard.write pipes text via stdin (no interpolation)", async () => {
      let gotInput = null;
      const r = clipboard.write("some 'tricky' text", { run: (script, opts) => { gotInput = opts && opts.input; return ""; } });
      assert(r.ok && gotInput === "some 'tricky' text", JSON.stringify({ r, gotInput }));
    });
    await t("windowInfo.openWindows parses app + title", async () => {
      const ws = windowInfo.openWindows({ run: () => JSON.stringify([{ Name: "Code", MainWindowTitle: "file.js" }, { Name: "chrome", MainWindowTitle: "Gmail" }]) });
      assert(ws.length === 2 && ws[0].app === "Code" && ws[0].title === "file.js", JSON.stringify(ws));
    });
    await t("notify sends a balloon, text capped", async () => {
      let script = "";
      const r = notify.notify("Friday", "Battery low", { run: (s) => { script = s; return ""; } });
      assert(r.ok && /ShowBalloonTip/.test(script) && /Battery low/.test(script), script.slice(0, 80));
    });
    await t("media controls DENY by default (nothing runs)", async () => {
      const calls = [];
      const run = (b, a) => (calls.push(`${b} ${(a || []).join(" ")}`), "");
      assert((await media.mute({ run })).declined === true);
      assert((await media.lockScreen({ run })).declined === true);
      assert((await media.sleep({ run })).declined === true);
      assert(calls.length === 0, JSON.stringify(calls));
    });
    await t("approved lock runs LockWorkStation", async () => {
      let cmd = "";
      const r = await media.lockScreen({ approve: async () => true, run: (b, a) => { cmd = `${b} ${a.join(" ")}`; return ""; } });
      assert(r.ok && /LockWorkStation/.test(cmd), cmd);
    });
    await t("approved volume-up sends the media key the right number of times", async () => {
      let script = "";
      const r = await media.adjustVolume({ direction: "up", steps: 3, approve: async () => true, run: (b, a) => { script = a[a.length - 1]; return ""; } });
      assert(r.ok && /175/.test(script) && /\$i -lt 3/.test(script), script);
    });
    await t("every media action was journaled", () => {
      const kinds = recentGates(50).filter((g) => g.kind === "media_control");
      assert(kinds.length >= 5, `media_control gates: ${kinds.length}`);
    });
  } finally {
    if (saved === null) { if (fs.existsSync(LOG_PATH)) fs.rmSync(LOG_PATH); } else fs.writeFileSync(LOG_PATH, saved);
  }
  console.log(`\n${fail === 0 ? "OK" : "FAILED"} — ${pass} passed, ${fail} failed`);
  process.exit(fail === 0 ? 0 : 1);
})();
