---
name: astalene-core
description: >
  Doctrine for producing videos with the astalene harness: gated pre-production,
  deterministic seek(t) HTML authoring, the QA order (check → stills → sheet → draft →
  master → probe → sheet), audio floor, and filmcraft handoff. Load this before any
  video production task in this workspace; genre packs build on it.
---

# astalene core doctrine

## Backends (one IR, two engines + assembly)

`timeline.json` `backend` field routes everything; the QC layer (gates, probe, sheets) is
backend-agnostic:

| backend | authoring | structural gate | draft | master |
|---|---|---|---|---|
| `hyperframes` (default) | HTML+GSAP composition, blocks | `astalene lint` | draft (-q draft) | `-q looks` |
| `seek` | seek(t) page + motion-kit | `astalene check` (determinism prover) | jpeg, no blur | subframes 4 |
| `assembly` (Edit genre) | existing assets cut to scenes[] | concat gate (±1.5 frames) | concat crf23 | concat crf18 BT.709 |

Choose hyperframes for block-driven films; seek for procedural/code-drawn visuals
(generated on the spot from code); assembly for cutting existing assets. Multi-scene films
on any backend use `scenes[]`: per-scene intermediates → `assemble-plan` (boundaries +
review matrix) → local concat gate → filmcraft build → `render_preview` at every boundary
±1 frame (filmcraft is the multi-asset preview surface). Details:
`skills/backends/hyperframes/SKILL.md`, PROCESS.md. The seek page contract below applies
to the seek backend only. Local generation (ComfyUI) is a gated production stage —
`skills/backends/comfyui`.

## The pipeline (never reorder it)

```
brief → concept → GATE 1 → board → GATE 2 → 3.5 compile (mechanical) → author scenes → look stills → GATE 3 → produce → deliver

Stage 3.5: after the board gate, `astalene compile <project-dir>` mechanically
creates `scenes/<id>/` scaffolds, `sections-manifest.json` and the IR `scenes[]`
merge (id/page/duration/reason/transition). It does NOT author composition code —
that is agent work governed by the frozen `skills/core/SCENE-CONTRACT.md`.
Recompile is idempotent and merge-by-id (never clobbers a scene page without
`--force`); `astalene compile <dir> --verify` checks for drift, `--dry-run`
prints the planned tree and IR diff without writing.
```

Pre-production is **human-gated**. Agents draft; humans approve. Enforced by an
append-only event ledger (`gates.log.jsonl` — nothing is ever overwritten; the
reject/revision trail IS the authorship record):

```bash
node engine/gates.mjs <project-dir> status            # derived state + provenance
node engine/gates.mjs <project-dir> request <stage>   # agent: build review packet + stage it
node engine/gates.mjs <project-dir> approve <stage> --packet <name> --note "..."
      # THE human act, run in the HUMAN'S terminal (tty -> checklist + confirm prompt).
      # You (the agent) may only attest: --attest "what the human said" - recorded
      # second-hand (origin: agent-attested) and visible in status. Non-interactive
      # approve without --attest is refused. concept also requires --pick <slug>.
node engine/gates.mjs <project-dir> require <stage>   # guards a downstream stage
node engine/gates.mjs <project-dir> reject <stage> --note "why"   # feedback drives the revision
```

- `request` prints a **checklist** (derived findings + doctrine prompts) relayed to the
  human, and builds a **packet** (`packets/<stage>-NNN/`: sheet, diff vs the previous
  review, "what changed"). Approve pins the packet; tampering with staged artifacts or
  the packet refuses approval.
- `require` walks the **whole upstream chain** and re-verifies every **pin**: look binds
  draft + composition + board.json (composition drift re-gates); board re-checks
  board.json ≡ board.xlsx; concept requires the structured pick.
- Never run production past a missing gate. Presenting options with rendered stills
  beats prose — humans approve what they can see. Board changes re-run
  `astalene board` and **re-gate** (board pins cover xlsx AND the generated json).
