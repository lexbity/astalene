# fixture-critic (S4)

3-scene seek film (0–2 hook, 2–6 middle, 6–8 `hold: CTA end`), 160×90 @30 fps,
8 s. `board.json` names the final hold section (the frozen-run final-2 s exemption
reads it); `timeline.json` declares `review.boundaries: [2, 6]` for the matrix
±1-frame boundary check.

No binary masters are committed. `engine/test/critic.test.mjs` copies this fixture
into a temp dir and pipes deterministic raw RGB frames to ffmpeg for each variant:

| variant | injected defect | expected finding |
|---|---|---|
| `clean` | static gray hold 6–8 s (exempt) | zero errors; `frozen-run.value ≤ 1.0` |
| `frozen` | static middle 2–5 s (3 s) | `critic.frozen-run` with `run_s ≈ 3.0` |
| `pop` | one full-white frame at t=2 (scene 2's first frame) | `critic.pop` with `ratio > 6` |
| `black` | black frames at the 2 s boundary | `critic.boundary-black` |
| `loop-clean` / `loop-broken` | `window.LOOP = true` pages (playwright seam) | clean silent / `critic.seam` |

The evidence file `out/critic-evidence.<stage>.json` is a pure function of
`(master, board.json, index.html)`: no timestamps, atomic temp+rename.
