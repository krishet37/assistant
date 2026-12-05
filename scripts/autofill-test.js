#!/usr/bin/env node
// Hermetic tests for universal autofill. Temp profile, injected perceive/act.
require("dotenv").config({ quiet: true });
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");

const TMP = path.join(os.tmpdir(), `friday-profile-${process.pid}.json`);
process.env.FRIDAY_PROFILE_FILE = TMP;
try { fs.unlinkSync(TMP); } catch {}

let pass = 0, fail = 0;
const t = async (name, fn) => { try { await fn(); pass++; console.log(`PASS  ${name}`); } catch (e) { fail++; console.log(`FAIL  ${name}\n      ${e.message}`); } };

const af = require("../src/desktop/autofill");

(async () => {
  await t("setProfile: saves contact details, REFUSES financial/credential keys", () => {
    const { profile, rejected } = af.setProfile({ name: "Ada Lovelace", email: "ada@x.com", phone: "555-0100", city: "London", password: "hunter2", cardNumber: "4111...", cvv: "123" });
    assert.ok(profile.email === "ada@x.com" && profile.city === "London");
    assert.ok(!("password" in profile) && !("cardNumber" in profile) && !("cvv" in profile));
    assert.ok(rejected.includes("password") && rejected.includes("cardNumber"));
  });

  await t("matchFields: maps labels to profile values", () => {
    const m = af.matchFields([{ name: "Email", type: "edit" }, { name: "Full name", type: "edit" }, { name: "City", type: "edit" }, { name: "Favourite colour", type: "edit" }]);
    const by = Object.fromEntries(m.map((x) => [x.key, x.value]));
    assert.ok(by.email === "ada@x.com" && by.name === "Ada Lovelace" && by.city === "London");
    assert.ok(!m.some((x) => /colour/i.test(x.field)), "unknown field left alone");
  });

  await t("matchFields: derives first/last from a full name", () => {
    const m = af.matchFields([{ name: "First name", type: "edit" }, { name: "Last name", type: "edit" }]);
    const by = Object.fromEntries(m.map((x) => [x.key, x.value]));
    assert.ok(by.firstName === "Ada" && by.lastName === "Lovelace");
  });

  await t("matchFields: NEVER maps a password/card field", () => {
    const m = af.matchFields([{ name: "Password", type: "edit" }, { name: "Card number", type: "edit" }, { name: "CVV", type: "edit" }]);
    assert.strictEqual(m.length, 0);
  });

  await t("fill: GATED — declined does not type anything", async () => {
    let typed = 0;
    const r = await af.fill("Form", [{ field: "Email", value: "ada@x.com" }], { approve: async () => false, act: async () => (typed++, { ok: true }) });
    assert.ok(r.declined && typed === 0);
  });

  await t("fill: on approval, types each field (never submits)", async () => {
    const acts = [];
    const r = await af.fill("Form", [{ field: "Email", value: "ada@x.com" }, { field: "City", value: "London" }], { approve: async () => true, act: async (a) => (acts.push(a), { ok: true }) });
    assert.ok(r.ok && r.filled === 2);
    assert.ok(acts.every((a) => a.verb === "setValue") && !acts.some((a) => /submit|click/i.test(a.verb)));
  });

  await t("autofill: perceive form -> match -> fill (gated)", async () => {
    const perceive = async () => ({ elements: [{ name: "Email", type: "edit" }, { name: "City", type: "edit" }, { name: "Sign up", type: "button" }] });
    const acts = [];
    const r = await af.autofill("Signup", { perceive, act: async (a) => (acts.push(a.name), { ok: true }), approve: async () => true });
    assert.ok(r.ok && r.matched.includes("Email") && acts.includes("Email") && !acts.includes("Sign up"));
  });

  await t("autofill: nothing matches -> clean note, no act", async () => {
    let acted = false;
    const r = await af.autofill("X", { perceive: async () => ({ elements: [{ name: "Favourite food", type: "edit" }] }), act: async () => (acted = true, {}), approve: async () => true });
    assert.ok(!r.ok && /no form fields matched/.test(r.note) && !acted);
  });

  try { fs.unlinkSync(TMP); } catch {}
  console.log(`\n${fail ? "" : "OK — "}${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
