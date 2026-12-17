// After a meeting: one short recap PER PERSON, built from the ledger without a
// model — what they owe you, what you owe them, with dates — ready to save as an
// Outlook draft (never sent; saving a draft asks you first).
//   byPerson(followUps)                 → Map name → { theyOwe, iOwe, involves }
//   drafts(followUps, { meName, title, date, lookup }) → [{ name, to, subject, body, blocked? }]
// Unnamed voices ("Speaker B") get no mail: they're listed so you can name them.
// Works with both ledger shapes (counterpart/owner or who/for/owner).

const UNNAMED = /^(speaker|caller)\s+[a-z]{1,2}$/i;
const isMeWord = (x) => /^(me|i|myself)$/i.test(String(x || "").trim());
const split = (x) => (x ? String(x).split(/\s*(?:&|,| and )\s*/).map((s) => s.trim()).filter(Boolean) : []);

// one follow-up → { owners: [...], owedTo: name|"me"|null }
function sides(f) {
  const d = f.direction || "unassigned";
  if (d === "mine") return { owners: ["me"], owedTo: f.counterpart && !isMeWord(f.counterpart) ? f.counterpart : f.who || null };
  if (d === "theirs") return { owners: split(f.owner || f.who).filter((x) => !isMeWord(x)), owedTo: "me" };
  if (d === "others") return { owners: split(f.owner || f.who), owedTo: f.counterpart || f.for || null };
  return { owners: [], owedTo: f.counterpart || f.who || null };
}

function byPerson(followUps = []) {
  const map = new Map();
  const get = (n) => { const k = String(n).trim(); if (!map.has(k)) map.set(k, { name: k, theyOwe: [], iOwe: [], involves: [] }); return map.get(k); };
  for (const f of followUps) {
    if (f.status === "deleted") continue;
    const { owners, owedTo } = sides(f);
    if (owners.includes("me") && owedTo && !isMeWord(owedTo)) get(owedTo).iOwe.push(f);
    else if (owedTo === "me") for (const o of owners) get(o).theyOwe.push(f);
    else { for (const o of owners) get(o).involves.push(f); if (owedTo) get(owedTo).involves.push(f); }
  }
  return map;
}

const fmtDue = (f) => (f.due ? ` — by ${new Date(String(f.due).slice(0, 10) + "T12:00:00").toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" })}` : "");
const line = (f) => `• ${f.what}${fmtDue(f)}${f.status === "done" ? " (done)" : ""}`;

function drafts(followUps = [], { meName = "Me", title = "our meeting", date = "", lookup = () => null } = {}) {
  const out = [];
  for (const p of byPerson(followUps).values()) {
    if (!p.theyOwe.length && !p.iOwe.length && !p.involves.length) continue;
    const firstName = p.name.split(/\s+/)[0];
    if (UNNAMED.test(p.name)) { out.push({ name: p.name, blocked: `who is ${p.name}? Name them first ("${p.name} is <name>")` }); continue; }
    const to = lookup(p.name) || null;
    const body = [`Hi ${firstName},`, "", `Thanks for ${title ? `"${title}"` : "the meeting"}${date ? ` (${date})` : ""}. Quick recap of what we agreed:`, ""];
    if (p.theyOwe.length) body.push("From you:", ...p.theyOwe.map(line), "");
    if (p.iOwe.length) body.push("From me:", ...p.iOwe.map(line), "");
    if (p.involves.length) body.push("Also involving you:", ...p.involves.map((f) => { const s = sides(f); return `• ${s.owners.join(" & ") || "someone"}${s.owedTo ? ` → ${s.owedTo}` : ""}: ${f.what}${fmtDue(f)}`; }), "");
    body.push("Let me know if I've missed or misread anything.", "", meName.split(/\s+/)[0] || "");
    out.push({ name: p.name, to, subject: `${title || "Meeting"} — what we agreed`, body: body.join("\n"), ...(to ? {} : { missingAddress: true }) });
  }
  return out.sort((a, b) => (a.blocked ? 1 : 0) - (b.blocked ? 1 : 0) || a.name.localeCompare(b.name));
}

module.exports = { sides, byPerson, drafts };
