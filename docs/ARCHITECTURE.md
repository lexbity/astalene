# Architecture

**Audience:** developers who need to understand or change astalene
**Purpose:** show how the system is put together, what owns what data, and why the boundaries sit where they do
**Prerequisites:** read [`../README.md`](../README.md); [`GETTING_STARTED.md`](GETTING_STARTED.md) to run it

## System at a glance

```mermaid
flowchart LR
  H["Human creator"] -->|edits| B["board.xlsx"]
  H -->|approves| G["gates.log.jsonl"]
  A["Coding agent"] -->|runs| C["astalene CLI"]
  C --> E["engine scripts"]
  E --> G
  E --> P["plan-build"]
  P --> S["scene-build"]
  S --> R["Chromium capture"]
  R --> F["ffmpeg"]
  F --> O["mp4 output"]
  E --> Q["QC instruments"]
  Q --> O
  E --> N["net record/replay"]
  A -->|MCP| M["filmcraft / soundcraft / gridcraft"]
  P -->|plan| M
  M -->|report| E
  E -->|queue / fetch| K["ComfyUI"]
  T["Tauri manager"] --> C
  X["release pipeline"] --> C
```

astalene is a local CLI platform, not a service. The dispatcher routes each verb to one engine script. The IR (`timeline.json`) carries authoring intent; the gate ledger (`gates.log.jsonl`) carries the process record. Chromium draws frames, ffmpeg muxes and measures media, and coding agents drive the craft apps over MCP. No runtime stage calls a cloud service.

## Architectural style and why

- **Local-first CLI.** The unit of work is a project directory on your filesystem. There is no server, database, or queue to operate.
- **Thin dispatcher, small scripts.** `bin/astalene.mjs` routes; `engine/` holds one script per concern. A change stays inside one file group.
- **Contracts over conventions.** JSON schemas in `schemas/` and the shared findings envelope make tool output machine-checkable. `scripts/gates.sh` pins structural invariants that ESLint cannot express.
- **Append-only process record.** Approvals are events, never overwritten state. The reject/revision trail is the authorship record.
- **Plan, then execute.** `plan-build.mjs` produces a Plan v3; the executor walks exactly those steps and logs each one. Dry runs and real runs share one code path.
- **Doctrine as files.** `skills/` teaches agents the craft. The engine never embeds prompts or drives MCP itself.

The tradeoff: more small processes and file contracts than a monolith, in exchange for testability, a readable audit trail, and a swarm of agents that can work without a shared server.

## Components

| Component | Responsibility | Depends on | Interface |
|---|---|---|---|
| `bin/astalene.mjs` | Route verbs, own concat and QC wiring, expose `--json` views | engine modules, `ff.mjs` | CLI |
| `engine/` instruments | Render, probe, motion, sync, cues, style, compile, assemble, edit | ffmpeg, Chromium, schemas | CLI + findings envelope |
| `engine/gates*.mjs` | Ledger appends, packets, pins, verdicts, locking | filesystem only | `astalene gates …` |
| `engine/plan-build.mjs` | Plan v3 construction, execution, step log, scene path backfill | IR, gates, backend scripts | `plan`, `draft`, `master` |
| `engine/scene-build.mjs` | Batch scene renders, per-scene findings, content-hash skip | plan steps, manifest | internal to plan execution |
| `engine/net.mjs` | Record and replay page network traffic | Playwright routing | `check --record/--replay`, renders |
| `config/agents.mjs` | Coding-agent and MCP-server registry | filesystem | `agents`, `workspace`, doctor, manager |
| `config/env-doctor.mjs` | The dependency graph with per-distro fixes | system tools | `doctor`, CI, manager |
| `skills/` | Agent doctrine: core, backends, genre packs, evals | nothing (Markdown) | read by agents |
| `schemas/` | JSON contracts for IR, findings, cues, style, plans, reports, packs | nothing | validated by instruments and tests |
| `manager/` | Tauri v2 desktop shell over the CLI | Rust, Tauri, the CLI | GUI |
| `scripts/`, `packaging/` | Qualified archive, packages, AppImage, AUR | goreleaser, appimagetool | release pipeline |

The render path and the process path meet in the project directory: renders write media under `out/`, and gate operations write the ledger and packets beside it.

## Data model

### Entities

```mermaid
erDiagram
  PROJECT ||--|| IR : declares
  PROJECT ||--|| BOARD : "plans in"
  BOARD ||--|| BOARD_JSON : "imports to"
  PROJECT ||--o{ SCENE : "compiles to"
  PROJECT ||--|| LEDGER : "records in"
  LEDGER ||--o{ GATE_EVENT : contains
  GATE_EVENT ||--o| PACKET : stages
  PACKET ||--o{ PIN : binds
  PACKET ||--o| VERDICT : "judged by"
  PROJECT ||--o| CUES : generates
  PROJECT ||--o{ OUTPUT : renders
  IR ||--o{ SCENE : declares
```

