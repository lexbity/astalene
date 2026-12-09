---
name: videocraft-core
description: >
  Doctrine for producing videos with the videocraft harness: gated pre-production,
  deterministic seek(t) HTML authoring, the QA order (check → stills → sheet → draft →
  master → probe → sheet), audio floor, and filmcraft handoff. Load this before any
  video production task in this workspace; genre packs build on it.
---

# videocraft core doctrine

## Backends (one IR, two engines)

`timeline.json` `backend` field routes everything; the QC layer (gates, probe, sheets) is
backend-agnostic:

| backend | authoring | structural gate | draft | master |
|---|---|---|---|---|
| `hyperframes` (default) | HTML + GSAP composition, registry blocks | `videocraft lint` | `videocraft draft` (-q draft) | `videocraft master` (-q looks) |
| `seek` | seek(t) page + motion-kit | `videocraft check` (determinism prover) | `videocraft draft` (jpeg, no blur) | `videocraft master` (subframes 4) |

Choose hyperframes for block-driven films (titles, captions, charts, maps); choose seek
for procedural/code-drawn visuals (painterly, particles, math-driven) — anything generated
on the spot from code. Details: `skills/backends/hyperframes/SKILL.md`. The seek page
contract below applies to the seek backend only.

## The pipeline (never reorder it)

```
brief → concept → GATE 1 → board → GATE 2 → look stills → GATE 3 → produce → deliver
```

Pre-production is **human-gated**. Agents draft; humans approve. Enforced by:

```bash
node engine/gates.mjs <project-dir> status            # where are we
node engine/gates.mjs <project-dir> require <stage>   # guards a downstream stage
node engine/gates.mjs <project-dir> approve <stage> "note"   # ONLY after the human says yes
```

`require` also fails if the artifact changed after approval (hash mismatch). Never run
production past a missing gate. Presenting options with rendered stills beats prose —
humans approve what they can see. Board changes re-run `videocraft board` and **re-gate**
(the import updates board.json; the board gate hash covers board.xlsx).

## Project layout (every project, always)

```
projects/<slug>/
├── brief.md          stage 0-1: goal, audience, CTA, constraints, references
├── concepts.md       stage 2: 2-3 concepts, one paragraph of mechanism each
├── board.xlsx        stage 3: THE human planning sheet (Excel/LibreOffice) - edit THIS
├── board.json        GENERATED from board.xlsx (`videocraft board`) - never hand-edit
├── timeline.json     the IR (schemas/timeline.schema.json) - gates live here
├── index.html        the composition (hyperframes or seek page) - the render source of truth
├── audio.wav         final mix (synth-music.py + TTS/VO as needed)
├── stills/           review stills + sheet.jpg
└── out/              renders (draft + master), filmcraft project on delivery
```

**The human never plans in JSON.** The board is a spreadsheet: sheet "board", columns
`id, in, out, text, intent` (+ optional `cut, motion, refs, vo`), optional "notes"/"audio"
sheets. After editing: `videocraft board <project-dir>` — the import validates doctrine
(overlaps = error; gaps, reading-time budgets, the 5s ceiling = warnings) and regenerates
board.json. If board.json is hand-edited it will be overwritten on the next import.

## The page contract

```html
<script src="motion-kit.js"></script>
<div id="stage">…</div>
<script>
'use strict';
window.seek = t => { /* pure function of t */ };
window.DURATION = 16; window.FPS = 30;
document.fonts.ready.then(() => { window.seek(0); window.READY = true; });
window.seek(0);
</script>
```

- A frame depends on **t only**. No `Math.random`, `Date`, `performance.now` in seek paths.
  Variation comes from seeds you control (e.g. `M.track` keys, hash of shot index).
- `window.seek(t)` must land exactly at t from ANY previous t — no state that survives a seek.
- Element visibility is owned by `M.vis` + `M.apply` — animate opacity/scale/filter through them.
- `#stage` is the output rect; the harness reads `offsetWidth/Height`.
- Easing: use motion-kit springs (`M.MORPH FAST SLOW SOFT CAM SNAP`), `M.track`, `M.stagger`.
  Bouncy/elastic by default is banned taste — spring presets are tuned; deviate with reason.

## QA order (the loop, every iteration)

