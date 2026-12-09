# Skill evals — the definition of done (lottie-main pattern, MIT lineage)

Every skill ships with an `EVALS.md` beside its SKILL.md. Without one, the skill is
**draft**, not **proven**. Evals answer two questions mechanically:

## 1. Routing evals (does the right skill load?)

3–6 trigger pairs: prompts that MUST route here, and near-miss prompts that must NOT
(the sibling skill that should win instead). Kept honest by negative examples.

```markdown
### routes here
- "make a 30s vertical reel from this mp4 with captions" → vertical
### routes elsewhere
- "cut this interview down to 60s" → filmcraft editing (Edit genre, not vertical layout)
```

## 2. Output rubric (is the work good?)

5–9 binary checks a fresh critic can apply to the ARTIFACT (sheet, IR, board) without
having seen the process. Mirrors the Gauntlet: builder ≠ judge.

```markdown
### rubric (vertical short)
- [ ] hook text inside top-35% safe zone
- [ ] no face cropped at any cut (check boundary stills)
- [ ] captions ≤17 cps, glyph-complete
- [ ] probe green (fps/duration/faststart/loudness)
- [ ] qc-motion: no unexplained LOW window
```

## Status rules

- `draft`: SKILL.md only. Loadable, but not trusted for production.
- `proven`: doctrine + one pilot film through the full gated loop + EVALS.md.
- Proven status is recorded in PROCESS.md. Genre packs currently: promo **proven**;
  dataviz, vertical, motion-graphics, animation-fundamentals, explainer, filmcraft-editing **draft**.

## Review cadence

A skill's EVALS.md runs on every pilot: the pilot's review literally checks the rubric
items. Rubric items that never fire get pruned; misses that escaped the rubric become new
items. Skills evolve like code — rubric is the test suite.
