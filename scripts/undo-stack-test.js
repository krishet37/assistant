#!/usr/bin/env node
// Hermetic tests for the action undo stack. Injected clock; undo closures mutate
// a local state object so we can prove reversal.
require("dotenv").config({ quiet: true });
const assert = require("assert");

let pass = 0, fail = 0;
const t = async (name, fn) => { try { await fn(); pass++; console.log(`PASS  ${name}`); } catch (e) { fail++; console.log(`FAIL  ${name}\n      ${e.message}`); } };

const { createUndoStack } = require("../src/desktop/undoStack");

(async () => {
  await t("record + undo: reverses the most recent action", async () => {
    const state = { files: ["a", "b"] };
    const u = createUndoStack();
    u.record({ label: "deleted c", undo: () => state.files.push("c") });
    const r = await u.undo();
    assert.ok(r.ok && r.label === "deleted c" && state.files.includes("c"));
  });

  await t("undo: nothing to undo when stack empty / all undone", async () => {
    const u = createUndoStack();
    assert.ok((await u.undo()).ok === false);
    u.record({ label: "x", undo: () => {} });
    await u.undo();
    assert.ok((await u.undo()).ok === false, "already undone -> nothing left");
  });

  await t("undoSince / undoLastMinutes: reverses a time window newest-first", async () => {
    let clock = 0; const order = [];
    const u = createUndoStack({ now: () => clock });
    clock = 0;        u.record({ label: "old", undo: () => order.push("old") });     // t=0 (outside window)
    clock = 10 * 60000; u.record({ label: "m1", undo: () => order.push("m1") });     // t=10min
    clock = 10 * 60000 + 1000; u.record({ label: "m2", undo: () => order.push("m2") });
    clock = 10 * 60000 + 2000; // "now"
    const r = await u.undoLastMinutes(5); // last 5 min -> m1, m2 (not old)
    assert.deepStrictEqual(order, ["m2", "m1"], "newest-first");
    assert.ok(r.count === 2 && !r.undone.includes("old"));
  });

  await t("undoSince: stops cleanly if one action can't be undone", async () => {
    let clock = 1000; const done = [];
    const u = createUndoStack({ now: () => clock });
    u.record({ label: "ok1", undo: () => done.push("ok1"), at: 1000 });
    u.record({ label: "boom", undo: () => { throw new Error("cannot reverse"); }, at: 1500 });
    clock = 2000;
    const r = await u.undoSince(60000);
    assert.ok(r.failed && r.failed.label === "boom" && /cannot reverse/.test(r.failed.error));
    assert.ok(r.count === 0 && !done.includes("ok1"), "stopped at boom before reaching older ok1");
  });

  await t("list: shows undoable actions newest-first, hides undone by default", async () => {
    const u = createUndoStack();
    u.record({ label: "a", undo: () => {} });
    u.record({ label: "b", undo: () => {} });
    await u.undo(); // undo b
    const open = u.list();
    assert.ok(open.length === 1 && open[0].label === "a");
    assert.ok(u.list({ includeUndone: true }).length === 2);
  });

  await t("record: rejects a non-function undo", () => {
    const u = createUndoStack();
    assert.throws(() => u.record({ label: "bad", undo: "not a fn" }));
  });

  console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
