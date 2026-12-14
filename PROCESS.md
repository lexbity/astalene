# astalene process — how a video gets made

The living map. Skills carry the detail (`skills/core`, `skills/backends/*`, `skills/create/*`);
this file is the bird's-eye view and the place to check "where am I?"

## The two loops

The process is two loops separated by pre-production:

```
LOOP 1 — ASSETS             PRE-PRODUCTION            LOOP 2 — ASSEMBLY
collect · create · edit     brief → concept → board   assembly · mastering · final edits
A-roll, B-roll, music,      (the separator: plans     whole-video changes: color grade,
SFX — before and during     what assets exist and     loudness, export, delivery —
pre-production              how the film assembles)   driven by pre-production
```

Loop 1 owns `assets/` (ingested footage, generated media, scores, SFX) and `scenes/`
(authored footage: each scene folder carries its page, vendor runtime and the scene's
own audio/sfx/media plus its render.mp4; the global page, soundtrack and score runtime
sit at `scenes/` root). Loop 2 owns `finish/` — deliverables only: the master, the
filmcraft project, captions, and `finish/json/` assembly evidence. Authored planning
lives in `plan/` (brief, concepts, board.xlsx, style/, packets/) with all GENERATED
json in `plan/json/` (board.json, timeline.json, cues.json, sections-manifest.json,
gates.log.jsonl). Machine scratch — drafts, sheets, stills, net records, vendor
caches — consolidates in `bin/` and can be deleted wholesale. The human is the judge
at every gate; the platform makes evidence cheap and keeps the ledger.

## The spine

```
HUMAN GATED                          AGENT (gated stages may render drafts only)
─────────────────────────────────────────────────────────────────────────────
0-1 brief      you provide goal/audience/CTA          intake, references
2 concept      you pick 1 of 2-3 mechanisms           plan/concepts.md + teaser stills
               GATE 1
3 board        YOU edit plan/board.xlsx (Excel)       astalene board → board.json
               GATE 2                                 (validator: overlaps/gaps/budgets)
4 author       you play finish/draft.mp4              composition (backend below)
               GATE 3                                 lint|check → draft → sheet loop
5 produce      (generation may run: ComfyUI)          master render + audio + probe
                                                      + sheet + human review
6 deliver      you accept                             mp4 + filmcraft project
               GATE final                             (+ assembly review matrix)
```

Ledger: `plan/gates.log.jsonl` — **append-only events** (request → approve | reject, plus
`gen-pick` for ComfyUI candidate picks). Nothing is overwritten: the reject/revisit trail
is the authorship record. Approvals bind **pins** (per-stage artifact sets — the look gate
binds the draft AND the composition that produced it) and reference a **packet**
(`plan/packets/<stage>-NNN/`: sheet, diff vs previous review, probe report, checklist of
what the human checked, primer.md — the stage teach primer from `skills/teach/gates/`).
`astalene gates require X` walks the whole upstream chain,
re-verifies every pin, and re-checks board.json ≡ board.xlsx. Provenance is recorded
honestly: interactive approve = `tty`; approve/reject in the desktop manager = `manager`
(--via manager + launch-time session token; the confirm dialog echoes pins + checklist like
the tty prompt); agents may only `--attest "what the human said"`
= `agent-attested` (second-hand, visible in status). Legacy root-layout or
`timeline.json gates[]` projects: `astalene migrate <dir>` (one-shot, idempotent).

## Backends (IR `backend` field — swappable)

| | authoring | gate | master |
|---|---|---|---|
| `hyperframes` (default) | HTML+GSAP composition, registry blocks | `lint` (0 errors) | `-q looks` |
| `seek` | seek(t) page + motion-kit | `check` (determinism prover) | subframes 4 + BT.709 |
| `assembly` (Edit genre) | existing assets + edit plan | concat gate (duration tolerance) | concat + mux + probe |

Shared QC: probe.mjs (codec/pix_fmt/BT.709/fps/duration/faststart/LUFS) + contact sheets
(agent eyes) + human plays mp4s (human eyes). The human is the judge; the
platform's job is to make evidence cheap (sheets, boundary frames, onsets, probe).

