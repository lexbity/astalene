---
name: videocrafter-dataviz
description: >
  Data-visualization motion graphics: animated charts, races, counters, maps. Uses the
  hyperframes block registry + correctness doctrine ported from data-animation-skills
  (MIT). Read with skills/core and skills/backends/hyperframes.
---

# videocrafter data-viz genre pack

## Blocks (registry, Apache-2.0)

`data-chart` (animated bar+line, staggered), `bar-chart-race`, `heatmap`, `mk-line-graph`,
`flowchart` / `flowchart-vertical`, `news-ticker`, `apple-money-count`, `mk-progress-stat`,
`ai-answer-rank`, maps: `world-map`, `us-map`, `us-map-hex`, `us-map-bubble`, `us-map-flow`.
Browse full docs locally: repo-review/hyperframes-main/docs/catalog/blocks/.
Install: `hyperframes add <block>`; restyle through the project's `:root` tokens — blocks
are source, never finished looks. Fonts: run `hyperframes-localize-fonts` after add.

## Correctness doctrine (from data-animation-skills, MIT — ported verbatim in spirit)

1. **Ease the value, not just the opacity.** Bars/races/lines interpolate the DATA between
   keyframes with an easing function — a bar that fades in at full length is lying.
2. **`font-variant-numeric: tabular-nums` on every changing digit.** Proportional digits
   jitter horizontally as numbers count — the #1 tell of amateur data-viz.
3. **Time budget per data event.** Each datum gets enough frames to be read: races ≥0.4s
   per rank change, counters ≥0.8s per magnitude step. Total ≤ board section duration.
4. **Exact-numbers output contract.** The final frame's numbers must equal the data —
   a wrong digit is not forgivable. After render, verify the last frame's values against
   the source (still + read, not memory).
5. **Deterministic data flow**: CSV/JSON → variables/composition props; never hand-type
   data into the composition. One template × N datasets = batch via `--props` (batch
   render only after the template passes a single-dataset probe).

## Pipeline fit

- Board: one section per chart beat (the budget validator already enforces reading time)
- Data: `data.csv`/`data.json` in the project; referenced via composition variables
- QC: standard master loop + the exact-numbers check above
- ComfyUI (optional): generated textures/backdrops behind charts — style continuity seed
  family; charts themselves are always vector/DOM (never AI-rendered text/numbers)

## No-go

No 3D pie charts. No rainbow categorical palettes (use the project accent + luminance
steps). No animation longer than the data story needs.
