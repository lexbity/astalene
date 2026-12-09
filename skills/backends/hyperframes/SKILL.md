---
name: videocrafter-hyperframes
description: >
  Backend pack for authoring and rendering videos with the hyperframes engine
  (blocks + GSAP compositions). Default backend of videocrafter. Read together with
  skills/core/SKILL.md (pipeline, gates, QC order are shared); this file owns the
  composition contract and backend-specific gotchas.
---

# videocrafter × hyperframes backend

Pinned: `hyperframes@0.10.25` (exact, devDependency) + `gsap@3.14.2` (vendored per project).
The render engine **injects its own runtime** — never reference `hyperframe.runtime.iife.js`
in a composition. Only gsap is vendored (`vendor/gsap.min.js`). Telemetry is disabled
(`hyperframes telemetry disable`) per local-first doctrine.

## Commands (via dispatcher — never call the CLI directly)

```bash
node bin/videocrafter.mjs lint projects/<slug>      # structural gate - MUST pass 0 errors before any render
node bin/videocrafter.mjs draft projects/<slug>     # lint + render -q draft + contact sheet
node bin/videocrafter.mjs master projects/<slug>    # GATE-3-guarded render -q looks + audio mux + probe + sheet
```
Human gate review: **play `out/draft.mp4` in any player** (mpv/VLC) — humans can watch
video; contact sheets are the agent's eyes. Studio was evaluated and dropped.
```

Direct CLI (only when the dispatcher lacks a flag): `hyperframes render -o out.mp4 -c <comp>
-q draft|looks|delivery --fps 30 --start S --end E --format mp4|mov|webm|gif|png-sequence
--workers N`. MOV = ProRes 4444 alpha. `--docker` for hermetic deterministic renders.

## Composition contract (0.10.25)

```html
<div id="main" data-composition-id="main" data-width="1920" data-height="1080"
     data-start="0" data-duration="16">
  <div class="scene clip" id="s1" data-start="0"    data-duration="3" data-track-index="0">…</div>
  <div class="scene clip" id="s2" data-start="3"    data-duration="3" data-track-index="0"
       style="visibility:hidden;">…</div>
</div>
<script> const tl = gsap.timeline({ paused: true });
  /* tweens: tl.from(el, {...}, at) entrances; tl.to mid-scene activity */
  window.__timelines = { main: tl }; </script>
```

- Scene windows **tile end-to-end** (no gaps); root `data-duration` = total.
- **The framework owns `.scene.clip` visibility** (0.10.25). Never tween/set `autoAlpha`,
  `visibility` or `display` on a scene container — lint fails it. (Older guides say
  otherwise; the pinned CLI wins. No HyperShader anchors → no manual toggles at all.)
- Style = CSS custom properties on `:root` (--bg/--ink/--accent/--font-display...);
  content inside `.scene-content`; decoratives (grain/glow) outside it.
- Determinism: no `Math.random`/`Date.now`/`performance.now`/`setInterval`/`rAF`/async
  timeline construction; seeded PRNG if randomness is needed; finite repeat counts.

## Workflow

1. `videocrafter new <slug>` (hyperframes is the default scaffold) — 2 scenes + vendored gsap
2. Author scene by scene: entrance tween offset 0.1-0.3s into the scene; **every scene
   keeps moving after its entrance** (counter, drift, bar-fill, glow pulse) — a static
   scene is a JPEG with a progress bar; vary eases (≥3 per scene); hard cuts are the
   default transition — shader transitions (2-3 max) only at hero/CTA moments
3. Reading-time budget: 1-3 words ≈ 2-3s, headline+sub ≈ 3-4s, paragraph ≈ 6-8s (then
   split); hard ceiling 5s/scene unless named reason; text ≥ 60px headlines / 20px body;
   `tabular-nums` on all numbers
4. `videocrafter lint` → **0 errors before any render** (warnings about sub-compositions
   are advisory; prefer `data-composition-src` per scene for larger films)
5. `videocrafter draft` → read the sheet → refine → repeat
6. GATE 2/3 (human): the human plays `out/draft.mp4` in any player (or reads the sheet),
   then approves in the ledger (`videocrafter gates approve board/look`)
7. `videocrafter master` (guarded by the look gate) → probe + sheet → fresh-critic pass

## Blocks (the building-blocks layer)

- Browse: `docs/catalog/blocks|components` in the hyperframes repo (local copy); install
  into a project with `hyperframes add <block>` (first use may hit the network for the
  registry; afterwards cached). Blocks are **source** — edit them freely.
- Variables: compositions may declare approved inputs
  (`data-composition-variables` JSON: string/color/media/choice + default). Human-approved
  values = what gates approve; store the values set in IR `variables`.
- Style ownership is OURS: brand tokens live in the project (brand.md + :root vars);
  blocks are restyled through them, never treated as finished looks.
- Fonts: blocks default to Google Fonts links — run `hyperframes-localize-fonts` (ships in
  the package) and vendor the files; local-first rule.

## Data-viz

Available: `data-chart`, `bar-chart-race`, `heatmap`, `mk-line-graph`, `flowchart(+-vertical)`,
`news-ticker`, `apple-money-count`, `mk-progress-stat`, `ai-answer-rank`, 6 map blocks.
Doctrine (from data-animation-skills, ported): **ease the value, not just the opacity**;
`tabular-nums` everywhere digits change; time-budget per data event; exact-numbers output
contract — a wrong digit is not forgivable. Data flows CSV/JSON → variables/tween targets.

## Gotchas ledger (earned on this machine)

1. Lint scans referenced local scripts: vendoring the runtime triggers false positives
   (it legitimately contains Math.random/rAF). Don't reference it; the engine injects it.
   Same for the shader-transitions bundle — but unlike the runtime, the engine does NOT
   inject it: without the in-page script, HyperShader.init never runs and anchor scenes
   (inline `opacity:0`) stay invisible for their whole window. Until a lint-safe local
   reference exists, **use hard cuts, not shader transitions** (which is the doctrine
   default anyway).
2. `tl.set`/`autoAlpha` on `.scene` elements fails lint in 0.10.25 — scene visibility is
   framework-owned via data-start/duration windows.
3. GSAP `from`/`fromTo` default `immediateRender: true` — the from-state paints at
   timeline start (empty highlight boxes, pre-hidden elements before their cue). Add
   `immediateRender: false` when the tween's from-state must not exist before its time.
4. When splitting text into per-char type-on spans, recurse INTO classed wrappers
   (`<span class="ok">HUMAN APPROVED</span>`): keeping the wrapper whole makes wrapped
   words jump the type-on queue. The `.cur` cursor span must stay whole.
5. `render -q draft` is the cheap loop; `-q looks` (CRF 16) is the master default;
   `-q delivery` when the brief demands it.
6. Renders land where `-o` says; the QC pass (probe: BT.709/faststart/duration; sheet)
   is backend-agnostic and still runs on every master.
7. `hyperframes render` defaults to 1920x1080@30 — pass `--fps` from the IR; resolution
   comes from the composition root's data-width/height.
8. Audio: compositions are silent unless they declare `<audio>` elements; videocrafter
   attaches `audio.wav` at the master mux pass with loudnorm to -14 LUFS (probe verifies).
9. Studio was evaluated and dropped (low value over playing the mp4 directly); the human
   gate surface is `out/draft.mp4` in any player. Keep the block registry, engine and lint.

## Attribution

Engine + registry: hyperframes by HeyGen (Apache-2.0), pinned 0.10.25. Composition
doctrine adapted from their agent guide (claude-design-hyperframes), corrected against
the 0.10.25 linter where they drift.
