#!/usr/bin/env node
// Hermetic tests for meeting live-assist. Injected lookup + scripted listen.
require("dotenv").config({ quiet: true });
const assert = require("assert");
let pass = 0, fail = 0;
const t = async (name, fn) => { try { await fn(); pass++; console.log(`PASS  ${name}`); } catch (e) { fail++; console.log(`FAIL  ${name}\n      ${e.message}`); } };

const la = require("../src/work/meetingLiveAssist");

(async () => {
  await t("extractTerms: finds names/orgs, skips sentence-start stopwords", () => {
    const terms = la.extractTerms("So we agreed Acme Corp will send Jordan the invoice on Friday.");
    assert.ok(terms.includes("Acme Corp") && terms.includes("Jordan"));
    assert.ok(!terms.includes("So") && !terms.includes("Friday"), "stopwords/day names excluded");
  });

  await t("assist: emits a cue only for terms with past context, dedups", async () => {
    const lookup = async (term) => (/acme/i.test(term) ? { results: [{ kind: "mail", title: "Re: Acme billing" }, { kind: "meeting", title: "Acme sync" }] } : { results: [] });
    const seen = new Set();
    const r1 = await la.assist("We need to update Acme and tell Jordan.", { lookup, seen });
    assert.ok(r1.cues.length === 1 && r1.cues[0].term === "Acme" && r1.cues[0].hits.length === 2);
    const r2 = await la.assist("Acme again, and also Acme.", { lookup, seen });
    assert.strictEqual(r2.cues.length, 0, "Acme already surfaced -> not repeated");
  });

  await t("assist: a throwing lookup doesn't break the cue pass", async () => {
    const r = await la.assist("Talk to Globex.", { lookup: async () => { throw new Error("index down"); } });
    assert.deepStrictEqual(r.cues, []);
  });

  await t("createLiveAssist: runs the mic loop, emits cues from lookups", async () => {
    const phrases = [{ ok: true, text: "Priya raised the Acme contract." }, { ok: true, text: "Nothing notable here." }, { ok: false }];
    let i = 0;
    const cues = [];
    const a = la.createLiveAssist({
      listen: async () => phrases[i++] || { ok: false },
      lookup: async (term) => (/acme|priya/i.test(term) ? { results: [{ kind: "meeting", title: "past " + term }] } : { results: [] }),
      onCue: (c) => cues.push(c.term),
    });
    const r = await a.run({ maxSeconds: 100 });
    assert.ok(cues.includes("Acme") && cues.includes("Priya") && r.cues.length >= 2);
  });

  await t("createLiveAssist: requires listen + lookup", () => {
    assert.throws(() => la.createLiveAssist({ listen: () => {} }));
  });

  console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
