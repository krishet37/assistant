// PRIORITY — one ranked "do these first" list across all open follow-ups.
//
// Unlike the date-bucketed views, this produces a true ranking. Urgency is the
// dominant term (overdue > today > soon > later > undated/ongoing); within a
// tier the order is nudged by:
//   • direction      — you owe > needs-an-owner > chase (FYI items are excluded)
//   • who it's for    — items owed to a VIP float up      (profile.vips)
//   • which project   — a heavier project weight floats up (profile.projectWeights)
//   • age             — an item that has sat open longer drifts up slightly
//
// Pure and deterministic: callers pass items + config, or use list() which
// pulls open follow-ups from the ledger and config from profile.json.
//
//   profile.json (all optional):
//     { "vips": ["Priya Shah", "Boss"], "projectWeights": { "acme-program": 80 } }

const DAY = 86400000;
const localDate = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const toUTC = (iso) => Date.parse(String(iso).slice(0, 10) + "T00:00:00Z");
const daysBetween = (a, b) => Math.round((toUTC(b) - toUTC(a)) / DAY);

const norm = (s) => String(s || "").toLowerCase().trim();
const firstName = (s) => norm(s).split(/\s+/)[0] || "";
const isMeish = (s) => /^(me|myself|i)$/i.test(String(s || "").trim());
function samePerson(a, b) {
  if (!a || !b) return false;
  const na = norm(a), nb = norm(b);
  if (na === nb) return true;
  return !!firstName(a) && firstName(a) === firstName(b);
}

// Score one follow-up. Returns { score, bucket, factors:[{label,points}], why }.
function scoreItem(f, cfg = {}) {
  const today = cfg.today || localDate(cfg.now ? cfg.now() : new Date());
  const factors = [];

  // 1) urgency — the dominant term; tiers are spaced far apart so the nudges
  //    below reorder *within* a tier but never jump an item across one.
  const due = f.due ? String(f.due).slice(0, 10) : null;
  const end = f.dueEnd ? String(f.dueEnd).slice(0, 10) : due;
  let bucket;
  if (f.timelineKind === "ongoing") { bucket = "ongoing"; factors.push({ label: "ongoing", points: 100 }); }
  else if (!due) { bucket = "undated"; factors.push({ label: "no date", points: 100 }); }
  else if (end < today) { const late = Math.max(1, daysBetween(end, today)); bucket = "overdue"; factors.push({ label: `overdue ${late}d`, points: 2000 + Math.min(late, 60) }); }
  else if (due <= today) { bucket = "today"; factors.push({ label: "due today", points: 1500 }); }
  else { const days = daysBetween(today, due); if (days <= 7) { bucket = "soon"; factors.push({ label: days <= 1 ? "due tomorrow" : `due in ${days}d`, points: 1000 - days * 20 }); } else { bucket = "later"; factors.push({ label: `due ${due}`, points: 500 }); } }

  // 2) direction
  const dir = f.direction || "mine";
  if (dir === "mine") factors.push({ label: "you owe", points: 40 });
  else if (dir === "unassigned") factors.push({ label: "needs an owner", points: 30 });
  else if (dir === "theirs") factors.push({ label: `chase ${firstNameOr(f.who, "them")}`, points: 20 });

  // 3) who it's owed to — VIPs
  const parties = [f.who, f.owner, f.counterpart].filter((x) => x && !isMeish(x));
  const vip = (cfg.vips || []).find((v) => parties.some((p) => samePerson(p, v)));
  if (vip) factors.push({ label: `for ${vip}`, points: 60 });

  // 4) which project
  const pw = Number((cfg.projectWeights || {})[f.workspace]) || 0;
  if (pw) factors.push({ label: "priority project", points: pw });

  // 5) age — a gentle drift so stale items don't sit forever
  const age = Math.min(Math.max(0, Math.floor(f.daysOpen || 0)), 60);
  if (age) factors.push({ label: `${age}d open`, points: age });

  // 6) at risk — due soon but it has been sitting open for a while (not started)
  if ((bucket === "soon" || bucket === "today") && age >= 7) factors.push({ label: "at risk", points: 35 });
  // 7) blocking you — a late thing someone owes YOU is holding up your side
  if (dir === "theirs" && bucket === "overdue") factors.push({ label: "blocking you", points: 15 });

  const score = factors.reduce((a, x) => a + x.points, 0);
  const why = factors.slice().sort((a, b) => b.points - a.points).slice(0, 3).map((x) => x.label).join(" · ");
  return { score, bucket, factors, why };
}
const firstNameOr = (s, d) => { const f = firstName(s); return f ? f[0].toUpperCase() + f.slice(1) : d; };

// Rank a list of follow-ups. FYI ("others") and closed items are dropped.
// Each result gains `priority` (the score), `bucket`, `factors` and `why`.
function rank(items, cfg = {}) {
  const scored = (items || [])
    .filter((f) => f && (!f.status || f.status === "open") && (f.direction || "mine") !== "others")
    .map((f) => { const s = scoreItem(f, cfg); return { ...f, priority: s.score, bucket: s.bucket, factors: s.factors, why: s.why }; });
  return scored.sort((a, b) =>
    b.priority - a.priority ||
    String(a.due || "9999").localeCompare(String(b.due || "9999")) ||
    (b.daysOpen || 0) - (a.daysOpen || 0) ||
    String(a.id).localeCompare(String(b.id)));
}

function configFromProfile(now = () => new Date()) {
  let p = {};
  try { p = require("../friday/profile").load(); } catch {}
  return {
    today: localDate(now()),
    vips: Array.isArray(p.vips) ? p.vips : [],
    projectWeights: p.projectWeights && typeof p.projectWeights === "object" ? p.projectWeights : {},
  };
}

// Integration: the ranked list straight from the ledger + profile config.
function list({ workspace = null, limit = null, now = () => new Date() } = {}) {
  const records = require("./records");
  const items = records.listFollowUps({ status: "open", workspace, now });
  const ranked = rank(items, configFromProfile(now));
  return limit ? ranked.slice(0, limit) : ranked;
}

module.exports = { scoreItem, rank, list, configFromProfile };
