#!/usr/bin/env node
// Hermetic tests for do-it-while-away deferred autonomy. Temp store, injected
// state/runner/clock — no timers, no real tasks run.
require("dotenv").config({ quiet: true });
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");

const TMP = path.join(os.tmpdir(), `friday-deferred-${process.pid}.json`);
process.env.FRIDAY_DEFERRED_FILE = TMP;
try { fs.unlinkSync(TMP); } catch {}

let pass = 0, fail = 0;
const t = async (name, fn) => { try { await fn(); pass++; console.log(`PASS  ${name}`); } catch (e) { fail++; console.log(`FAIL  ${name}\n      ${e.message}`); } };

const df = require("../src/desktop/deferredTasks");

(async () => {
  await t("queue: needs a goal AND a trigger", () => {
    assert.ok(df.queue({ goal: "" , trigger: { idleMin: 5 } }).error);
    assert.ok(df.queue({ goal: "back up", trigger: {} }).error);
    assert.ok(df.queue({ goal: "back up Downloads", trigger: { idleMin: 10 } }).ok);
  });

  await t("idle trigger: due only once idle long enough", () => {
    assert.strictEqual(df.due({ idleMs: 5 * 60000 }).length, 0, "5 min idle < 10 min trigger");
    assert.strictEqual(df.due({ idleMs: 12 * 60000 }).length, 1, "12 min idle fires it");
  });

  await t("appOpen trigger: fires when that app is open", () => {
    df.queue({ goal: "export the sheet", trigger: { appOpen: "Excel" } });
    assert.strictEqual(df.due({ openWindows: ["Chrome"] }).length, 0);
    const due = df.due({ openWindows: ["Book1 - Excel"] });
    assert.ok(due.some((x) => /export the sheet/.test(x.goal)));
  });

  await t("atHour trigger: fires only after the hour", () => {
    df.queue({ goal: "evening digest", trigger: { atHour: 18 } });
    const noonCount = df.due({}, { now: new Date(2026, 11, 5, 12, 0).getTime() }).length;
    const eveCount = df.due({}, { now: new Date(2026, 11, 5, 19, 0).getTime() }).length;
    assert.ok(eveCount > noonCount);
  });

  await t("tick: runs due tasks via the runner, marks done/failed", async () => {
    const ran = [];
    const r = await df.tick({ idleMs: 20 * 60000, openWindows: ["Excel"] }, { run: async (g) => (ran.push(g), /export/.test(g) ? { ok: true } : { ok: true }) });
    assert.ok(r.count >= 2 && ran.some((g) => /back up Downloads/.test(g)) && ran.some((g) => /export the sheet/.test(g)));
    assert.ok(df.list({ status: "done" }).length >= 2);
    // a fired task is no longer pending/ due
    assert.strictEqual(df.due({ idleMs: 20 * 60000, openWindows: ["Excel"] }).filter((x) => x.status === "pending").length, 0);
  });

  await t("tick: a throwing runner marks the task failed, not crash", async () => {
    df.queue({ goal: "boom", trigger: { idleMin: 1 } });
    const r = await df.tick({ idleMs: 99 * 60000 }, { run: async () => { throw new Error("nope"); } });
    assert.ok(r.fired.some((f) => f.goal === "boom" && f.status === "failed"));
  });

  await t("cancel: removes a queued task", () => {
    const q = df.queue({ goal: "to cancel", trigger: { idleMin: 30 } });
    assert.ok(df.cancel(q.task.id).ok && !df.list().some((x) => x.id === q.task.id));
  });

  try { fs.unlinkSync(TMP); } catch {}
  console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
