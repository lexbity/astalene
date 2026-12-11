# Command-line interface

**Audience:** creators and operators driving astalene directly
**Purpose:** reference every verb, flag, exit code and machine-readable output shape
**Prerequisites:** a working install ([`GETTING_STARTED.md`](GETTING_STARTED.md))

## Invocation

```bash
node bin/astalene.mjs <verb> [target] [options]
```

After `npm link` or a packaged install, the same surface is available as `astalene <verb> [target] [options]`.

Most verbs take a project directory as the first argument. `new`, `workspace`, `setup`, `agents`, `doctor`, `brand` and `library` take other targets.

### Exit codes

| Code | Meaning |
|---|---|
| `0` | Success. Instruments may still print `warn` or `info` findings. |
| `1` | Failure: at least one `error` finding, a refused gate, a failed check, or required doctor gaps. |
| `2` | Usage error: unknown verb, missing argument, or invalid flag value. |

Instruments follow one rule: exit `1` if and only if a finding has severity `error`.

## Verbs

| Verb | Usage | What it does |
|---|---|---|
| `new`, `init` | `new <slug> [--dir <dir>] [--backend hyperframes\|seek] [--genre <pack>] [--aspect 16:9] [--fps 30] [--duration 16]` | Scaffold a project: IR, page, board stub, style stubs. |
| `board` | `board <project-dir> [board.xlsx\|board.csv]` | Import the spreadsheet into `board.json`, validate doctrine, write cue intent. |
| `migrate` | `migrate <project-dir>` | Upgrade IR 0.3 → 0.4 idempotently. |
| `lint` | `lint <project-dir>` | hyperframes structural gate. |
| `check` | `check <project-dir>` | seek determinism prover (seek backend only). |
| `stills` | `stills <project-dir> [t1 t2-t3 ...]` | Keyframe stills plus a sheet (seek backend only). |
| `draft` | `draft <project-dir> [--dry-run] [--json] [--net record\|replay\|off]` | Draft render and motion sheet. |
| `master` | `master <project-dir> [--dry-run] [--json] [--net record\|replay\|off]` | Master render, probe and final sheet. Refuses a blocked gate chain. |
| `probe` | `probe <project-dir\|file> [--expect k:v,...] [--json]` | Media spec gate: codec, pixel format, color tags, fps, duration, faststart, loudness. |
| `sheet` | `sheet <file-or-dir> [--frames n]` | Contact sheet from a video or stills directory. |
| `qc` | `qc <project-dir> [video.mp4]` | Post-assembly QC: probe, motion density, sheet. |
| `gates` | `gates <project-dir> <status\|request\|approve\|reject\|require\|pick\|migrate> [stage]` | Human-gate ledger. Full reference: [`GATES.md`](GATES.md). |
| `plan` | `plan <project-dir> [--mode draft\|master\|assemble] [--json] [--net ...]` | Print Plan v3 and execute nothing. |
| `status` | `status <project-dir> [--json]` | Consolidated ladder: gates, cues, style, assembly, net, pack, adoption. |
| `cues` | `cues <project-dir> resolve\|verify\|check [--json] [--force] [--dry-run]` | Sound-cue contract. |
| `style` | `style <project-dir> lint\|render\|adopt [--json]` | House rules, `MOTION.md` render, or brand adoption. |
| `compile` | `compile <project-dir> [--verify] [--force] [--dry-run] [--json]` | Turn the board into scene scaffolds, a manifest and an IR merge. |
| `assemble` | `assemble <project-dir> plan\|check [--dry-run] [--json]` | Write a filmcraft plan, or validate the assembly report against it. |
| `edit` | `edit <project-dir> resolve\|check [--json] [--force]` | Resolve word-anchored trims from the edit sheet. |
| `setup` | `setup [--dry-run] [--only …]` | Fix the Node and Python layer (npm dependencies, Chromium, numpy). |
| `workspace` | `workspace <dir> [--agent <id> …] [--project <slug>] [--force] [--<server>-cmd/url …]` | Emit an agent-ready workspace. |
| `agents` | `agents [--json]` | Coding-agent support matrix. |
| `doctor` | `doctor [--json] [--comfy <url>] [--filmcraft-url <url>]` | Environment dependency graph. |
| `brand` | `brand init <ws-dir> <name>` or `brand list [--ws <dir>]` | Brand library operations. |
| `library` | `library add\|list\|show\|reingest\|tag\|resolve …` | Material library operations. |

### Subcommand details

**`cues`** — `resolve` turns anchors (`beat`, `onset`, `word`, `absolute`) into integer frames and is idempotent by input hash. `verify` measures acoustic onsets against the master and reports `cues.miss` with a frame-correction hint; its block binds to `master_sha256`. `check` compares intent only, cross-checks the IR grid, and enforces the asset-license rule. Mutating subcommands hold the project lock.

**`style`** — `lint` reads `style/MOTION.json` and `style/brand.json` against the house rules and never executes project code. `render` writes `style/MOTION.md` one way for humans. `adopt` copies a brand from the library into the project with provenance.

