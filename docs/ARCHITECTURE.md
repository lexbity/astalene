# Architecture

**Audience:** developers who want to understand how astalene is built.
**Purpose:** the system structure, data model, integrations, and the decisions behind them.
**Prerequisites:** read [README.md](../README.md); basic Node.js and ffmpeg familiarity helps.

astalene is a local-first video creation platform built as a Node.js CLI.
There is no server, no database, and no build step for the CLI: the project directory on disk is the state, and each engine script reads and writes files there.
A Tauri desktop manager and a set of agent skill packs sit around the same CLI.

## Architectural style and why

astalene is a **modular monolith CLI**: one dispatcher routes to one script per concern, and all state is files.

- The dispatcher (`bin/astalene.mjs`) is thin. It routes commands, owns concat and QC wiring, and collects status.
- The engine (`engine/*.mjs`) holds the behavior. Each script owns one concern: render, probe, gates, board import, cues, compile, assembly plans, and so on.
- The project directory is the database. Media, JSON, the IR, the ledger, and the review packets are ordinary files.
- Why: local-first operation, reproducible renders, human-auditable approvals, and commands an agent can run.

## System diagram

```mermaid
flowchart TB
  human[Human] -->|approves gates, edits board| cli
  agent[Coding agent] -->|runs commands| cli
  agent -->|drives assembly| mcp[MCP craft servers<br/>filmcraft · soundcraft · gridcraft]

  subgraph platform[astalene platform]
    cli[CLI dispatcher<br/>bin/astalene.mjs]
    doctor[Environment doctor<br/>config/env-doctor.mjs]
    engine[Engine scripts<br/>engine/*.mjs]
    skills[Agent skills<br/>skills/]
    manager[Desktop manager<br/>manager/ Tauri v2]
  end

  cli --> engine
  cli --> doctor
  engine --> skills
  engine --> project[(Project workspace<br/>plan/ · assets/ · scenes/ · bin/ · finish/)]
  engine --> ffmpeg[ffmpeg / ffprobe]
  engine --> chrome[Chromium<br/>playwright-core]
  engine --> python[Python 3 + numpy]
  engine --> comfy[ComfyUI<br/>optional]
  project --> ledger[(Gate ledger<br/>plan/json/gates.log.jsonl)]
```

## Components

| Component | Responsibility | Depends on | Interface |
|---|---|---|---|
| `bin/astalene.mjs` | Route commands, wire concat and QC, collect status | Engine scripts, `gates-lib`, `findings`, `ff`, `plan-build` | `astalene <command>` |
| `engine/` | One script per concern: render, probe, gates, board, cues, compile, assembly, setup, workspace, and more | Node built-ins, project files, external tools | Node modules and CLI flags |
| `config/env-doctor.mjs` | The dependency graph: check ids, statuses, per-distro fixes | System tools, `config/agents.mjs` | Human table; `--json` machine contract |
| `config/agents.mjs` | Coding-agent registry and MCP server discovery | Agent config files, environment | `astalene agents [--json]` |
| `schemas/` | JSON Schemas for the IR, findings, cues, brand, motion language, assemble plan/report, pack status | None | JSON Schema draft 2020-12 |
| `skills/` | Agent doctrine: core pipeline, backends, genre craft packs, plus the teach layer (gate primers, vendored craft references) | `PROCESS.md`, `SCENE-CONTRACT.md` | `SKILL.md` files loaded by an agent; `skills/teach/gates/*.md` consumed by `gates request` |
| `manager/` | Tauri v2 desktop manager: environment setup, workspaces, brands, and the per-project review inbox — a thin shell that decides only through the CLI (`--via manager`) | The CLI, `env-doctor`, project ledger and packets (read-only) | Desktop UI |
| `packaging/` + `scripts/` | Release, packaging, structural gates | CI, GoReleaser, appimagetool | Shell scripts |
| `examples/` | Fixtures for tests and CI | The engine | Project-like directories |
| `probes/` | Verified capability notes for external tools | None | Markdown |

## Project data model

Every project uses the same layout:

