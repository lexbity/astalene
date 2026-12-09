# videocrafter

Local-first video creation platform for coding agents. One canonical authoring act — a
**timeline IR** (JSON) + a composition — renders to finished mp4 *and* assembles into a
**filmcraft** NLE project for human finishing. Human-gated pre-production is enforced in
tooling, not prose.

```
pre-production (human-gated)          production                          outputs
brief → concept → board → look   →    backends (IR-routed):         →    a) out/video.mp4
 GATE 1   GATE 2   GATE 3              hyperframes (blocks+gsap,        b) filmcraft .fcproj
 reviews: sheets + draft.mp4            default) | seek (procedural)
```

## Backends (swappable, IR-routed)

| | hyperframes (default) | seek (procedural) |
|---|---|---|
| Authoring | HTML + GSAP composition, `data-start` scene windows, 210+ block registry | deterministic `seek(t)` page + motion-kit springs |
| Gate | `videocrafter lint` (structural) | `videocrafter check` (determinism prover, 5 render orders) |
| Master | `-q looks` (CRF 16) | PNG capture + `tmix` motion blur, BT.709 tagged |
| Version | pinned `hyperframes@0.10.25` + vendored gsap | in-repo |
| License | Apache-2.0 (HeyGen) | MIT, merged from framewright/motion-broll/code-video |

Shared QC (both backends): contact sheets (agents can't watch video), ffprobe spec gate
(codec/pix_fmt/BT.709/fps/duration/faststart/LUFS), human gates over an append-only
ledger (`gates.log.jsonl`) with hash-pinned review packets, fresh-critic pass,
filmcraft assembly plan.

## Layout

| Path | What |
|---|---|
| `engine/seek-render.mjs` | Canonical renderer: seek(t) page → headless Chromium screenshots → piped ffmpeg. Parallel workers, tmix motion blur, BT.709 tagging, ProRes 4444 alpha, atomic writes |
| `engine/check.mjs` | Determinism prover (framewright lineage): probe frames re-rendered in 5 orders must match; source scan for wall-clock/random/network |
| `engine/stills.mjs` + `engine/contact-sheet.mjs` | The review surface — agents can't watch video; they read sheets |
| `engine/probe.mjs` | Spec gate: codec/pix_fmt/resolution/fps/duration/faststart/loudness assertions |
| `engine/motion-kit.js` | Browser-side vocabulary: closed-form springs, keyframe tracks, vis swaps (motion-broll lineage) |
| `schemas/timeline.schema.json` | The IR: format, color, source, audio, outputs (v0.3 — the approval ledger is external, below) |
| `engine/gates-lib.mjs` + `engine/gates.mjs` | Gate ledger: append-only events, review packets, provenance (tty vs agent-attested), pin re-verification |
| `config/env-doctor.mjs` | Local toolchain check |
| `probes/filmcraft/NOTES.md` | Verified filmcraft ingest/assembly/export surface + assembler design |
| `examples/fixture/` | The Phase-0 gate fixture: page + IR + rendered proof |

## The page contract

```html
<script src="motion-kit.js"></script>
<div id="stage"><!-- sized to output; harness reads offsetWidth/Height --></div>
<script>
  window.seek = t => { /* pure function of t: set styles, draw canvas */ };
  window.DURATION = 6; window.FPS = 30;
  document.fonts.ready.then(() => { window.seek(0); window.READY = true; });
</script>
```

Rules the prover enforces: a frame may depend only on `t`. No `Math.random`, `Date`,
`performance.now` (preview loops: mark the file `@vc-allow-wallclock`), no network beyond
the project dir. Gotchas so far: `M.apply` owns `display` — never put `display:none`
in CSS for a vis-managed element; state that survives a seek shows up as an order-dependence FAIL.

## Gates (how humans author)

A gate is an **event, not a state**. `gates.log.jsonl` is append-only — requests,
rejections, re-approvals, and generation picks are never overwritten, so the ledger
reads as the authorship trail. Approvals bind **pins** (per-stage artifact sets: the
look gate binds the draft *and* the composition that produced it), and `require`
re-verifies every pin plus the whole upstream chain.

- **Packets**: `gates request <stage>` builds a review bundle (`packets/<stage>-NNN/`:
  sheet, diff vs the previous review, probe report, machine-generated "what changed")
  and prints a checklist of what the human must check — derived findings plus doctrine
  prompts — before approving.
- **Provenance**: approve interactively in the human's terminal (origin `tty`), or an
  agent may only *attest* (`--attest "what the human said"` → origin `agent-attested`,
  recorded second-hand). Non-interactive approve without attest is refused.
- `gates migrate` converts v1 `timeline.json gates[]` projects (one-shot).
- `gates pick` records ComfyUI candidate picks (the human selection act) in the ledger.

## Usage

```bash
npm i && node config/env-doctor.mjs
node engine/check.mjs examples/fixture/index.html          # determinism gate
node engine/seek-render.mjs examples/fixture/index.html examples/fixture/out/video.mp4 --subframes 4
node engine/probe.mjs examples/fixture/out/video.mp4 --expect width:1920,height:1080,fps:30,dur:6,faststart:yes
node engine/contact-sheet.mjs examples/fixture/out/video.mp4 --frames 12   # look at it
```

`--alpha` renders a ProRes 4444 .mov with transparency; `--fast` drafts with JPEG capture;
`--range 2-5` renders a subset; `--audio track.wav` muxes with loudnorm.

## Lineage

Merged from three MIT-licensed harnesses audited in `../repo-review/`:
**framewright** (determinism prover, BT.709 build, atomic writes), **motion-graphics-main
motion-broll/engine** (DOM-screenshot capture, tmix shutter blur, alpha ProRes, motion.js),
**code-video** (parallel workers, in-order pipe, JPEG speed option). Filmcraft handoff
probed live; see `probes/filmcraft/NOTES.md`.

## Status

Phase 3 **complete** 2026-12-08: gates v2 — the approval ledger is append-only events
(`gates.log.jsonl`) + hash-pinned review packets with generated human checklists and
honest provenance (tty / agent-attested); approvals bind pins re-verified by `require`
(look binds the composition, board re-verifies board.json ≡ board.xlsx, concept carries
a structured pick). IR is v0.3 (`gates[]` removed — ledger external). Enforcement layer
under test: `npm test` (gates lifecycle, provenance, pins, board-import doctrine).
Legacy projects migrate one-shot with `videocrafter gates <dir> migrate` (all five
existing projects migrated; pilot clears `require final`).

Phase 2.5 2026-12-08: hyperframes integrated as the default (pinned, swappable)
backend. Both fixtures pass the same QC gate — seek fixture (determinism-proven) and
hyperframes fixture (lint-clean, rendered 4.7s, BT.709/faststart probed, sheet-reviewed).
Dispatcher routes `draft`/`master` by IR; the human gate surface is playing
`out/draft.mp4` in any player (Studio was evaluated and dropped — blocks, engine and lint
are what we keep from hyperframes). Pilot #1 shipped through the full gated pipeline.

Next: curated block starter set (assets/blocks), data-viz genre pack, style pack
(brand/MOTION as pinned artifact) + house-rules linter, board→composition compiler,
filmcraft trim-level assembly, fresh-critic as a required packet artifact for more genres.
