// Meeting promises kept by mail. A follow-up from a meeting ("Priya owes you the
// vendor contract") often gets done in Outlook ("Vendor contract — attached").
// This finds that evidence locally and SUGGESTS closing — it never closes by itself.
//   theirs: a mail FROM that person, after the item was made, on the same thing
//   mine:   a mail YOU sent TO that person, after the item was made, on the same thing
// Evidence = right person + after creation + topic words + a delivery cue
// ("attached", "please find", "here is", "PFA", "sharing", "done").

const STOP = new Set("that this with have will would could should about there their them they your yours what when where which while from into just also then than been were does done make made take give need want know think tell said like okay yeah sure send share sent shared please thanks thank regards hello dear team meeting follow following update".split(" "));
const stem = (w) => w.replace(/(ing|ed|es|e|s)$/u, "");
const keys = (t) => [...new Set((String(t || "").toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) || []).filter((w) => !STOP.has(w)).map(stem).filter((w) => w.length >= 3))];
const CUE = /\b(attached|attaching|attachment|please find|pfa|here is|here's|here are|sharing|shared|enclosed|sent you|sending|done|completed|uploaded|link below|as promised)\b/i;

function personMatches(name, { fromName = "", from = "", to = [] } = {}, dir) {
  const parts = String(name || "").toLowerCase().split(/\s+/).filter((p) => p.length >= 3);
  if (!parts.length || /^(speaker|caller)$/.test(parts[0])) return false;
  const people = dir === "out" ? to.map((r) => [r.name, r.email]) : [[fromName, from]];
  return people.some(([n, e]) => {
    const nl = String(n || "").toLowerCase(), local = String(e || "").toLowerCase().split("@")[0];
    return parts.some((p) => new RegExp(`\\b${p.replace(/[.*+?^${}()|[\]\\]/g, "")}\\b`).test(nl)) || local.split(/[._-]/).includes(parts[0]);
  });
}

// one follow-up → { person, dir } or null (who would send the evidence, which folder)
function who(f) {
  if (f.status !== "open") return null;
  if (f.direction === "theirs") return { person: f.owner && !/^me$/i.test(f.owner) ? f.owner : f.who, dir: "in" };
  if (f.direction === "mine") return { person: f.counterpart && !/^me$/i.test(f.counterpart) ? f.counterpart : f.who, dir: "out" };
  return null;
}

function match(followUps = [], cache = {}, { minScore = 2 } = {}) {
  const out = [];
  for (const f of followUps) {
    const w = who(f); if (!w || !w.person) continue;
    const k = keys(f.what); if (!k.length) continue;
    const box = w.dir === "in" ? cache.inbox || [] : cache.sent || [];
    const since = f.createdAt ? +new Date(f.createdAt) - 3600000 : 0;
    let best = null;
    for (const m of box) {
      if (since && +new Date(m.at) < since) continue;
      if (!personMatches(w.person, m, w.dir)) continue;
      const subj = keys(m.subject), body = keys(String(m.body || "").slice(0, 800));
      const inSubj = k.filter((x) => subj.some((s) => s === x || (x.length >= 5 && s.startsWith(x.slice(0, 5)))));
      const inBody = k.filter((x) => body.some((s) => s === x || (x.length >= 5 && s.startsWith(x.slice(0, 5)))));
      const cue = CUE.test(`${m.subject} ${String(m.body || "").slice(0, 400)}`);
      const score = inSubj.length * 2 + inBody.filter((x) => !inSubj.includes(x)).length + (cue ? 1 : 0);
      const enough = cue && (inSubj.length >= 1 || inBody.length >= Math.min(2, k.length));
      if (enough && score >= minScore && (!best || score > best.score)) best = { score, m, words: [...new Set([...inSubj, ...inBody])] };
    }
    if (best) out.push({
      followUpId: f.id, what: f.what, person: w.person, direction: f.direction, score: best.score,
      mail: { id: best.m.id, subject: best.m.subject, at: best.m.at, dir: w.dir },
      why: `${w.dir === "in" ? `${w.person} wrote` : `you wrote to ${w.person}`} "${best.m.subject}" on ${String(best.m.at || "").slice(0, 10)} (${best.words.slice(0, 3).join(", ")})`,
    });
  }
  return out.sort((a, b) => b.score - a.score);
}

function render(list) {
  if (!list.length) return "Nothing from your meetings looks done by mail yet.";
  return [`${list.length} follow-up${list.length === 1 ? "" : "s"} look${list.length === 1 ? "s" : ""} done by mail — close ${list.length === 1 ? "it" : "them"}?`, ...list.map((x) => `• ${x.what} — ${x.why}`)].join("\n");
}

module.exports = { match, render, keys, personMatches };
