// FEEDBACK EXPORT — turn a saved meeting plus its (user-corrected) follow-ups
// into an eval case, so his real corrections become the gold standard the
// accuracy harness (scripts/eval-extraction.js) measures against.

// record: { date, title, transcript }  followUps: the meeting's current items.
function toEvalCase(record = {}, followUps = []) {
  const expected = (followUps || [])
    .filter((f) => f.kind !== "notify" && f.status !== "deleted")
    .map((f) => {
      const o = { what: f.what, owner: f.direction === "mine" ? "me" : (f.owner || f.who || null) };
      if (f.due) o.due = String(f.due).slice(0, 10);
      return o;
    });
  return { today: record.date || null, title: record.title || null, transcript: record.transcript || "", expected };
}

module.exports = { toEvalCase };
