# Accuracy eval

Turn "is Friday accurate?" into numbers, using **your own** meetings.

## Run it

```sh
node scripts/eval-extraction.js
```

It scores every `eval/cases/*.json` and prints precision / recall / F1 on the
action items, plus owner- and date-accuracy on the ones it matched, then an
overall line. A bundled `sample-mom.json` runs with **no model** (it's an
Action-Items table, read exactly), so you can see the format working today.

## Add your own meetings

Create one JSON per meeting in `eval/cases/` (anonymise names — this folder is
just for measuring, keep it out of anything shared):

```json
{
  "today": "2026-12-14",
  "transcript": "…paste the real transcript or MoM here…",
  "expected": [
    { "what": "send the revised pricing deck", "owner": "me", "due": "2026-12-20" },
    { "what": "book the venue", "owner": "Dana" }
  ]
}
```

- `expected` is **your** hand-written correct answer — the gold standard.
- `owner`: `"me"` for the user, else the person's name (first-name match counts).
- `due`: `YYYY-MM-DD`, or omit if the item had no date.
- Free-text transcripts (not a table) use whatever model `.env` configures;
  run with `qwen3:14b` vs `qwen3:8b` and compare the numbers.

## What to do with the numbers

- **Low recall** → Friday is missing items. Check the "missed:" lines.
- **Low precision** → Friday is inventing items ("hallucinated:" lines).
- **Low owner/date accuracy** → tune for how the team writes names/timelines.

Collect 10–15 real meetings here and you can tell, with a number, whether any
change (a bigger model, a prompt tweak) actually made extraction better.
