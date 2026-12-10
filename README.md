# astalene

Video creation a finger tap away.
astalene is a video creation platform that leverages 
opensource and local-first tooling on your workstation using 
coding agents.

Platform follows a process that is Gated via tooling.

Pre-Production 
- brief 
- concept
- boards (script timeline and sound)

Generation
- HTML based motion graphics
- comfyUI for optional video, audio, image generated assets

Assembly
- assemble the final video to a filmcraft (premire) NLE for rendering and export

```
pre-production (human-gated)          production                          outputs
brief → concept → board → look   →    backends (IR-routed):         →    a) out/video.mp4
 GATE 1   GATE 2   GATE 3              hyperframes (blocks+gsap,        b) filmcraft .fcproj
 reviews: sheets + draft.mp4            default) | seek (procedural)
```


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
- **Verdicts (v3)**: a fresh critic's judgment is a `verdict` **ledger event**, not a
  mutable packet file. `astalene gates <dir> verdict <stage> --packet <name>
  --ship|--rework [--findings f.json] [--attest "…"]` records `{decision, findings,
  evidence_hash, packet_hash, by: "critic:<session-id>", origin}`. The requirement
  binds at **request time**: packets staged now carry `verdict_required: true` for
  `look`/`final`, and `approve` refuses unless the latest verdict for that exact
  packet is `ship`. A duplicate `(packet, decision)` is refused; a different decision
  supersedes. Escape hatch (never silent): `approve --override-verdict --note "…"`
  records `verdict_override`, shows `⚠ override` in status, and the next packet's
  checklist names it.
- **Durability & concurrency**: ledger appends are `write → fsync → close` before the
  CLI answers; all gate mutations hold a `mkdir`-atomic `.astalene-lock/` (poll 100 ms,
  `--lock-timeout` default 120 s, stale steal when the holder pid is dead and >60 s
  old). `lock.busy` names the holder. Locks are advisory and local-FS only.
  `gates status` renders `verdict:ship|rework|–` and `⚠ override` per stage.

## Findings standard (`--json`)

Every analysis instrument (`probe`, `check`, `qc-motion`, `review-video`,
`board-import`, `check`, `status`) emits the same findings envelope on `--json`,
validated against `schemas/findings.schema.json`:

```json
{ "tool": "probe", "project": "fixture", "at": "…",
  "findings": [ { "code": "probe.faststart", "severity": "error",
                  "message": "faststart: moov not before mdat",
                  "fix": "re-master with seek-render --subframes 4 (movflags +faststart)",
                  "evidence": { "moov_offset": 2211849 } } ] }
```

Codes are `namespace.metric`; every `warn`/`error` carries an actionable `fix`;
the process exits 1 iff any finding is an `error`. Human output is unchanged apart
from a trailing `[code]` tag on warn/error lines, so existing scripts keep working.
`astalene status <dir> [--json]` prints the gates ladder plus machine-collected
findings; `bash scripts/gates.sh` runs the structural grep gates in CI.

## Critic protocol (`critic`)

`astalene critic <dir> <stage> [--master f] [--json] [--force]` writes
`out/critic-evidence.<stage>.json`: a findings envelope + per-collector summaries +
`inputs:{master_sha256, board_sha256, pages:[sha]}`. Collectors: `frozen-run` (4 fps
YDIF, longest static run, final-2 s hold exemption), `pops` (bounded decode at
scene cuts, >6× film median ⇒ `critic.pop`), `boundary` (review matrix ±1 frame,
`critic.boundary-black`), `cue-offsets` (carries `cues.miss` from cues verify), and
`seam` (only when `window.LOOP === true`). The file has no timestamps — it is a pure
function of its inputs — and is written atomically.

`gates request look|final` refuses stale/missing/invalid evidence
(`request.evidence-stale`), copies it into the packet as `evidence.json`, and adds
its warn/error findings to the checklist; `gates verdict` binds that hash in the
ledger. **Honest limitation (Q5)**: the engine enforces provenance and inputs, not cognition.
Session separation is doctrine in `skills/EVALS.md` with a rubric item, not something
the engine can mechanically prove.