- If a brief lacks constraints because the human doesn't know the options, present
  the design surface before drafting concepts (`docs/CRAFT.md`: genres, backends,
  looks, audio, captions, delivery) and decode jargon via `docs/GLOSSARY.md`.
  Teach by presenting options — never judge taste.
- Legacy v1 projects (gates[] in timeline.json): `astalene gates <dir> migrate`.

## Project layout (every project, always)

```
projects/<slug>/
├── plan/             pre-production (authored): brief.md, concepts.md, board.xlsx
│   │                 (THE human planning sheet - edit THIS), style/ (brand + motion),
│   │                 packets/ (gate review bundles)
│   └── json/         GENERATED: board.json, timeline.json (the IR),
│                     gates.log.jsonl (the approval ledger), cues.json,
│                     sections-manifest.json - never hand-edit these
├── assets/           Loop-1 media: footage/ (A/B-roll), gen/ (ComfyUI, ledgered),
│                     music/ (scores + stems), sfx/
├── scenes/           authored footage: index.html + audio.wav (global page and
│                     soundtrack) + <id>/ folders - ONE per section, agent-authored
│                     under SCENE-CONTRACT.md, each carrying its page, vendor/,
│                     the scene's own audio/sfx/media and its render.mp4
├── bin/              machine folder - drafts, sheets, stills, net records, caches
│                     (safe to delete; regenerated)
└── finish/           DELIVERABLES: video.mp4 (v1/v2 marks rename it), the filmcraft
                      project, captions, json/ (assembly plan + report)
```

**The human never plans in JSON.** The board is a spreadsheet: sheet "board", columns
`id, in, out, text, intent` (+ optional `cut, motion, refs, vo`), optional "notes"/"audio"
sheets. After editing: `astalene board <project-dir>` — the import validates doctrine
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
node engine/seek-render.mjs <page> bin/draft.mp4 --fast       # 3. draft (jpeg, no blur)
node engine/contact-sheet.mjs bin/draft.mp4 --frames 12       # 4. motion pass review
#   fix. then the master:
node engine/seek-render.mjs <page> finish/video.mp4 --subframes 4 --audio scenes/audio.wav
node engine/probe.mjs finish/video.mp4 --expect width:W,height:H,fps:F,dur:D,audio:yes,lufs:-14,faststart:yes
node engine/contact-sheet.mjs finish/video.mp4 --frames 12    # 6. final visual confirmation
```

Rules: **never ship an un-probed render; never review motion before the stills are right**.
You cannot watch video - the sheet IS your eyes. Read it before every claim of "done".
Final review (v5): the machine instruments speak first (probe floors, qc-motion
windows, review-video sync/cuts, cues verify) and their findings ride the packet as
checklist items — then the HUMAN plays the master and judges. There is no agent
judge: a critic sketched by the same author as the work judges inside its own
framing (removed in v5 after the meet-astalene pilot confirmed the sycophancy
risk). Your eyes are the gate.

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
   guard), and the file must carry the `@astalene-allow-wallclock` marker or `check.mjs` fails it.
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

- `--style`: pad (soft, demo-friendly), pulse (driving), ambient (no drums), piano (classic solo
  piano; final bar resolves to the tonic; `--accents "t,t"` lands block chords for gate stamps).
- Masters: `engine/mix-audio.py` **two-pass loudnorm** (measure → linear apply, verified
  ±1 LU) — the master path runs it automatically; drafts may use the single-pass mux.
- Master target is **-14 LUFS / TP -1.5 / LRA 11** (probe verifies).
- SFX at measured onsets, not guesses (beat grid: beats = `t * bpm / 60`).
- VO (later phase): record real narration (no TTS in-process); word timings via
  `engine/transcribe.py` or filmcraft `sequence.transcribe` feed `M.track` cues so text lands on words.

## filmcraft handoff (delivery path b)

1. `timeline.json` outputs include `{"kind":"filmcraft","path":"finish/<slug>.fcproj"}`
2. `astalene assemble <dir> plan` → `finish/json/assemble-plan.json` (v3; the agent executes its steps, `assemble <dir> check` verifies report ⊨ plan)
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