```text
projects/<slug>/
├── plan/                 pre-production (authored): brief.md, concepts.md, board.xlsx,
│   │                     style/ (brand + motion), packets/ (gate review bundles)
│   └── json/             GENERATED: board.json, timeline.json (the IR),
│                         gates.log.jsonl (the approval ledger), cues.json,
│                         sections-manifest.json - never hand-edit these
├── assets/               Loop-1 media: footage/, gen/ (ComfyUI), music/, sfx/
├── scenes/               authored footage: the global page + soundtrack at the root,
│                         and one <id>/ folder per scene (page, vendor/, audio, render.mp4)
├── bin/                  machine scratch: drafts, sheets, stills, net records, caches
└── finish/               DELIVERABLES: video.mp4, the filmcraft project, captions,
                          json/ (assembly plan + report)
```

The human plans in the spreadsheet (`plan/board.xlsx`), never in JSON.
`bin/` is safe to delete and regenerates; `assets/` and `finish/` hold the durable media.

```mermaid
erDiagram
  PROJECT ||--|| PLAN : owns
  PROJECT ||--|| ASSETS : owns
  PROJECT ||--|| SCENES : owns
  PROJECT ||--|| BIN : owns
  PROJECT ||--|| FINISH : owns
  PLAN ||--|| BOARD : "board.xlsx"
  PLAN ||--|| IR : "json/timeline.json"
  PLAN ||--|| LEDGER : "json/gates.log.jsonl"
  PLAN ||--o{ PACKET : "packets/"
  PLAN ||--o| CUES : "json/cues.json"
  PLAN ||--o| MANIFEST : "json/sections-manifest.json"
  LEDGER ||--o{ EVENT : records
  EVENT ||--o{ PIN : binds
  IR ||--o{ SCENE : "scenes[]"
  FINISH ||--o| ASSEMBLE_PLAN : "json/assemble-plan.json"
  FINISH ||--o| ASSEMBLE_REPORT : "json/assemble-report.json"
```

## The IR

`plan/json/timeline.json` is the timeline intermediate representation (IR), validated by `schemas/timeline.schema.json`.
It is authoring intent; the approval ledger is process record, and since v0.3 the gates live outside the IR.

- Required fields: `version`, `project`, `format`, `source`.
- `format` carries `width`, `height`, `fps`, `duration`, and an optional `aspect`.
- `source.page` names the composition page; `source.contract` names the backend contract.
- `scenes[]` supports three kinds: a composition scene (`id`, `page`, optional `backend`), an external asset scene (`id`, `asset`, optional `in`/`out`), and a pre-rendered intermediate (`id`, `path`).
- `generation.items[]` describes local ComfyUI work: workflow template, prompt, seed, output, status.
- `audio` describes the mix, music, voice-over, SFX, the master flag, and the v0.4 sync substrate (`beat`, `word`, `speech`, `none`).

The IR evolves additively.
Readers must accept 0.3 and 0.4, and validators never hard-fail on an older version.
`astalene migrate <dir>` upgrades a project idempotently.

## Backends

The IR `backend` field selects the render engine.
The QC layer (gates, probe, sheets) is backend-agnostic.

| Backend | Authoring | Structural gate | Draft | Master |
|---|---|---|---|---|
| `hyperframes` (default) | HTML + GSAP composition, registry blocks | `astalene lint` | draft render | `-q looks` |
| `seek` | seek(t) page + motion kit | `astalene check` (determinism prover) | JPEG, no blur | subframes 4 + BT.709 |
| `assembly` (Edit genre) | Existing assets cut to `scenes[]` | concat gate (duration tolerance) | concat crf23 | concat + mux + probe |

## Gates and the ledger

Pre-production is human-gated at five stages: `brief`, `concept`, `board`, `look`, `final`.

- The ledger (`plan/json/gates.log.jsonl`) is append-only. Nothing is overwritten, so the reject and revision trail is the authorship record.
- An approval binds **pins**: per-stage artifact sets, hashed. The look gate binds the draft and the composition that produced it.
- A **packet** (`plan/packets/<stage>-NNN/`) carries the review material: sheet, diff against the previous review, probe report, and a checklist.
- `astalene gates require <stage>` walks the upstream chain, re-verifies every pin, and re-checks `board.json` against `board.xlsx`.
- Provenance is recorded honestly: an interactive approval is `tty`; an agent may only attest with `--attest`, recorded as `agent-attested`.
- All gate mutations hold a coarse project lock (`.astalene-lock/`).

