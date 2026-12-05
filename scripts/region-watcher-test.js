#!/usr/bin/env node
// Hermetic tests for the screen-region watcher. Injected read()/clock.
require("dotenv").config({ quiet: true });
const assert = require("assert");
let pass = 0, fail = 0;
const t = async (name, fn) => { try { await fn(); pass++; console.log(`PASS  ${name}`); } catch (e) { fail++; console.log(`FAIL  ${name}\n      ${e.message}`); } };

const { createRegionWatch } = require("../src/desktop/regionWatcher");

(async () => {
  await t("add: requires name + read()", () => {
    const w = createRegionWatch();
    assert.ok(w.add({ name: "x" }).error && w.add({ read: () => 1 }).error && w.add({ name: "x", read: () => 1 }).ok);
  });

  await t("tick: emits 'changed' when the value changes (not on first read)", async () => {
    let seq = ["40%", "40%", "80%"]; let i = 0;
    const w = createRegionWatch();
    w.add({ name: "build", read: () => seq[i++] });
    assert.strictEqual((await w.tick()).length, 0, "first read establishes baseline, no event");
    assert.strictEqual((await w.tick()).length, 0, "same value, no event");
    const e = await w.tick();
    assert.ok(e.some((x) => x.type === "changed" && x.from === "40%" && x.to === "80%"));
  });

  await t("until: matches a target, completes the watch", async () => {
    let seq = ["Running", "Running", "Build succeeded"]; let i = 0;
    const w = createRegionWatch();
    w.add({ name: "status", read: () => seq[i++], until: /succeeded/i });
    await w.tick(); await w.tick();
    const e = await w.tick();
    assert.ok(e.some((x) => x.type === "matched" && /succeeded/.test(x.value)));
    assert.ok(w.list().find((x) => x.name === "status").done, "watch is done");
    assert.strictEqual((await w.tick()).length, 0, "done watch stops firing");
  });

  await t("tick: a throwing read is reported, not fatal", async () => {
    const w = createRegionWatch();
    w.add({ name: "boom", read: () => { throw new Error("element gone"); } });
    const e = await w.tick();
    assert.ok(e.some((x) => x.type === "error" && /element gone/.test(x.error)));
  });

  await t("remove: drops a watch", async () => {
    const w = createRegionWatch();
    w.add({ name: "a", read: () => 1 });
    assert.ok(w.remove("a").ok && w.size() === 0);
  });

  console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