## Cue contract & IR v0.4 (`cues`)

The sound sheet (`board.xlsx#sound`) is now a real artifact: `astalene board <dir>`
writes **generated intent** to `<dir>/cues.json` (schema `schemas/cues.schema.json`),
and engine stages add `resolved` / `enrichment` blocks. `board.json.audio_cues` is

- `astalene cues <dir> resolve [--dry-run] [--json]` — anchors (`beat`, `onset`,
  `word`, `absolute`) resolve to integer frames; idempotent by `by_input_hash`.
- `astalene cues <dir> verify [--force] [--json]` — measures the master's acoustic
  onsets and reports `cues.miss` with an exact frame-correction hint; the verify block
  binds to `master_sha256` (`cues.verify-stale` when the master changes).
- `astalene cues <dir> check [--json]` — intent-only canonical staleness,
  `cues.grid-mismatch` against IR `audio.sync.grid`, and the asset-license rule
  (paths under `assets/sfx/` are covered by the manifest; otherwise `license`+`source`).
- `astalene migrate <dir>` — idempotent IR 0.3→0.4: `audio.sync`
  (`beat|word|speech|none`, `bpm` iff beat), `audio.cues_ref`, `scenes[].transition`,
  IR v0.3 remains valid; `status` shows adoption gaps as `info` (regenerate pilots
  rather than migrating them — legacy audio_cues migration is removed).
- `new --genre promo|explainer|…` picks the declared substrate from
  `config/genre-defaults.json`; the sound-sheet stub's `DELETE ME` rows are ignored.

`review-video` measures cut-to-onset sync against the **declared substrate** (beat
grid, word timings, or skipped for `none`); a missing transcript is `sync.words-missing`,
not a silent fallback. `onsets.py --json` / `--dips` are the machine contract / quiet
valley report behind resolution and verification.

## Net records & plan/execute parity (`--record`, `--net`, `plan`, `--dry-run`)

`astalene check <page> --record` (or `draft|master … --net record`) turns a
network FAIL into a project asset: `<project>/net/<page_sha256>/` holds
`manifest.json` + `<key>.json` records (`key = sha256(method + canonical URL +
sha256(request body[0:4KiB]))`). Secret query params (`key|token|secret|signature|
api_key`) become `[REDACTED]`, `Authorization`/`Cookie` are never stored, bodies
> 5 MiB get a `check.net-too-large` error, and the total dir is capped at 64 MiB.
An `.incomplete` sentinel is removed only on a clean finish — replay refuses
incomplete or stale (page-bumped) records. Local-origin ephemeral ports are
normalized so records survive `check.mjs`'s new port on each run.

`check --replay` / `seek-render --net replay|off` serve recorded bytes via
Playwright `route.fulfill`; a miss aborts the request and is reported once at the
end as `check.net-miss` with `url` + `first_seen_t`. `AST_NO_NET=1` permits replay
only (0 outbound sockets). Both `check.mjs` and `seek-render.mjs` share the single
implementation in `engine/net.mjs`.

`astalene plan <dir> [--mode draft|master|assemble] [--json]` is the dry-run alias:
it prints a Plan v3 (`ir_hash`, gate `would_block` summary, `steps` with stable ids
and argv, honest `est`), executing nothing. `draft|master --dry-run` prints the same
plan; execution walks exactly those steps, holds the project lock, backfills
`scenes[].path` in `plan-build.mjs` (never in the renderer), and appends one JSON
line per step to `AST_STEP_LOG` (`{id,cmd,cwd,at,dur_ms,exit}`) — so
`plan --dry-run` steps ≡ the real execution trace. `scene-build` now continues on
per-scene failure, reports per-scene findings, skips unchanged inputs by content
hash (`--force` to rewrite), and aborts after 3 consecutive `infra.*` failures.

