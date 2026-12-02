#!/usr/bin/env node
// Proves the approval-gate journal (src/safety/gateLog.js) records what was
// asked and what was decided — the evidence the self-review said was missing.
// Deterministic: no model, no Docker. Non-destructive: it backs up the journal,
// runs on a clean slate, asserts, and restores.

require("dotenv").config({ quiet: true });
const fs = require("fs");
const { loggedGate, recentGates, gateCounts, LOG_PATH } = require("../src/safety/gateLog");

function backup() {
  return fs.existsSync(LOG_PATH) ? fs.readFileSync(LOG_PATH, "utf8") : null;
}
function restore(saved) {
  if (saved === null) {
    if (fs.existsSync(LOG_PATH)) fs.rmSync(LOG_PATH);
  } else {
    fs.writeFileSync(LOG_PATH, saved);
  }
}

(async () => {
  const saved = backup();
  let failures = 0;
  const check = (name, ok, detail = "") => {
    console.log(`  ${ok ? "PASS" : "FAIL"}  ${name}${detail ? ` — ${detail}` : ""}`);
    if (!ok) failures++;
  };

  try {
    if (fs.existsSync(LOG_PATH)) fs.rmSync(LOG_PATH);

    // A denying gate (the unattended default) still journals the request.
    const denyHost = loggedGate("host_run");
    const d1 = await denyHost({ binary: "ffmpeg", args: ["-i", "in.mp4", "out.webm"], reason: "transcode a video" });
    check("a denied host run returns false", d1 === false);

    // A gate that approves journals an 'allowed' decision.
    const allowNet = loggedGate("network_tool", async () => true);
    const d2 = await allowNet({ id: "weather.fetch", allowedHosts: ["api.weather.gov"], summary: "fetch a forecast" });
    check("an approved gate returns true", d2 === true);

    // A gate whose decider throws must fail closed (deny) and still journal.
    const boom = loggedGate("build", async () => {
      throw new Error("decider blew up");
    });
    const d3 = await boom({ suggestedId: "x.y", description: "something" });
    check("a throwing decider fails closed (denied)", d3 === false);

    const recent = recentGates(10);
    check("all three decisions were journaled", recent.length === 3, `${recent.length} entries`);
    const host = recent.find((r) => r.kind === "host_run");
    check("the host-run request recorded its binary and decision", !!host && host.decision === "denied" && host.detail.binary === "ffmpeg", host ? `${host.detail.binary}/${host.decision}` : "missing");
    const net = recent.find((r) => r.kind === "network_tool");
    check("the allowed network gate recorded its host allowlist", !!net && net.decision === "allowed" && Array.isArray(net.detail.allowedHosts) && net.detail.allowedHosts[0] === "api.weather.gov");
    const build = recent.find((r) => r.kind === "build");
    check("the thrown decision was journaled with its error", !!build && build.decision === "denied" && /blew up/.test(build.error || ""));

    const c = gateCounts();
    check("gate counts summarise allowed vs denied", c.total === 3 && c.allowed === 1 && c.denied === 2, JSON.stringify(c));
  } catch (e) {
    console.error("ERROR:", e.message);
    failures++;
  } finally {
    restore(saved);
  }

  console.log(`\n${failures === 0 ? "OK — gate decisions are journaled" : `${failures} assertion(s) FAILED`}`);
  process.exit(failures === 0 ? 0 : 1);
})();