[GATES.md](GATES.md) owns the full lifecycle.

## External integrations

| Integration | Used for | Configuration |
|---|---|---|
| ffmpeg / ffprobe | Render mux, probe, QC, contact sheets | On `PATH` |
| Chromium | HTML frame capture | `AST_CHROME`, a system install, or the Playwright cache |
| Python 3 + numpy | Music synthesis, mixing, onset detection | On `PATH`; numpy importable |
| ComfyUI | Optional local image, video, and audio generation | `COMFY_URL` (default `http://127.0.0.1:8188`) |
| filmcraft MCP | NLE assembly, preview, finishing export | `AST_FILMCRAFT_CMD` or `AST_FILMCRAFT_URL` |
| soundcraft MCP | Audio mixing | `AST_SOUNDCRAFT_CMD` or `AST_SOUNDCRAFT_URL` |
| gridcraft MCP | Board editing | `AST_GRIDCRAFT_CMD` or `AST_GRIDCRAFT_URL` |

The engine never calls an MCP server.
It writes a plan; the agent executes the plan over MCP and writes an observed report, which the engine then validates.

## Decisions

### ADR-001: Local-first, with the filesystem as state

**Context.** Video work produces large media, needs repeatable renders, and must stay inspectable by a human.
**Decision.** We decided to keep all state in the project directory and ship no server or database.
**Consequences.** Every artifact is diffable and hashable; there is no multi-host locking; the disk layout is part of the contract.

### ADR-002: The human is the judge

**Context.** An agent-judge protocol was tried in the pipeline and showed sycophancy risk in the meet-astalene pilot.
**Decision.** We decided to remove the agent-judge protocol in v5. Agents draft; humans approve. Machines emit findings, never verdicts.
**Consequences.** Approval requires a human or an explicit attestation; packets carry evidence and doctrine prompts, not a machine score.

### ADR-003: An append-only ledger outside the IR

**Context.** v0.2 kept gate state inside `timeline.json`, which mixed authoring intent with process record.
**Decision.** We decided to move gates to `gates.log.jsonl` as append-only events, with review packets beside them.
**Consequences.** The IR stays authoring intent; the ledger is durable and fsync-appendable; legacy projects migrate with `astalene gates <dir> migrate`.

### ADR-004: One IR, several backends

**Context.** Different films need different authoring models: block-driven HTML, procedural code-drawn visuals, and cutting existing footage.
**Decision.** We decided to keep one IR and route rendering by the `backend` field (`hyperframes`, `seek`, `assembly`).
**Consequences.** The QC layer is shared; each backend supplies its own structural gate; multi-scene films use `scenes[]` on any backend.

### ADR-005: Findings envelopes, instruments not judges

**Context.** Tools printed human text, and the status collector scraped stdout.
**Decision.** We decided that every instrument emits the `schemas/findings.schema.json` envelope on `--json`, and the process exits 1 if and only if a finding has severity `error`.
**Consequences.** Status and gates consume findings as data; human text is preserved with `[code]` tags; a schema regression fails the tests.

### ADR-006: The engine never drives MCP

**Context.** The filmcraft editor is reachable over MCP, but the engine must stay a pure file-and-process tool.
**Decision.** We decided that the engine writes assembly plans and validates reports, while the agent executes the steps.
**Consequences.** `scripts/docs-parity.sh` enforces the boundary; there is no hidden process execution in assembly code.

### ADR-007: Node ESM, no build step

**Context.** The CLI must run from a checkout and from a packaged tree.
**Decision.** We decided to ship plain ESM for Node.js ≥22 with no compile step.
**Consequences.** The packaged archive vendors runtime dependencies; the launcher resolves the tree relative to itself.

## Scaling notes

- Work is per project and single host. There is no multi-host locking (an explicit absence).
- Long videos scale through `scenes[]`: per-scene intermediates, then assembly in filmcraft.
- Render time is dominated by Chromium frame capture and ffmpeg encoding, not by the CLI.
- The coarse project lock serializes gate mutations; adjust it with `--lock-timeout`.
- Explicit absences: no dashboards, no engine-side TTS (recorded narration; local ASR via engine/transcribe.py), no transition generation, no color-management expansion.