**`compile`** — `--verify` reports drift without writing; `--dry-run` prints the planned tree and IR diff as JSON. Recompile is idempotent and merges by scene id. Without `--force`, an agent-authored scene page is never clobbered.

**`assemble`** — `plan` writes the v3 assembly plan; `check` validates `out/assemble-report.json` against it. The engine never drives MCP.

**`edit`** — `resolve` reads the edit sheet and writes `edit-resolved.json`, pinning transcript hashes. `check` reports stale intent or transcripts. A missing word is an error, never a guessed frame.

**`brand` / `library`** — Both operate on a workspace directory. Brand files live in `<ws>/brands/<name>/`; library items are ingested with measured metadata and annotated by humans.

**`workspace`** — Creates `<dir>/AGENTS.md`, per-agent skill links and MCP config, `.astalene-workspace.json`, and optionally a first project. `--agent` is repeatable; the default is all registered agents. `--force` fills an existing directory but never overwrites doctrine. The platform path is recorded absolutely; nothing is vendored.

**`plan` / `draft` / `master`** — All three share Plan v3. `--dry-run` prints exactly the steps a real run would execute. During execution, `AST_STEP_LOG` appends one JSON line per step: `{id, cmd, cwd, at, dur_ms, exit}`.

## Backend routing

| Backend | Authoring gate | Draft | Master |
|---|---|---|---|
| `hyperframes` (default) | `lint` | hyperframes draft quality | `-q looks` |
| `seek` | `check` (determinism) + `stills` | JPEG capture, no blur | 4 subframes, BT.709 |
| `assembly` | assembly plan and report | concat, crf 23 | concat, crf 18, BT.709 |

The dispatcher refuses verbs on the wrong backend with a message naming the correct one. The QC layer (`probe`, `sheet`, `gates`) is backend-agnostic.

## JSON output

Every analysis instrument emits the same envelope on `--json`, validated against `schemas/findings.schema.json`:

```json
{
  "tool": "probe",
  "project": "fixture",
  "at": "2026-01-01T00:00:00.000Z",
  "findings": [
    {
      "code": "probe.faststart",
      "severity": "error",
      "message": "faststart: moov not before mdat",
      "fix": "re-master with seek-render --subframes 4 (movflags +faststart)",
      "evidence": { "moov_offset": 2211849 }
    }
  ]
}
```

| Field | Required | Meaning |
|---|---|---|
| `tool` | yes | Instrument name. |
| `findings` | yes | Array, possibly empty. |
| `project` | when emitted by the CLI | Project name or file stem. |
| `at` | when emitted by the CLI | ISO timestamp. |
| `code` | per finding | `namespace.metric`. |
| `severity` | per finding | `error`, `warn` or `info`. |
| `message` | per finding | What is wrong, in plain words. |
| `fix` | per finding | Required and non-empty for `warn` and `error`. |
| `at`, `evidence` | optional | Locator and machine-readable proof. |

Finding namespaces: `probe`, `board`, `motion`, `check`, `sync`, `cues`, `style`, `status`, `plan`, `scene`, `compile`, `assemble`, `edit`, `pack`, `pick`, `lock`, `ledger`.

Human output keeps its historical text, with a trailing `[code]` tag on warn and error lines.

## Project directory

```text
projects/<slug>/
├── plan/                    pre-production (authored): brief.md, concepts.md,
│                            board.xlsx, style/ (brand + motion language),
│                            packets/ (gate review bundles)
│   └── json/                GENERATED: board.json, timeline.json (the IR),
│                            gates.log.jsonl, cues.json, sections-manifest.json
├── assets/                  Loop-1 media: footage/, gen/, music/, sfx/
├── scenes/                  authored footage: index.html + audio.wav (global page
│                            and soundtrack) + <id>/ folders — each with its page,
│                            vendor/, the scene's own audio/sfx/media, render.mp4
├── audio → scenes/audio.wav the global soundtrack (mix input)
├── bin/                     machine folder — drafts, sheets, stills, net records,
│                            vendor caches (safe to delete; regenerated)
└── finish/                  DELIVERABLES: video.mp4 (+ v1/v2 marks), the filmcraft
                             project, captions, json/ (assembly plan + report)
```

| Path | Safe to edit by hand? |
|---|---|
| `plan/brief.md`, `plan/concepts.md`, `plan/board.xlsx`, `plan/json/timeline.json`, `scenes/index.html`, `scenes/<id>/index.html`, `plan/style/*.json` | yes (the authored surface) |
| `plan/json/board.json`, `plan/json/cues.json`, `plan/json/sections-manifest.json` | no (regenerated) |
| `plan/json/gates.log.jsonl` | no (append-only ledger) |
| `plan/packets/`, `bin/`, `finish/` | no (generated) |

`projects/` is gitignored: project state is local working data, not repository content.

## Related

- [`GATES.md`](GATES.md) — the approval protocol behind `gates`.
- [`../PROCESS.md`](../PROCESS.md) — when each verb belongs in the production spine.
- [`ARCHITECTURE.md`](ARCHITECTURE.md) — how the pieces fit.
