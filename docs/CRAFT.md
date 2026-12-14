# the design surface — what astalene can make, and how to choose

**Audience:** someone who knows they want a video but not yet what the options are.
**Purpose:** the whole option space in one file — genres, engines, looks, blocks, audio, captions, delivery — with when-to-choose guidance.
**Prerequisites:** none. This file surveys; the skills decide. Jargon decodes in [GLOSSARY.md](GLOSSARY.md).

## How to choose

You do not need to know any of this to start: write the brief (goal, audience, call to action) and the agent presents the relevant slice of this surface at the concept stage — with rendered stills, because seeing an option beats reading about it ([PROCESS.md](../PROCESS.md)). This file exists so the options are also *findable*: what a film here can be, and what each choice costs.

## Genre packs (skills/create/)

A genre pack is craft doctrine plus a rubric that fires into gate packets. Status: `proven` has shipped a pilot through the full gated loop; `draft` is doctrine awaiting a pilot.

| Pack | Status | What it makes | Choose when |
|---|---|---|---|
| `motion-graphics` | **proven** (pilot 2026-12-08) | brand-driven promo/motion films from blocks and motion grammar | you have a brand and a message; the default promo path |
| `animation-fundamentals` | draft | animation craft: twelve principles as engineering rules, easing vocabulary, shot composition | the film lives on drawn/moved shapes, not footage |
| `attention-pacing` | draft | rhythm planning at the board: ASL bands, change cadence, platform economics | the film must hold attention (everything) |
| `captions` | draft | caption craft: reading speed, timing floors, burn vs sidecar, SDH | the film will play with sound off, or needs accessibility |
| `color-grading` | draft | grade-as-emphasis, correct→match→look, look-library adoption | the look must carry mood or match footage |
| `sound-design` | draft | SFX/ambience passes: physicality→sound, semiotics, designed silence | the film needs a sound layer beyond music |
| `music-direction` | draft | mood→music parameters, cue sheets, scoring decisions (+ a theory reference library) | the film has music (with audio: any film) |
| `filmcraft-editing` | draft | editorial selection: shot sequences, match cuts, keep/cut judgment | the film is cut from footage in filmcraft |
| `dataviz` | draft | honest data animation: block starter set, encoding rules | the film shows numbers |
| `explainer` | draft | narrated explainers: recorded VO → word timings → cues | a voice explains something (recorded real speech) |
| `vertical` | draft | 9:16 shorts: safe zones, face-safe framing, platform patterns | the film is for feeds |

Statuses live in each pack's `STATUS.json`; `EVALS.md` rubrics ride gate packets as checklist items.

## Backends (the engines)

One IR (`timeline.json`), three swappable engines; gates and QC are backend-agnostic.

| Backend | Authors by | Structural gate | Choose when |
|---|---|---|---|
| `hyperframes` (default) | HTML+GSAP composition from a 210+ block registry | `astalene lint` | brand films, explainers, dataviz — block-driven work |
| `seek` | a deterministic `seek(t)` page drawn from code | `astalene check` (determinism prover) | procedural/code-drawn visuals generated on the spot |
| `assembly` | cutting existing assets to the board | concat gate (±1.5 frames) | the material exists; the work is editing |

Multi-scene films on any backend assemble per-scene renders in filmcraft (the NLE preview and finishing surface). Backend details: `skills/backends/*`.

## Look & brand

- **Brand library** — palette, type pair, voice, banned visuals as reusable `brand.json`; `astalene brand list|init`, `astalene style adopt`. The style linter (`astalene style lint`) flags drift from the adopted brand and blocks unfinished intakes (`ASK ME` values are errors until filled).
- **Tone cells** — five named motion personalities (`playful`, `premium`, `corporate`, `energetic`, `custom`) parameterizing base timing, easing family, stagger, overshoot, damping. Chosen in `style/MOTION.json`.
- **Look library** — deterministic `.cube` color looks with genre-tuned intensity (`astalene look list|build|adopt --intensity 0..1`); the look gate reviews pixels, skin tones protected.
- **House rules** — the statically checkable anti-slop table (`config/house-rules.json`): entrances ease out, ≤2 easing families, no pure black/white, type weights ≥500 apart. Waivers are named and reasoned, never silent. Taste itself is never linted.

## Blocks (assets/blocks/)

The registry holds 210+ hyperframes blocks; the curated starter set spans titles/openers, captions/kinetic type, beat-synced transitions, data charts (bar races, maps, counters), and UI/product staging (browser mockups, device showcases). Catalog: [`assets/blocks/STARTER.md`](../assets/blocks/STARTER.md). Blocks localize fonts and restyle via project tokens.

## Motion grammar

Entrances, holds, exits — a named mechanism catalog ("pick, don't improvise"): rise+fade, blur-in, clip-reveal, scale-settle springs; Ken Burns drift, breathing floats; hard cuts as the default transition. Vocabulary and rules: `skills/create/motion-graphics`; the underlying physics (springs, anticipation, follow-through): `skills/create/animation-fundamentals`; decoding: [GLOSSARY.md](GLOSSARY.md#motion--animation).

## Audio

- **Music, synthesized locally** — `engine/synth-music.py`: deterministic scores in `pad` (soft), `pulse` (driving), `ambient` (no drums), `piano` styles, keyed and tempo'd from the board (`--bpm`, `--key`, SFX at onsets).
- **Music, directed** — `skills/create/music-direction` turns board mood words into key/mode/tempo/texture decisions and cue sheets; a vendored theory library teaches the composition side. Selection is human-gated by design (no automated dip-picking).
- **Voice — real speech only** — narration is recorded by a human; word timings come from local transcription (`engine/transcribe.py`). There is no engine-side TTS.
- **Sound design** — `skills/create/sound-design` plans SFX/ambience as cue-sheet passes; 109 CC0 effects ship in `assets/sfx/`.
- **The floor** — every master mixes to −14 LUFS / TP −1.5 / LRA 11 via two-pass loudnorm, verified by probe.

## Captions

Burn-in (styled, guaranteed) or sidecar (switchable, accessible); SDH annotations when needed. Floors that hold: ≤42 chars/line, ≤7 s per cue, reading speed in graphemes. Craft: `skills/create/captions`.

## Delivery

Two outputs per film: the master `mp4` (H.264, BT.709, faststart, −14 LUFS — probe-verified) and the filmcraft `.fcproj` for human finishing, with interchange export (EDL/OTIO/FCPXML/AAF). Captions ride the project. Assembly evidence lives in `finish/json/`.

## Local generation (ComfyUI)

After the brief gates it and before the look gate reviews it, ComfyUI can generate images (backdrops, textures, stills), 2–8 s video clips, and audio locally — seed-pinned, ledgered, sheeted like any other media. `skills/backends/comfyui`. Nothing is sent to a cloud service.

## Deliberate edges (what astalene does not do)

Stated absences, not missing features: no dashboards; no engine-side TTS (narration is real speech); no agent judge (the human is the judge; instruments emit findings, not verdicts); no cloud generation in the pipeline; no automated music selection; no transition generation; no ACES/HDR engine rendering (grading lives in filmcraft). Rationale in [PROCESS.md](../PROCESS.md) under "explicit absences".

## Where to go next

- Install and first film: [GETTING_STARTED.md](GETTING_STARTED.md)
- The production process and gates: [PROCESS.md](../PROCESS.md), [GATES.md](GATES.md)
- Craft terms: [GLOSSARY.md](GLOSSARY.md)
- Command surface: [CLI.md](CLI.md)