The annotated project tree lives in [`CLI.md`](CLI.md#project-directory). The schema files are normative; `schemas/timeline.schema.json` describes the IR, and readers must accept older IR versions.

### Who may write what

| Artifact | Kind | Writer |
|---|---|---|
| `brief.md`, `concepts.md` | authored | you or your agent |
| `board.xlsx` | human source | you (Excel or LibreOffice) |
| `board.json` | generated | `astalene board` |
| `timeline.json` | authoring intent | you or your agent |
| `gates.log.jsonl` | append-only ledger | engine only |
| `packets/` | generated review bundles | engine only |
| `cues.json` | generated, then enriched | board import, cue stages |
| `sections-manifest.json` | generated | `astalene compile` |
| `scenes/<id>/index.html` | authored | your agent, under the scene contract |
| `index.html` | authored composition | you or your agent |
| `style/MOTION.json`, `style/brand.json` | canonical style | intake, then edits |
| `audio.wav` | mixed master | audio scripts |
| `out/`, `stills/`, `frames/` | generated media | render and QC stages |

The rule behind the table: a generated file is never hand-edited, and a gate pin catches it if it is.

## External integrations

| Integration | Direction | Mechanism | If absent |
|---|---|---|---|
| Chromium | outbound, local | playwright-core launches a browser process | capture fails; doctor reports `chromium` |
| ffmpeg / ffprobe | outbound, local | `engine/ff.mjs` spawns the binaries | render, probe and audio fail; doctor reports `ffmpeg` |
| Python 3 | outbound, local | `ff.mjs` `py()` runs onsets, synth and mix scripts | audio and cue verification fail; doctor reports `python` |
| ComfyUI | outbound, local HTTP | `engine/comfy.mjs` talks to `COMFY_URL` (default `http://127.0.0.1:8188`) | optional; generation stage unavailable |
| filmcraft / soundcraft / gridcraft | agent-side MCP | the agent calls the tools; the engine only writes plans and checks reports | optional; assembly and board editing become manual |
| Coding agents | config files | `workspace` writes native skill, instruction and MCP config per agent | you drive the CLI yourself |
| GitHub Actions, goreleaser, appimagetool | release time | `scripts/release`, packaging configs | you release locally with the same scripts |

There is no cloud runtime dependency. Network access in the render path exists only for pages that already fetch remote assets, and those fetches can be recorded and replayed.

## Decisions

### ADR-1: Keep the runtime local-first

**Context.** Creators work with large media files and agents that need fast iteration. Cloud rendering adds upload cost, privacy risk, and an operations surface.

**Decision.** We decided every runtime stage runs on the operator's machine. ComfyUI is local HTTP; craft apps are local MCP servers; network fetches are recordable for replay.

**Consequences.** No server to operate and media stays private. Performance is bounded by the workstation, and installs must handle a real dependency graph (`doctor`).

### ADR-2: Keep the gate ledger outside the IR

**Context.** Early projects stored approvals inside `timeline.json`. That mixed authoring intent with process history and made rejections invisible.

**Decision.** We decided the ledger is an append-only `gates.log.jsonl` of events, with packets and pins binding approvals to exact artifacts.

**Consequences.** Rejections and re-approvals remain visible forever, and tampering with a packet refuses approval. The cost is a second file family to understand.

### ADR-3: One IR, swappable backends

**Context.** Different jobs need different authoring engines: block-based HTML motion, procedural drawing, and cutting existing footage.

**Decision.** We decided `timeline.json` carries a `backend` field (`hyperframes`, `seek`, `assembly`), and the QC layer stays backend-agnostic.

**Consequences.** The gate, probe and sheet tooling works everywhere. Each backend still has its own authoring contract and gate (`lint`, `check`, concat).

### ADR-4: One findings envelope for every instrument

**Context.** Tools printed ad-hoc text, so `status` and `gates` scraped stdout.

**Decision.** We decided every analysis instrument emits `{tool, project, at, findings[]}` on `--json`, with `{code, severity, message, fix}` per finding and exit 1 iff an error exists.

**Consequences.** Consumers treat tools as data, and CI can assert on codes. Human output must stay stable apart from `[code]` tags.

### ADR-5: The engine plans NLE work; the agent executes it

**Context.** filmcraft owns the multi-asset master and the finishing surface. The engine cannot safely drive an interactive NLE.

**Decision.** We decided the engine writes an assembly plan and validates an assembly report. The agent runs the steps over MCP.

**Consequences.** The boundary is testable and the engine stays deterministic. An agent must produce honest observed values in the report.

### ADR-6: Pin exact versions and record upgrades

**Context.** Rendering output depends on Chromium, fonts, ffmpeg and the hyperframes version.

**Decision.** We decided runtime dependencies are pinned exactly, and every bump ships an upgrade record with fixture sha256 baselines keyed by an environment fingerprint.

**Consequences.** Reproducibility is checkable and regressions are classified, not guessed. Bumps cost a ritual of renders and comparisons.

## Scaling and limits

- **Concurrency.** One operator, one host, local filesystem. Gate mutations take a `mkdir`-atomic `.astalene-lock/`; locks are advisory and do not span hosts.
- **Rendering.** Scenes are independent by id, so scene builds batch across a project and skip unchanged inputs by content hash. `--range` limits a render to a section.
- **Disk.** Release archives vendor runtime `node_modules`; project media dominates local usage. `out/`, `stills/`, `frames/` and `projects/` are gitignored.
- **Cost hint.** `skills/core/SKILL.md` quotes roughly 2 minutes for a 16 s 1080p master with motion blur, against about 3 s for a still sheet. No formal benchmark exists.
- **Known limits.** No dashboards or metrics pipeline, no engine-side ASR/TTS, no agent-judge protocol (removed in v5 - the human is the judge), no multi-host locking, and `xlsx` stays pinned at 0.18.5 with open advisories. `--fast` capture with the default workers is not byte-stable; see [`upgrades/UPGRADE-hyperframes.md`](upgrades/UPGRADE-hyperframes.md) §6.
