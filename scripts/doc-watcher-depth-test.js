// DEPTH battery for docWatcher — 15 adversarial scenarios. Point Friday at a folder;
// when a NEW document lands it reads + summarises it unasked (notify/speak), once
// each. The FIRST scan is a silent baseline. Everything injected (listFiles,
// summarize, notify, speak) -> no filesystem, no model, no notifications. It only
// reads — never moves/deletes/sends.
const assert = require("assert");
const DW = require("../src/work/docWatcher");

let pass = 0, fail = 0;
const seq = [];
const A = (name, fn) => seq.push([name, fn]);

A("createDocWatcher needs a dir", () => { let threw = false; try { DW.createDocWatcher({}); } catch { threw = true; } assert.ok(threw); });

A("the first scan is a silent baseline (no summaries)", async () => {
  const w = DW.createDocWatcher({ dir: "/d", listFiles: () => ["/d/a.txt", "/d/b.pdf"], summarize: async () => ({ gist: "g" }) });
  const out = await w.scan();
  assert.deepStrictEqual(out, []);
});

A("baseline marks existing files as seen (non-doc exts ignored)", async () => {
  const w = DW.createDocWatcher({ dir: "/d", listFiles: () => ["/d/a.txt", "/d/pic.png"], summarize: async () => ({ gist: "g" }) });
  await w.scan();
  assert.strictEqual(w.seenCount(), 1); // only a.txt counts; png filtered by ext
});

A("a NEW file after baseline is summarised", async () => {
  let files = ["/d/a.txt"];
  const w = DW.createDocWatcher({ dir: "/d", listFiles: () => files, summarize: async (p) => ({ gist: "gist of " + p }) });
  await w.scan();                 // baseline
  files = ["/d/a.txt", "/d/new.md"];
  const out = await w.scan();
  assert.ok(out.length === 1 && /new\.md/.test(out[0].file) && /gist of/.test(out[0].gist));
});

A("each new file is summarised only once", async () => {
  let files = ["/d/a.txt"];
  const w = DW.createDocWatcher({ dir: "/d", listFiles: () => files, summarize: async () => ({ gist: "g" }) });
  await w.scan();
  files = ["/d/a.txt", "/d/new.md"];
  await w.scan();
  const again = await w.scan();   // new.md already seen
  assert.deepStrictEqual(again, []);
});

A("notify is fired for each new document", async () => {
  const notes = [];
  let files = [];
  const w = DW.createDocWatcher({ dir: "/d", listFiles: () => files, summarize: async () => ({ gist: "the gist" }), notify: (t, m) => notes.push([t, m]) });
  await w.scan();
  files = ["/d/report.pdf"];
  await w.scan();
  assert.ok(notes.length === 1 && /New document: report\.pdf/.test(notes[0][0]) && notes[0][1] === "the gist");
});

A("speak is invoked when provided", async () => {
  const spoken = [];
  let files = [];
  const w = DW.createDocWatcher({ dir: "/d", listFiles: () => files, summarize: async () => ({ gist: "hi" }), speak: (t) => spoken.push(t) });
  await w.scan();
  files = ["/d/x.txt"];
  await w.scan();
  assert.ok(spoken.length === 1 && /new document/i.test(spoken[0]));
});

A("a bad file is recorded as an error, not thrown", async () => {
  let files = [];
  const w = DW.createDocWatcher({ dir: "/d", listFiles: () => files, summarize: async () => { throw new Error("corrupt"); } });
  await w.scan();
  files = ["/d/broken.pdf"];
  const out = await w.scan();
  assert.ok(out.length === 1 && /corrupt/.test(out[0].error));
});

A("a missing gist falls back to (no summary)", async () => {
  let files = [];
  const notes = [];
  const w = DW.createDocWatcher({ dir: "/d", listFiles: () => files, summarize: async () => ({}), notify: (t, m) => notes.push(m) });
  await w.scan();
  files = ["/d/x.txt"];
  const out = await w.scan();
  assert.ok(out[0].gist === "(no summary)" && notes[0] === "(no summary)");
});

A("a custom ext set is honoured", async () => {
  let files = [];
  const w = DW.createDocWatcher({ dir: "/d", listFiles: () => files, exts: [".log"], summarize: async () => ({ gist: "g" }) });
  await w.scan();
  files = ["/d/a.txt", "/d/server.log"];
  const out = await w.scan();
  assert.ok(out.length === 1 && /server\.log/.test(out[0].file));
});

A("default exts cover pdf/docx/txt/md/html/csv", () => assert.ok(DW.DEFAULT_EXTS.has(".pdf") && DW.DEFAULT_EXTS.has(".csv") && DW.DEFAULT_EXTS.has(".md")));

A("non-document files never trigger a summary", async () => {
  let files = [];
  const w = DW.createDocWatcher({ dir: "/d", listFiles: () => files, summarize: async () => ({ gist: "g" }) });
  await w.scan();
  files = ["/d/photo.png", "/d/clip.mp4"];
  const out = await w.scan();
  assert.deepStrictEqual(out, []);
});

A("multiple new files in one scan are all summarised", async () => {
  let files = [];
  const w = DW.createDocWatcher({ dir: "/d", listFiles: () => files, summarize: async (p) => ({ gist: p }) });
  await w.scan();
  files = ["/d/a.txt", "/d/b.md", "/d/c.csv"];
  const out = await w.scan();
  assert.strictEqual(out.length, 3);
});

A("the summary object is returned alongside the gist", async () => {
  let files = [];
  const w = DW.createDocWatcher({ dir: "/d", listFiles: () => files, summarize: async () => ({ gist: "g", extra: 1 }) });
  await w.scan();
  files = ["/d/x.txt"];
  const out = await w.scan();
  assert.strictEqual(out[0].summary.extra, 1);
});

(async () => { for (const [n, fn] of seq) { try { await fn(); pass++; } catch (e) { fail++; console.log("FAIL ", n, "\n      ", String((e && e.message) || e).split("\n")[0]); } } console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0); })();