```bash
node engine/check.mjs <page>                     # 1. determinism + purity gate
node engine/stills.mjs <page> stills t1 t2 t3    # 2. look at KEY FRAMES first - cheapest fix cycle
node engine/contact-sheet.mjs stills stills/sheet.jpg
#   read the sheet. fix. repeat until the look is right. THEN:
node engine/seek-render.mjs <page> out/draft.mp4 --fast      # 3. draft (jpeg, no blur)
node engine/contact-sheet.mjs out/draft.mp4 --frames 12      # 4. motion pass review
#   fix. then the master:
node engine/seek-render.mjs <page> out/video.mp4 --subframes 4 --audio audio.wav
node engine/probe.mjs out/video.mp4 --expect width:W,height:H,fps:F,dur:D,audio:yes,lufs:-14,faststart:yes
node engine/contact-sheet.mjs out/video.mp4 --frames 12      # 6. final visual confirmation
```

Rules: **never ship an un-probed render; never review motion before the stills are right**.
You cannot watch video - the sheet IS your eyes. Read it before every claim of "done".
Fresh-critic pass: after you think it's done, generate a sheet and critique it as if
someone else made it (list 3 concrete problems; fix them; only then deliver).

## Gotchas ledger (earned, keep growing)

1. `M.apply` sets `display:none` when opacity < 0.002 and restores with `style.display=''`.
   A stylesheet `display:none` therefore **cannot** be overridden - never put it in CSS for
   a vis-managed element (the element is hidden at t=0 anyway).
2. State across seeks = order-dependence. Symptom: `check.mjs` FAIL "changes with render
   order". Usual causes: cached canvas not cleared, a global mutated in seek, `will-change`
   + compositor caching, animation libraries with internal timers (don't use them; drive
   everything from `M.track`).
3. Fonts: load every face before READY (`document.fonts.load` for declared families). A face
   loaded lazily renders that frame in a fallback font - and the sheet will show it.
4. `performance.now` is allowed ONLY in preview loops (`location.search.includes('render')`
   guard), and the file must carry the `@vc-allow-wallclock` marker or `check.mjs` fails it.
5. Motion blur costs K× captures. Draft with `--fast`; master with `--subframes 4`. Don't
   judge blur quality on a draft.
6. JPEG drafts are untagged color - never master from JPEG; PNG capture feeds the BT.709 chain.
7. Sub-pixel text jitter: animate transforms only (`translate/scale`), never `left/top` per
   frame for text; use `tabular-nums` for counters.
8. The harness is single-arg `evaluate`: pass `{a, b}` objects into page callbacks.

## Audio floor (local only)

```bash
python3 engine/synth-music.py --out audio.wav --bpm 96 --bars 8 --key Am --style pulse --sfx "1.2:pop"
```

- `--style`: pad (soft, demo-friendly), pulse (driving), ambient (no drums).
- Mux via seek-render `--audio` (single-pass loudnorm) for drafts; the master target is
  **-14 LUFS / TP -1.5 / LRA 11** (verified by `probe.mjs`).
- SFX at measured onsets, not guesses (beat grid: beats = `t * bpm / 60`).
- VO/TTS (later phase): word timings feed `M.track` cues so text lands on words.

## filmcraft handoff (delivery path b)

1. `timeline.json` outputs include `{"kind":"filmcraft","path":"out/<slug>.fcproj"}`
2. `node engine/assemble-plan.mjs <project-dir>` → `assemble-plan.json`
3. Execute the plan over the filmcraft MCP tools, in seq order:
   `media_import` → `file.newSequence` (fromItems, sampleRate 48000) →
   `captions.import` → `file.saveAs` → `sequence_inspect` (verify) →
   `render_preview` at 25/50/75% (verify frames)
4. Verified capabilities (see probes/filmcraft/NOTES.md): word-timing transcripts
   (`transcript.set`), transitions (`sequence.applyVideoTransition`), interchange export
   (EDL/OTIO/FCPXML/AAF), LUFS-targeted media export with caption burn-in.

## Cost discipline

- Stills before renders. Drafts before masters. `--range` to iterate one section.
- A 16s 1080p master with blur ≈ 2 min local wall time; a still sheet ≈ 3 s. Iterate cheap.
- Cloud: none in the runtime pipeline. If a template/reference is missing, say so and
  fetch code references only as a development aid - never call generation APIs from the pipeline.
