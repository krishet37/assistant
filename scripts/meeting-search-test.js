// Meetings R5: "what did Dana say about pricing?" across saved transcripts,
// by speaker and topic. Hermetic: transcripts written to a temp dir.
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "meeting-search-"));
process.env.FRIDAY_DATA_DIR = TMP; process.env.SERGIO_DATA_DIR = TMP;
process.env.FRIDAY_ME_NAME = "Alex";
const S = require("../src/work/meetingSearch");
const root = path.join(TMP, "meetings");

let pass = 0, fail = 0;
async function t(name, fn) { try { await fn(); pass++; console.log("PASS ", name); } catch (e) { fail++; console.log("FAIL ", name, "\n     ", String(e && e.stack || e).split("\n").slice(0, 3).join("\n      ")); } }

function meeting(id, title, startedAt, lines) {
  const d = path.join(root, id); fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(d, "meta.json"), JSON.stringify({ id, title, startedAt }));
  fs.writeFileSync(path.join(d, "transcript.txt"), lines.join("\n") + "\n");
}
meeting("2026-12-01-1000-pricing", "Pricing review", "2026-12-01T10:00:00Z", [
  "Dana Brooks: The pricing for the pilot should stay at twelve lakh.",
  "Alex: I'll update the deck with that price.",
  "Morgan: Venue is booked for the 18th.",
]);
meeting("2026-12-10-1000-launch", "Launch sync", "2026-12-10T10:00:00Z", [
  "Dana: We may need to revisit pricing after the beta.",
  "Speaker B: I can draft the FAQ.",
  "Alex: Pricing changes need legal sign-off first.",
]);
fs.mkdirSync(path.join(root, "empty-dir"), { recursive: true }); // no transcript: skipped

(async () => {
  await t("parseQuery understands the common ways of asking; ordinary commands are not searches", () => {
    assert.deepStrictEqual(S.parseQuery("What did Dana say about pricing?"), { speaker: "Dana", topic: "pricing" });
    assert.deepStrictEqual(S.parseQuery("what did I say about pricing", { meName: "Alex" }), { speaker: "Alex", topic: "pricing" });
    assert.deepStrictEqual(S.parseQuery("who said venue"), { speaker: null, topic: "venue" });
    assert.deepStrictEqual(S.parseQuery("search meetings for legal sign-off"), { speaker: null, topic: "legal sign-off" });
    assert.deepStrictEqual(S.parseQuery("what did Morgan say"), { speaker: "Morgan", topic: "" });
    for (const x of ["what do I owe Dana", "record a meeting", "Speaker B is Dana", "who owes what"]) assert.strictEqual(S.parseQuery(x), null, x);
  });

  await t("search by speaker + topic: first name matches 'Dana Brooks' and 'Dana'; others' lines are left out", () => {
    const h = S.search({ speaker: "Dana", topic: "pricing" }, { root, meName: "Alex" });
    assert.deepStrictEqual(h.map((x) => x.meeting), ["Launch sync", "Pricing review"], "newest first at equal score");
    assert.ok(h.every((x) => /^Dana/.test(x.speaker)));
  });

  await t("you: 'what did I say' finds your lines; word forms match (price ~ pricing)", () => {
    const h = S.search({ speaker: "Alex", topic: "price" }, { root, meName: "Alex" });
    assert.ok(h.length >= 2 && h.every((x) => x.speaker === "Alex"), JSON.stringify(h));
  });

  await t("who said: any speaker; multi-word topics need most words; nothing found says so plainly", () => {
    const h = S.search({ topic: "legal sign-off" }, { root });
    assert.strictEqual(h.length, 1); assert.strictEqual(h[0].speaker, "Alex");
    assert.strictEqual(S.search({ topic: "kubernetes" }, { root }).length, 0);
    assert.ok(/^Nothing in your meeting transcripts for on "kubernetes"|^Nothing in your meeting transcripts/.test(S.render([], { topic: "kubernetes" })));
  });

  await t("render shows the meeting, date, the line before for context, and the line itself", () => {
    const q = { speaker: "Alex", topic: "deck" };
    const r = S.render(S.search(q, { root, meName: "Alex" }), q);
    assert.ok(/2026-12-01 · Pricing review/.test(r) && /Dana Brooks: The pricing for the pilot/.test(r) && /▶ Alex: I'll update the deck/.test(r), r);
  });

  const app = path.join(__dirname, "../src/friday/appApi.js");
  if (fs.existsSync(app)) await t("app: the command bar answers 'what did Dana say about pricing?' from transcripts", async () => {
    const api = require(app).createAppApi({ cap: {}, emit: () => {}, listenImpl: { kind: "x", startContinuous() { return { stop() {}, done: new Promise(() => {}) }; } } });
    const out = await api.command("What did Dana say about pricing?");
    assert.ok(/2 things said — Dana on "pricing"/.test(out.lines[0].text), out.lines[0].text);
  });

  try { fs.rmSync(TMP, { recursive: true, force: true }); } catch {}
  console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
