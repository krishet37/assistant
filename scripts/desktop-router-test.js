#!/usr/bin/env node
// Hermetic tests for the desktop goal router (src/desktop/desktopRouter.js) — the
// bridge that fixes the first-user finding "Friday has the powers but chat can't
// reach them". Proves: plain-English goals CLASSIFY to the right capability,
// unknown goals fall back (never a wrong guess), and each kind DISPATCHES to the
// injected capability with gating preserved.
require("dotenv").config({ quiet: true });
const assert = require("assert");
const { classifyGoal, runDesktopGoal, findApp } = require("../src/desktop/desktopRouter");

let pass = 0, fail = 0;
const t = async (name, fn) => { try { await fn(); pass++; console.log(`PASS  ${name}`); } catch (e) { fail++; console.log(`FAIL  ${name}\n      ${e.message}`); } };

(async () => {
  // ---- classify ----
  await t("classify: arrange / snap / side by side", () => {
    for (const g of ["arrange my windows side by side", "snap these windows", "tile the windows", "put them side-by-side"]) assert.strictEqual(classifyGoal(g).kind, "arrange", g);
  });
  await t("classify: free RAM / close heavy apps", () => {
    for (const g of ["free up some memory", "reduce my RAM usage", "close a heavy background app to free memory"]) assert.strictEqual(classifyGoal(g).kind, "free_ram", g);
  });
  await t("classify: close a named app", () => {
    const c = classifyGoal("close Chrome");
    assert.strictEqual(c.kind, "close_app");
    assert.strictEqual(c.app.key, "chrome");
  });
  await t("classify: open/operate a named app", () => {
    const c = classifyGoal("open Notepad and type hello world");
    assert.strictEqual(c.kind, "operate");
    assert.strictEqual(c.app.exe, "notepad");
    assert.strictEqual(classifyGoal("open the calculator and compute 15 times 12").app.exe, "calc");
  });
  await t("classify: window ops (focus/min/max)", () => {
    assert.deepStrictEqual([classifyGoal("minimize Excel").kind, classifyGoal("minimize Excel").verb], ["window_op", "minimize"]);
    assert.strictEqual(classifyGoal("bring up Chrome").verb, "focus");
  });
  await t("classify: unknown goal falls back (no wrong guess)", () => {
    for (const g of ["write me a poem", "what's the weather", "", "do the thing"]) assert.strictEqual(classifyGoal(g).kind, "unknown", g);
  });
  await t("findApp matches multi-word app names (power bi) and whole words only", () => {
    assert.strictEqual(findApp("export from power bi").key, "power bi");
    assert.strictEqual(findApp("I calculated it"), null); // 'calc' not a whole word
  });

  await t("classify: run/replay a LEARNED skill (by name or id token), not 'operate'", () => {
    const learnedSkills = [{ id: "calc-48x7", name: "Compute 48 x 7" }, { id: "export-report", name: "Export report" }];
    // "calc" is also an app alias — must still resolve to run_skill, not operate.
    const c = classifyGoal("run my calc skill", { learnedSkills });
    assert.strictEqual(c.kind, "run_skill");
    assert.strictEqual(c.skill.id, "calc-48x7");
    assert.strictEqual(classifyGoal("replay the export report", { learnedSkills }).skill.id, "export-report");
    // no learned skills -> never a run_skill
    assert.notStrictEqual(classifyGoal("run my calc skill", { learnedSkills: [] }).kind, "run_skill");
  });

  await t("run_skill: dispatches to the deterministic skill runner (NOT the model)", async () => {
    let ran = null;
    const r = await runDesktopGoal("run my calc skill", {
      learnedSkills: [{ id: "calc-48x7", name: "Compute 48 x 7" }],
      skillsRun: async (id) => (ran = id, { ok: true, note: "done" }),
    });
    assert.ok(r.handled && r.ok && ran === "calc-48x7", r.message);
    assert.ok(/free, no model/.test(r.message), "message makes clear it was a free replay");
  });

  await t("run_skill: a drifted skill reports needs-reheal, doesn't fake success", async () => {
    const r = await runDesktopGoal("replay export", {
      learnedSkills: [{ id: "export", name: "export" }],
      skillsRun: async () => ({ ok: false, needsReheal: true, note: "button gone" }),
    });
    assert.ok(r.handled && !r.ok && r.needsReheal && /re-record/.test(r.message));
  });

  await t("classify: save vs restore a named layout, name extracted", () => {
    assert.deepStrictEqual([classifyGoal("save this as my work layout").kind, classifyGoal("save this as my work layout").layoutName], ["save_layout", "work"]);
    assert.deepStrictEqual([classifyGoal("set up my coding layout").kind, classifyGoal("set up my coding layout").layoutName], ["restore_layout", "coding"]);
    assert.strictEqual(classifyGoal("restore my work layout").kind, "restore_layout");
    assert.strictEqual(classifyGoal("arrange my dev layout").kind, "restore_layout"); // layout beats arrange
  });

  await t("save_layout: saves via the layouts store with a name", async () => {
    let saved = null;
    const r = await runDesktopGoal("save this as my work layout", { layouts: { save: (n) => (saved = n, { ok: true, name: "work", count: 3 }) } });
    assert.ok(r.handled && r.ok && saved === "work", r.message);
    assert.ok(/set up my work layout/.test(r.message), "tells the user how to restore it");
  });

  await t("save_layout: no name -> asks for one", async () => {
    const r = await runDesktopGoal("save this layout", { layouts: { save: () => ({ ok: true }) } });
    assert.ok(r.handled && !r.ok && /what should I call/.test(r.message));
  });

  await t("restore_layout: restores and reports missing windows", async () => {
    const r = await runDesktopGoal("set up my work layout", { layouts: { list: () => [{ name: "work" }], restore: async () => ({ ok: true, name: "work", restored: ["A", "B"], missing: ["C"] }) } });
    assert.ok(r.handled && r.ok && /moved 2 windows back/.test(r.message) && /not open/.test(r.message));
  });

  await t("restore_layout: no name + no layouts -> helpful nudge", async () => {
    const r = await runDesktopGoal("set up my layout", { layouts: { list: () => [], restore: async () => ({}) } });
    assert.ok(r.handled && !r.ok && /haven't saved any layouts/.test(r.message));
  });

  await t("classify BILINGUAL: Hinglish (romanized Hindi) commands", () => {
    assert.strictEqual(classifyGoal("ram khaali karo").kind, "free_ram");
    assert.strictEqual(classifyGoal("memory saaf karo").kind, "free_ram");
    assert.strictEqual(classifyGoal("windows side by side karo").kind, "arrange");
    assert.strictEqual(classifyGoal("meri windows vyavasthit karo").kind, "arrange");
    assert.strictEqual(classifyGoal("chrome band karo").kind, "close_app");
    assert.strictEqual(classifyGoal("notepad kholo").kind, "operate");
    assert.strictEqual(classifyGoal("calculator chalu karo").kind, "operate");
    assert.strictEqual(classifyGoal("excel chota karo").kind, "window_op");
  });

  await t("classify BILINGUAL: Devanagari commands", () => {
    assert.strictEqual(classifyGoal("रैम खाली करो").kind, "free_ram");
    assert.strictEqual(classifyGoal("विंडो व्यवस्थित करो").kind, "arrange");
    assert.strictEqual(classifyGoal("chrome बंद करो").kind, "close_app");
    assert.strictEqual(classifyGoal("notepad खोलो").kind, "operate");
  });

  await t("classify BILINGUAL: run a learned skill in Hinglish", () => {
    const learnedSkills = [{ id: "calc-48x7", name: "Compute 48 x 7" }];
    assert.strictEqual(classifyGoal("calc skill chalao", { learnedSkills }).kind, "run_skill");
    assert.strictEqual(classifyGoal("calc wala kaam dobara karo", { learnedSkills }).kind, "run_skill");
  });

  // ---- dispatch (injected capabilities) ----
  const windows = { windows: [{ title: "Claude", minimized: false }, { title: "Chrome", minimized: false }, { title: "Program Manager", minimized: false }] };

  await t("arrange: snaps the top two real windows left/right", async () => {
    const calls = [];
    const r = await runDesktopGoal("arrange my windows side by side", {
      manageWindows: { list: () => windows, snapLeft: async (w) => (calls.push(["L", w]), { ok: true }), snapRight: async (w) => (calls.push(["R", w]), { ok: true }) },
    });
    assert.ok(r.handled && r.ok, r.message);
    assert.deepStrictEqual(calls, [["L", "Claude"], ["R", "Chrome"]]); // Program Manager excluded
  });

  await t("arrange: refuses with fewer than two windows", async () => {
    const r = await runDesktopGoal("snap windows", { manageWindows: { list: () => ({ windows: [{ title: "Solo", minimized: false }] }) } });
    assert.ok(r.handled && !r.ok && /two open windows/.test(r.message));
  });

  await t("free_ram: closes the top safe hog (gated) and lists candidates", async () => {
    let killed = null;
    const r = await runDesktopGoal("free up memory", {
      processControl: {
        suggestClosable: () => ({ suggestions: [{ name: "chrome", ramMB: 1300 }, { name: "slack", ramMB: 500 }] }),
        kill: async (name) => (killed = name, { ok: true }),
      }, approve: async () => true,
    });
    assert.ok(r.handled && r.ok && killed === "chrome", r.message);
    assert.ok(/1300MB/.test(r.message) && r.candidates.length === 2);
  });

  await t("free_ram: nothing safe -> no action, honest message (not a reckless kill)", async () => {
    let killed = false;
    const r = await runDesktopGoal("free up ram", { processControl: { suggestClosable: () => ({ suggestions: [] }), kill: async () => (killed = true, { ok: true }) }, approve: async () => true });
    assert.ok(r.handled && r.noAction && !killed);
  });

  await t("SAFETY: free_ram respects a declined approval", async () => {
    let killed = false;
    const r = await runDesktopGoal("free memory", { processControl: { suggestClosable: () => ({ suggestions: [{ name: "chrome", ramMB: 900 }] }), kill: async (name, approve) => (await approve()) ? (killed = true, { ok: true }) : { ok: false, declined: true } }, approve: async () => false });
    assert.ok(r.handled && !r.ok && r.declined && !killed);
  });

  await t("close_app: routes to closeApp with the app title", async () => {
    let closed = null;
    const r = await runDesktopGoal("close Chrome", { closeApp: async (w) => (closed = w, { ok: true }) });
    assert.ok(r.handled && r.ok && closed === "Chrome");
  });

  await t("operate: drives the app via operateApp with launch + window", async () => {
    let got = null;
    const r = await runDesktopGoal("open notepad and type hi", { operateApp: async (goal, o) => (got = o, { ok: true, note: "typed hi" }) });
    assert.ok(r.handled && r.ok, r.message);
    assert.strictEqual(got.launch, "notepad");
    assert.strictEqual(got.window, "Notepad");
  });

  await t("window_op: focuses the named window", async () => {
    let focused = null;
    const r = await runDesktopGoal("bring up Chrome", { manageWindows: { focus: async (w) => (focused = w, { ok: true }) } });
    assert.ok(r.handled && r.ok && focused === "Chrome");
  });

  await t("RESILIENCE: a capability that THROWS is caught, reported cleanly (never crashes the turn)", async () => {
    const r = await runDesktopGoal("free up memory", {
      processControl: { suggestClosable: () => ({ suggestions: [{ name: "x", ramMB: 500 }] }), kill: async () => { throw new Error("shell died"); } },
      approve: async () => true,
    });
    assert.ok(r.handled && !r.ok && /error: shell died/.test(r.message), "throw surfaced as a clean failure");
    // also when manageWindows.snap throws
    const r2 = await runDesktopGoal("arrange windows", { manageWindows: { list: () => ({ windows: [{ title: "A", minimized: false }, { title: "B", minimized: false }] }), snapLeft: async () => { throw new Error("win32 fail"); }, snapRight: async () => ({ ok: true }) } });
    assert.ok(r2.handled && !r2.ok, "snap throw handled");
  });

  await t("no capability wired -> fallback (caller keeps old path)", async () => {
    assert.ok((await runDesktopGoal("arrange windows", {})).fallback);
    assert.ok((await runDesktopGoal("write a poem", {})).fallback);
  });

  console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
