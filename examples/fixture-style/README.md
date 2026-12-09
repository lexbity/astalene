# fixture-style (S7)

Minimal project with **one seeded instance of every house rule** in §8.6 (plus
`style.weight-contrast` from the S7 "How"), and a clean counterpart page in
`scenes/clean/index.html`. Tests copy this fixture to a temp dir, then mute one
violation at a time to prove each code is falsifiable in both directions.

Seeded violations (file → rule):

| File | Seeded | Code (severity) |
|---|---|---|
| `style/brand.json` | `ASK ME` in `palette.bg.usage` + three `voice` adjectives | `style.ask-me-open` (error) |
| `style/MOTION.json` | `tone_overrides.bogus_key` | `style.tone-unknown-key` (error) |
| `style/brand.json` | `display_weight 400` / `data_weight 700` (span 300) | `style.weight-contrast` (warn) |
| `index.html` | `tl.from(... ease:'none')` entrance | `style.enter-linear` (error) |
| `index.html` | `#ghost { display:none }` + `M.apply('#ghost', v)` | `style.display-none-vis` (error) |
| `index.html` | `power2.out`, `back.out(2)`, `expo.out` (3 families, 2 declared) | `style.easing-families` (warn) |
| `index.html` | `tl.to('#card', { left: ... })` in a page with `<h1>` | `style.left-top-text` (warn) |
| `index.html` | `Inter`, `background:#000`, cyan-on-dark `#35c9d8` + `--bg` | `style.banned-default` (warn ×3) |
| `board.xlsx`/`board.json` | 7 s section without `hold` intent | `style.hold-budget` (info, re-emitted from `board-import --check`) |

`scenes/clean/index.html` uses only declared easing families, transforms only and
no banned tokens — it must produce no findings. `style lint --json` also reports
the tone cell, effective values, scanned files and applied waivers.