## Style pack (`style`)

Canonical style is `style/MOTION.json` (motion language: tone cell, ≤2 easing
families, enter policy, transition family, stagger, hold discipline, overshoot,
damping, banned defaults, waivers) + `style/brand.json` (palette, type pair,
voice, banned visuals). `astalene style <dir> render` emits `style/MOTION.md`
one-way for humans; the linter reads JSON only. `init` scaffolds both with
`ASK ME` values and `astalene style <dir> lint --json` keeps
`style.ask-me-open` errors until the intake is filled.

`style lint` statically checks the §8.6 rule table (`config/house-rules.json`)
against the IR, root/scene page source and style JSON, merged with the platform
tone cells (`config/tone-cells.json`): `style.enter-linear`,
`style.display-none-vis`, `style.easing-families`, `style.left-top-text`,
`style.banned-default`, `style.hold-budget`, `style.tone-unknown-key`,
`style.weight-contrast`, `style.waiver-bad-reason`, `style.schema`,
`style.adoption-missing`. Waivers name a rule plus a real reason; the finding
becomes `info` with `waived_by` and is listed in the envelope — never a silent
pass. Taste is never linted, and project JS is never executed (`--help` states
the precision policy). Fixture: `examples/fixture-style`.

## Assembly v3 + word-anchored trims (`assemble`, `edit`)

`astalene assemble <dir> plan` emits a v3 plan (relative paths, per-step verify
blocks, whitelisted tools, board-derived duration/clip-order expectations, cut
matrix). The agent runs it over filmcraft MCP and writes
`out/assemble-report.json`; `astalene assemble <dir> check` validates the report
against the plan (steps, verifies, artifact hashes, current IR hash) and refuses
red/missing evidence. `assemble plan --dry-run` prints the plan without writing.
The engine never calls MCP. A v2 plan loads read-only via the deprecated
`engine/assemble-plan.mjs` shim (`assemble.legacy-plan`).

`astalene edit <dir> resolve` reads `board.xlsx#edit` and resolves intent anchors
(`word:'regex'±Nf`, `onset:t±Nf`, `beat:±N`, seconds) against
`audio/<scene>.words.json` into generated `edit-resolved.json`, recording each
transcript sha256; `edit check` catches stale intent/transcripts. Word not found
is an error (`edit.word-not-found`), never a guessed frame.

## Compile (board → scenes)

`astalene compile <dir>` creates one scaffold folder per board section
(`scenes/<id>/index.html` + vendored asset), `sections-manifest.json` (sections
verbatim from `board.json`, `board_sha256`, fps) and merges IR `scenes[]` by id
(compile owns `page/path/duration/reason/transition`; agent-authored pages survive
without `--force`). Overlap is an error, gaps and total-duration growth are
warnings, and `../` escapes / absolute references are `compile.ownership` errors.
`--verify` reports `compile.drift` without writing; `--dry-run` prints the planned
tree + IR diff as JSON; `scene-build` refuses a stale manifest
(`compile.stale-manifest`). Authoring rules: `skills/core/SCENE-CONTRACT.md`.

## Finding-code namespaces (v0.4)

Every instrument emits `{tool, findings:[{code,severity,message,fix,at?,evidence?}]}`
on `--json`; exit 1 iff any `error`. Codes are `namespace.metric`:

- `probe.*` codec/pix_fmt/BT.709/fps/duration/faststart/loudness expectations
- `board.*` sheet doctrine (overlap, gap, budget, ceiling, staleness)
- `motion.*` density windows; `check.*` determinism prover + net records
- `sync.*` declared substrate measurement; `cues.*` intent/resolution/verification
- `critic.*` numeric evidence (frozen-run, pops, boundary, seam); `style.*` house rules
- `status.*` consolidated daily view; `plan.*` execution/parity; `scene.*` batch renders
- `compile.*` scaffolds/drift/boundaries/ownership; `assemble.*` report ⊨ plan
- `edit.*` word-anchored trims; `pack.*` genre-pack status
- `pick.*` structured concept picks; `lock.*` project lock; `ledger.*` append health
- `verdict.*` fresh-critic judgment events chained to packets

