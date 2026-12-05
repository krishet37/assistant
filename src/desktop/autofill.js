// Universal form autofill — fill ANY form (web or desktop) from a saved personal
// profile. screenCopilot detects a form; this fills it: it perceives the fields
// (UIA), matches each to a profile value by its label, and types them in — GATED
// (entering personal data needs approval) and it NEVER submits. The profile holds
// only ordinary contact details; financial/credential fields are refused outright
// (those stay a human action). Store path + perceive/act are injected -> testable.

const fs = require("fs");
const path = require("path");

function profileFile() {
  return process.env.FRIDAY_PROFILE_FILE || path.join(process.cwd(), "data", "friday", "profile.json");
}

// Fields we refuse to ever store or fill — these stay the user's to enter.
const FORBIDDEN = /\b(password|passwd|pwd|card|cardnumber|cvv|cvc|ssn|sin|pin|routing|iban|account ?number|secret|token|otp)\b/i;

function getProfile() {
  try { return JSON.parse(fs.readFileSync(profileFile(), "utf8")); } catch { return {}; }
}

function setProfile(patch = {}) {
  const next = { ...getProfile() };
  const rejected = [];
  for (const [k, v] of Object.entries(patch)) {
    if (FORBIDDEN.test(k)) { rejected.push(k); continue; }
    next[k] = v;
  }
  fs.mkdirSync(path.dirname(profileFile()), { recursive: true });
  fs.writeFileSync(profileFile(), JSON.stringify(next, null, 2));
  return { profile: next, rejected };
}

// Field-label → profile-key rules (first match wins).
const RULES = [
  { re: /\b(e-?mail)\b/i, key: "email" },
  { re: /\b(first ?name|given ?name)\b/i, key: "firstName" },
  { re: /\b(last ?name|surname|family ?name)\b/i, key: "lastName" },
  { re: /(full ?name|^\s*name\s*$|your name)/i, key: "name" },
  { re: /\b(phone|mobile|tel\b|telephone)\b/i, key: "phone" },
  { re: /\b(address|street|addr)\b/i, key: "address" },
  { re: /\b(city|town)\b/i, key: "city" },
  { re: /\b(state|province|region)\b/i, key: "state" },
  { re: /\b(zip|postal|postcode|pin ?code)\b/i, key: "zip" },
  { re: /\b(country)\b/i, key: "country" },
  { re: /\b(company|organi[sz]ation|employer)\b/i, key: "company" },
  { re: /\b(website|url|web ?site)\b/i, key: "website" },
];

// matchFields(fields, profile) -> [{ field, key, value, type }] — only fields we
// can confidently fill from the profile. Never touches a FORBIDDEN field.
function matchFields(fields, profile = getProfile()) {
  const out = [];
  for (const f of fields || []) {
    const nm = String(f.name || f.label || "").trim();
    if (!nm || FORBIDDEN.test(nm)) continue;
    let key = null;
    for (const r of RULES) if (r.re.test(nm)) { key = r.key; break; }
    if (!key) continue;
    let val = profile[key];
    if (key === "name" && val == null && (profile.firstName || profile.lastName)) val = [profile.firstName, profile.lastName].filter(Boolean).join(" ");
    if ((key === "firstName" || key === "lastName") && val == null && profile.name) {
      const parts = String(profile.name).split(/\s+/);
      val = key === "firstName" ? parts[0] : parts.slice(1).join(" ");
    }
    if (val == null || val === "") continue;
    out.push({ field: nm, key, value: String(val), type: f.type });
  }
  return out;
}

// Fill a matched mapping into the window — one approval for the batch, never
// submits. `act` is injected (defaults to uia.act).
async function fill(window, mapping, { act, approve = async () => false } = {}) {
  if (!mapping || !mapping.length) return { ok: false, note: "nothing to fill" };
  const gate = require("../safety/gateLog").loggedGate("autofill", approve);
  if (!(await gate({ action: `autofill ${mapping.length} field(s)`, window, fields: mapping.map((m) => m.field) }))) {
    return { ok: false, declined: true, note: "autofill wasn't approved" };
  }
  const doAct = act || ((a) => require("./uia").act(a));
  const done = [];
  for (const m of mapping) {
    let r;
    try { r = await doAct({ window, verb: "setValue", name: m.field, type: m.type, value: m.value }); }
    catch (e) { r = { ok: false, error: e.message }; }
    done.push({ field: m.field, ok: !!(r && r.ok), error: r && r.error });
  }
  return { ok: done.every((d) => d.ok), filled: done.filter((d) => d.ok).length, steps: done };
}

// autofill(window, deps) -> perceive the form, match to the profile, fill (gated).
async function autofill(window, { perceive, act, approve, profile = getProfile() } = {}) {
  const p = await (perceive || ((o) => require("./uia").perceive(o)))({ window });
  if (p && p.error) return { ok: false, error: p.error };
  const fields = (p.elements || []).filter((e) => /edit|text|combo/i.test(e.type || ""));
  const mapping = matchFields(fields, profile);
  if (!mapping.length) return { ok: false, note: "no form fields matched your saved profile" };
  const r = await fill(window, mapping, { act, approve });
  return { ...r, matched: mapping.map((m) => m.field) };
}

module.exports = { getProfile, setProfile, matchFields, fill, autofill, profileFile, FORBIDDEN, RULES };