Findings (S1): every instrument emits `schemas/findings.schema.json` envelopes on
`--json` (`{code, severity, message, fix, at?, evidence?}`; exit 1 iff `error`),
with human text preserved save for `[code]` tags. `gates.mjs` and `status` consume
those envelopes as data — no stdout scraping. `astalene status <dir>` is the
daily gates+findings ladder; `bash scripts/gates.sh` pins the structural invariants.

Review instruments (v5): the numeric collectors that used to back the agent-judge
protocol live on as plain QC findings (qc-motion low-windows, review-video sync/cuts,
probe floors, cues verify) — instruments, not judges. The agent-judge protocol was
REMOVED in v5: it judged inside the pipeline's own framing (sycophancy risk confirmed
in the meet-astalene pilot). The human approves; packets carry machine findings and
doctrine prompts, never a machine verdict.

Cue contract + IR v0.4 (S3): `board.xlsx#sound` → `cues.json` intent →
`cues resolve` (4 anchors → integer frames, idempotent by input hash) →
`cues verify` (acoustic onsets vs the master, bound by `master_sha256`, exact
frame-correction hints on `cues.miss`) → `cues check` (intent-only canonical
staleness, grid cross-check, asset license). IR v0.4 is additive: `audio.sync`
declares the substrate (`beat|word|speech|none`), `audio.cues_ref` points at the
generated artifact, `scenes[].reason/transition` carry cut metadata. `review-video`
measures sync against the declared substrate; `astalene migrate` upgrades 0.3
projects idempotently and `status` reports adoption gaps as info.

Ledger (v4): request → approve. The judge is the human; verdict events are gone
(old ledgers with verdict events still parse). Approvals bind **pins** and packets
carry machine findings + doctrine prompts as the checklist. Ledger appends are fsync-durable, and all gate
mutations hold the coarse `.astalene-lock/` project lock (`--lock-timeout`, `lock.busy`,
stale steal). Unknown valid events remain ignored; a corrupt JSON line fails loud
(`ledger.corrupt-line`).

## Style pack (S7)

Canonical style is `style/MOTION.json` (motion language, one choice per row) +
`style/brand.json` (palette, type pair, voice, banned visuals); `style/MOTION.md`
is a one-way `astalene style <dir> render` for humans. `init` scaffolds both with
`ASK ME` values and `style lint` keeps them error-blocked (`style.ask-me-open`)
until the intake is filled. `style lint` reads `config/tone-cells.json` (five tone
cells) + `config/house-rules.json` (the §8.6 rule table), statically scans the IR
and page source, emits `style.*` findings on `--json`, and never executes project
code. Waivers are named + reasoned in MOTION.json: the finding becomes `info` with
`waived_by`, so no exception is silent. Taste is never linted — that stays with the
human.

## Assembly v3 (S9)

`astalene assemble <dir> plan` generates `assemble-plan.json` v3: relative paths,
intermediate/audio hashes, verify blocks on every whitelisted step
(`media_import`, `command_run` of whitelisted ids, `render_preview`) and a review
matrix at every cut ±1 frame. The **agent** executes those steps over filmcraft MCP
and writes `finish/assemble-report.json` with *observed* values; the engine never
calls MCP. `astalene assemble <dir> check` validates report ⊨ plan (every step ok,
verify observed within board-derived tolerances, artifact hashes, current IR hash)
and `gates request final` promotes those findings into the packet checklist.
Word-anchored trims come from `board.xlsx#edit` via `astalene edit <dir> resolve`
into generated `edit-resolved.json` (transcript sha256 pinned); a changed
transcript is an error, never silent drift. Legacy v2 plans are read-only through
no reader any more (the v2 shim was removed with the legacy cleanup) — regenerate with `astalene assemble <dir> plan`.

## Compile (stage 3.5, S8)

