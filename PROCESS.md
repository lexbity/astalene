# astalene process — how a video gets made

The living map. Skills carry the detail (`skills/core`, `skills/backends/*`, `skills/create/*`);
this file is the bird's-eye view and the place to check "where am I?"

## The spine

```
HUMAN GATED                          AGENT (gated stages may render drafts only)
─────────────────────────────────────────────────────────────────────────────
0-1 brief      you provide goal/audience/CTA          intake, references
2 concept      you pick 1 of 2-3 mechanisms           concepts.md + teaser stills
               GATE 1
3 board        YOU edit board.xlsx (Excel)            astalene board → board.json
               GATE 2                                 (validator: overlaps/gaps/budgets)
4 author       you play draft.mp4                     composition (backend below)
               GATE 3                                 lint|check → draft → sheet loop
5 produce      (generation may run: ComfyUI)          master render + audio + probe
                                                      + sheet + fresh-critic
6 deliver      you accept                             mp4 + filmcraft project
               GATE final                             (+ assembly review matrix)
```

Ledger: `gates.log.jsonl` — **append-only events** (request → approve | reject, plus
`gen-pick` for ComfyUI candidate picks). Nothing is overwritten: the reject/revisit trail
is the authorship record. Approvals bind **pins** (per-stage artifact sets — the look gate
binds the draft AND the composition that produced it) and reference a **packet**
(`packets/<stage>-NNN/`: sheet, diff vs previous review, probe report, checklist of what
the human checked). `astalene gates require X` walks the whole upstream chain,
re-verifies every pin, and re-checks board.json ≡ board.xlsx. Provenance is recorded
honestly: interactive approve = `tty`; agents may only `--attest "what the human said"`
= `agent-attested` (second-hand, visible in status). Legacy `timeline.json gates[]`
projects: `astalene gates <dir> migrate` (one-shot).

## Backends (IR `backend` field — swappable)

| | authoring | gate | master |
|---|---|---|---|
| `hyperframes` (default) | HTML+GSAP composition, registry blocks | `lint` (0 errors) | `-q looks` |
| `seek` | seek(t) page + motion-kit | `check` (determinism prover) | subframes 4 + BT.709 |
| `assembly` (Edit genre) | existing assets + edit plan | concat gate (duration tolerance) | concat + mux + probe |

Shared QC: probe.mjs (codec/pix_fmt/BT.709/fps/duration/faststart/LUFS) + contact sheets
(agent eyes) + human plays mp4s (human eyes) + fresh-critic pass.

## Audio

synth-music.py (local, deterministic) → mix → masters via mix-audio.py **two-pass
loudnorm** to −14 LUFS / TP −1.5 (probe verifies ±1 LU).

## Multi-asset assembly (scenes[]) — filmcraft-first

Per-scene intermediates render first (any backend, one page/clip per scene); `assemble-plan`
compiles boundaries + review matrix. **The master assembly happens in filmcraft**: scene
intermediates + the mastered audio are imported (`media_import`), the sequence is built
(`newSequence fromItems`, Rec.709 working space) and saved as the .fcproj — then the
master mp4 is **exported from filmcraft** (`file.exportMedia`: H.264, BT.709,
`loudnessLufs: -14`). The local ffmpeg concat survives only as a fast verification gate
(duration tolerance) and a no-NLE fallback. Review: `render_preview` at every cut
boundary ±1 frame (both frames show the correct side of the cut), then the human scrubs
the .fcproj — filmcraft is the multi-asset preview surface and the finishing tool.

## Genres & craft packs

- **promo / motion-graphics** (proven: pilot 2026-12-08) — craft: `skills/create/motion-graphics`
  (brand intake, house rules, motion grammar, genre looks)
- **animation fundamentals** — `skills/create/animation-fundamentals` (twelve principles
  as engineering rules + easing vocabulary + shot composition)
- **data-viz** — `skills/create/dataviz` + block starter set (assets/blocks/STARTER.md)
- **explainer** — planned: local TTS + word timings → M.track cues (explainroo patterns, MIT)
- **edit (footage)** — backend `assembly` for programmatic concat; **filmcraft editing**
  (`skills/backends/filmcraft`) for human-scale cuts: trim/ripple/roll, transitions,
  audio rides, multicam, color, QC loop, loudness-targeted export + interchange.
  Edit plans come from the spreadsheet (board.xlsx "edit" sheet: asset, in, out,
  transition, note) → scenes[]

## Local generation (ComfyUI — all media types)

Post-look-gate only. IR `generation.items[]` (workflow template + prompt + seed) →
`engine/comfy.mjs queue/status/fetch` → `assets/gen/` ledgered and probed/sheeted like
any media. Image (backdrops/textures/stills), video (2–8s cinematic clips → scenes[] or
composition sources), audio (SFX + music beds → the −14 LUFS mix path). Seed-pinned.
See `skills/backends/comfyui`.

## Assets

`assets/sfx/` — 109 CC0 sound effects (Kenney + Freesound, manifest + credits kept) ·
`assets/blocks/STARTER.md` — curated hyperframes block set ·
`assets/gen/workflows/` — ComfyUI API-format workflow templates (per media type).

## Command surface

```
astalene new|lint|check|stills|draft|master|probe|sheet|qc|gates|plan|board|setup|workspace|agents|doctor
gates subcommands: status|request|approve|reject|require|pick|migrate   (see README "Gates")
agents: coding-agent support matrix (config/agents.mjs registry: zcode, claude-code,
        opencode - skills dirs, instruction files, filmcraft MCP wiring, detection).
        filmcraft stdio (`filmcraft-cli mcp`) is DISCOVERED from existing agent configs
        (AST_FILMCRAFT_CMD > AST_FILMCRAFT_URL > zcode config > .agents/mcp.json) and
        mirrored into each agent's native shape; configs are merged, never clobbered
doctor: check ids + statuses + per-distro fixes (--json = the machine contract; setup
        auto-fixes the node/python layer only - system packages stay advisory)
engine/: seek-render.mjs  stills.mjs  contact-sheet.mjs  probe.mjs  check.mjs  qc-motion.mjs
         onsets.py  comfy.mjs  gates.mjs  gates-lib.mjs  board-import.mjs  assemble-plan.mjs
         init.mjs  setup.mjs  workspace.mjs  synth-music.py  mix-audio.py  motion-kit.js
tests:  npm test   (engine/test/ — gates lifecycle, provenance, pins, board doctrine)
```