## Explicit absences (stated, not padded)

- **No dashboards/metrics pipeline** — findings envelopes + status + step logs only.
- **No engine-side ASR/TTS** — word timings are external artifacts with hashes.
- **No critic session-separation enforcement** — doctrine + provenance only.
- **No multi-host locking** — local FS, one operator.
- **No automated music selection by dips** beyond the `--dips` report.
- **No crossfade/transition generation** — IR `transition` is data only.
- **No color-management expansion** (LUT pipelines, ACES) — filmcraft-side doctrine.

## Usage

```bash
npm i && node config/env-doctor.mjs        # the dependency graph (--json for machines)
node bin/astalene.mjs setup            # auto-fix the node/python layer (system tools stay advisory)
node bin/astalene.mjs agents           # coding-agent support matrix (zcode, claude-code, opencode, codex, mistral-vibe)
node bin/astalene.mjs workspace ~/videos/my-ws --project promo   # agent-ready workspace
node bin/astalene.mjs brand list --ws ~/videos/my-ws         # brand library (starter ships; style <project> adopt --brand <n>)
node engine/check.mjs examples/fixture/index.html          # determinism gate
node engine/seek-render.mjs examples/fixture/index.html examples/fixture/out/video.mp4 --subframes 4
node engine/probe.mjs examples/fixture/out/video.mp4 --expect width:1920,height:1080,fps:30,dur:6,faststart:yes
node engine/contact-sheet.mjs examples/fixture/out/video.mp4 --frames 12   # look at it
node bin/astalene.mjs status examples/fixture --json                    # gates + findings
node bin/astalene.mjs migrate <project-dir>                             # IR 0.3 -> 0.4
node bin/astalene.mjs cues <project-dir> resolve|verify|check --json
node bin/astalene.mjs critic <project-dir> look --json
node bin/astalene.mjs style <project-dir> lint|render --json
node bin/astalene.mjs compile <project-dir> [--verify] [--force] [--dry-run] --json
node bin/astalene.mjs assemble <project-dir> plan|check [--dry-run] --json
node bin/astalene.mjs edit <project-dir> resolve|check --json
```

`--alpha` renders a ProRes 4444 .mov with transparency; `--fast` drafts with JPEG capture;
`--range 2-5` renders a subset; `--audio track.wav` muxes with loudnorm.

## Releases

`docs/RELEASING.md` — tag → qualified archive (`scripts/release`: lint+tests+doctor, vendored
runtime `node_modules`, packaged-tree smoke) → deb / rpm / archlinux (goreleaser repackage)
→ AppImage (pinned appimagetool) → AUR render → draft GitHub release. npm is the source for
`npx astalene`; system packages declare their deps so installing satisfies most doctor rows.

## Desktop manager

`manager/` — Tauri v2 shell over the CLI (one codebase: every command runs
`node <platform>/bin/astalene.mjs`). Environment (doctor table + fixes),
Setup (automatic layer only), Projects (agent-ready workspace emission for all
five agents, incl. craft MCP wiring for filmcraft/soundcraft/gridcraft), and a
Brand tab (library scan, stub init, adopt-into-project with provenance).
Dev: `cd manager && cargo build --manifest-path src-tauri/Cargo.toml`, then run
`src-tauri/target/debug/astalene-manager`. It resolves the platform from
`AST_PLATFORM`, the adopted config (`~/.config/astalene-manager/platform.json`),
or the repo itself. On Wayland sessions launch with
`WEBKIT_DISABLE_DMABUF_RENDERER=1` when WebKit logs GBM buffer allocation
failures (GPU-state dependent; the flag forces safe software webview rendering).