After the board gate, `astalene compile <dir>` mechanically turns `board.json`
into `scenes/<id>/index.html` scaffolds (backend template), a vendored asset per
scene, `sections-manifest.json` (sections verbatim + `board_sha256` + fps) and an
IR `scenes[]` merge by id (compile owns only page/path/duration/reason/transition;
agent-authored scene pages survive without `--force`). Boundary arithmetic holds
the line: overlap = error, gap = warn (both ids named), total duration growth =
bar-neutrality warn. Folder-ownership lint refuses `../` escapes (except
`../vendor/`) and absolute paths. `--verify` re-computes the generated tree and
reports `compile.drift`; `--dry-run` prints the planned tree + IR diff as JSON;
`scene-build` refuses a stale manifest (`compile.stale-manifest`), pinning
board → manifest → render end to end. Scene **authoring** is agent work under
`skills/core/SCENE-CONTRACT.md`, never codegen (Q9).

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
- **explainer** — draft (doctrine + rubric): recorded VO + local-STT word timings (`engine/transcribe.py`) →
  M.track cues (explainroo patterns, MIT; narration is real speech — the platform has no TTS)
- **edit (footage)** — backend `assembly` for programmatic concat; **filmcraft editing**
  (`skills/backends/filmcraft`) for human-scale cuts: trim/ripple/roll, transitions,
  audio rides, multicam, color, QC loop, loudness-targeted export + interchange.
  Edit plans come from the spreadsheet (board.xlsx "edit" sheet: asset, in, out,
  transition, note) → scenes[]
- **sound design** — `skills/create/sound-design` (physicality→sound, semiotics,
  designed silence; cue-sheet-first SFX/ambience passes; pairs with
  `skills/backends/soundcraft`)
- **attention pacing** — `skills/create/attention-pacing` (board-first rhythm planning,
  neural adaptation, directed attention, genre signal, platform economics)
- **captions** — `skills/create/captions` (reading speed, line limits, timing floors,
  safe zones, split quality, glyph safety, burn-vs-sidecar)
- **color grading** — `skills/create/color-grading` (grade-as-emphasis,
  correct→match→look, look-library adoption, intensity by genre, log handling)

## Local generation (ComfyUI — all media types)

Asset-loop stage, gated on the **brief** (a draft of pre-production drives what to
generate; audio was already board-gated). Reviewed for real at the look gate.
IR `generation.items[]` (workflow template + prompt + seed) →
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
astalene new|lint|check|stills|draft|master|probe|sheet|qc|gates|plan|board|status|cues|style|look|compile|assemble|edit|migrate|setup|workspace|agents|doctor|brand|library
gates subcommands: status|request|approve|reject|require|pick|migrate   (see README "Gates")
gate primers: request stages `skills/teach/gates/<stage>.md` into the packet (primer.md, hash-verified) and prints it in
         the relay block — the human meets the craft jargon at the decision that uses it; absent file = no primer
cues:    cues <dir> resolve|verify|check [--json]           (S3 cue contract)
style:   style <dir> lint|render|adopt [--json]             (S7: house-rules findings / MOTION.md render /
         adopt <project> --brand <name> [--ws <dir>]        brand library: copy brand into style/ + provenance)
brand:   brand init <ws-dir> <name> | list [--ws <dir>]     (brand library: <ws>/brands/<name>/{brand,MOTION}.json;
         platform ships assets/brands/starter; style lint fires style.brand-drift vs adopted hashes)
look:    look list|build|adopt [--json] [--intensity 0..1]  (S11 look library: deterministic skin-protected .cube
         looks, engine/looks.py; adopt copies the cube into <project>/assets/looks/ and pins IR color.look
         {name, path, sha256}; filmcraft applies it via lut.import - the look gate reviews pixels)
compile: compile <dir> [--verify] [--force] [--dry-run] [--json]  (S8: board -> scene scaffolds + IR merge)
assemble: assemble <dir> plan|check [--dry-run] [--json]        (S9: plan/report, engine never drives MCP)
edit:    edit <dir> resolve|check [--json] [--force]            (S9: word-anchored trims; asset may be lib:<item>#cutNN)
library: library add <ws> <src> --kind footage|audio|motion [--use cut|raw] [--role-hint a|b]
         library list|show|reingest|tag|resolve            (ingest = measurement; cuts.json is a RECEIPT for what
         the material contains; humans annotate overlay.json. roles: a=spine, b=context/transitions.
         footage scenes are first-class for EVERY film - cutting tracks is infrastructure, not a genre)
         scene authoring: skills/core/SCENE-CONTRACT.md (one scene folder per agent)
plan:    plan <dir> --mode draft|master|assemble [--json]   # print Plan JSON, execute nothing
         draft|master <dir> --dry-run [--json]              # same plan; --net record|replay|off on renders
         check <page> --record|--replay                     # net records (net/<page_sha256>/)
agents: coding-agent support matrix (config/agents.mjs registry: zcode, claude-code,
        opencode, codex, mistral-vibe - skills dirs (codex: doctrine via AGENTS.md),
        instruction files, craft MCP wiring, detection).
        craft servers (MCP_SERVERS): filmcraft + soundcraft + gridcraft. stdio is
        DISCOVERED from existing agent configs (AST_<ID>_CMD > AST_<ID>_URL >
        zcode config > .agents/mcp.json) and mirrored into each agent's NATIVE
        shape (JSON for zcode/claude/opencode; TOML [mcp_servers.<id>] for codex;
        TOML [[mcp_servers]] + skill_paths for mistral-vibe). configs are merged,
        never clobbered; unparseable files are left untouched
doctor: check ids + statuses + per-distro fixes (--json = the machine contract; setup
        auto-fixes the node/python layer only - system packages stay advisory)
engine/: seek-render.mjs  stills.mjs  contact-sheet.mjs  probe.mjs  check.mjs  qc-motion.mjs
         onsets.py  transcribe.py (local whisper STT -> words.json; recorded VO)  comfy.mjs  gates.mjs  gates-lib.mjs  board-import.mjs
         init.mjs  setup.mjs  workspace.mjs  agents.mjs  brand.mjs  style-adopt.mjs
         style-stubs.mjs  edit-resolve.mjs  filmcraft-assemble.mjs  compile.mjs  net.mjs
         synth-music.py  mix-audio.py  motion-kit.js
         findings.mjs (envelope/validate/canonicalJson)  ff.mjs (shared ffmpeg/ffprobe)
         review-video.mjs (sync.* findings incl. sync.silence holes)
         cues.mjs (cue contract)  net.mjs (record/replay)  plan-build.mjs (Plan v3 + executor)
         scene-build.mjs (batch, consumes plan scene_steps, IR-clean)
         style-lint.mjs (house rules)  style-render.mjs (MOTION.md)  config/{tone-cells,house-rules}.json
         compile.mjs + templates/scene-{seek,hyperframes}.html (board -> scaffolds)
         filmcraft-assemble.mjs (Plan v3 + assemble check)  edit-resolve.mjs (word anchors)
         looks.py + looks.mjs (S11 look library: .cube generation + project adoption)
board-import validates board doctrine AND pacing (board.asl / board.pacing-flat, S11)
status codes: `status.gate|status.cues|status.style|status.assembly|status.net|status.pack|status.adoption-*`
in the fixed order gates → cues → style → assembly → net → packs → adoption.
finding-code namespaces: `probe.* board.* motion.* check.* sync.* cues.* style.* status.* plan.*
scene.* compile.* assemble.* edit.* pack.* pick.* lock.* ledger.*`
Genre packs declare `skills/create/<pack>/STATUS.json` (proven/pilot/draft); `EVALS.md`
`### rubric` checkboxes flow into packets as `rubric.*` checklist items (kind `rubric`).
`scripts/docs-parity.sh` checks the verb/code surface (NFR-12). Explicit absences:
no dashboards, no engine-side TTS (narration is real speech; transcription is local
ASR via `engine/transcribe.py` or filmcraft `sequence.transcribe`), no agent-judge protocol (removed in v5 — the
human is the judge; machine QC instruments are findings, not verdicts),
no multi-host locking, no automated dip-based music selection, no transition
generation, no color-management expansion (no ACES/HDR engine rendering; grading
lives in filmcraft — the look library ships .cube looks TO the NLE, it does not grade).

tests:  npm test   (engine/test/ — gates lifecycle, provenance, pins, board doctrine,
         findings envelopes, probe/qc-motion/check/review-video --json, status, ff API)
gates:  bash scripts/gates.sh   (structural grep gates, run in CI)
```
