# CLI

**Audience:** users and agents driving astalene from a terminal.
**Purpose:** the command surface, common flags, exit codes, and JSON output.
**Prerequisites:** an installed CLI (see [GETTING_STARTED.md](GETTING_STARTED.md)).

## Invocation

From a checkout:

```bash
node bin/astalene.mjs <command> [args]
```

From a package:

```bash
astalene <command> [args]
```

Most commands take a project directory as the first argument.
The dispatcher is `bin/astalene.mjs`; each command routes to one engine script.

## Command groups

| Group | Commands | Purpose |
|---|---|---|
| Setup | `setup`, `doctor`, `agents` | Prepare and inspect the environment |
| Workspace | `workspace`, `library`, `brand` | Create an agent workspace and manage media and brands |
| Project | `new` (alias `init`), `migrate`, `status` | Scaffold, upgrade, and inspect a project |
| Pre-production | `board`, `compile`, `style`, `look` | Import the spreadsheet, scaffold scenes, lint style, manage looks |
| Gates | `gates` | Request, approve, reject, require, pick, and migrate approvals |
| Authoring | `lint`, `check`, `stills`, `draft` | Structural gates and review renders |
| QC | `probe`, `sheet`, `qc`, `cues` | Measure media, build contact sheets, verify cues |
| Production | `master`, `plan` | Gated master render and the dry-run plan |
| Assembly | `assemble`, `edit` | filmcraft plan/check and word-anchored trims |

## Setup commands

| Command | Usage | Notes |
|---|---|---|
| `setup` | `setup [--dry-run] [--only npm,chromium,numpy]` | Fixes the Node and Python layer only; never uses sudo |
| `doctor` | `doctor [--json] [--comfy URL]` | Prints the dependency graph; exits 1 on required gaps |
| `agents` | `agents [--json]` | Shows detected coding agents and craft MCP wiring |

## Workspace commands

| Command | Usage | Notes |
|---|---|---|
| `workspace` | `workspace <dir> [--agent id ...] [--filmcraft-cmd CMD] [--filmcraft-url URL] [--project slug] [--force]` | Emits skills, instructions, and MCP wiring; `--project` scaffolds a first project |
| `library` | `library add <ws> <src> --kind footage\|audio\|motion [--use cut\|raw] [--role-hint a\|b]`, `library list\|show\|reingest\|tag\|resolve` | Media library; `cuts.json` is a receipt of what the material contains |
| `brand` | `brand init <ws-dir> <name>`, `brand list [--ws <dir>]` | Brand library at `<ws>/brands/<name>/` |

## Project commands

| Command | Usage | Notes |
|---|---|---|
| `new` | `new <slug> [--backend hyperframes\|seek] [--aspect 16:9] [--fps 30] [--duration 16]` | Scaffolds `projects/<slug>`; `init` is an alias |
| `migrate` | `migrate <dir>` | Upgrades the layout and the IR to 0.4; idempotent |
| `status` | `status <dir> [--json]` | The daily gates plus findings ladder |

`status` reports sections in a fixed order: gates, cues, style, assembly, net, packs, adoption.

## Pre-production commands

| Command | Usage | Notes |
|---|---|---|
| `board` | `board <dir> [board.xlsx\|board.csv]` | Imports the spreadsheet into `board.json` and validates doctrine |
| `compile` | `compile <dir> [--verify] [--force] [--dry-run] [--json]` | Turns `board.json` into scene scaffolds and merges the IR |
| `style` | `style <dir> lint\|render\|adopt [--json]` | House-rule lint, `MOTION.md` render, or brand adoption |
| `look` | `look <list\|build\|adopt> [...]` | Look library; `look adopt <project> <name> [--from <file>] [--intensity 0..1]` |

`compile --verify` re-computes the generated tree and reports drift.
`compile --dry-run` prints the planned tree and the IR diff without writing.
`style adopt <project> --brand <name> [--ws <dir>]` copies a brand into `style/` with provenance.

## Gates

```bash
astalene gates <dir> <status|request|approve|reject|require|pick|migrate> [stage]
```

Stages are `brief`, `concept`, `board`, `look`, and `final`.
`request` stages a teach primer (`skills/teach/gates/<stage>.md`) into the packet.
The desktop manager decides through the same command with `--via manager` and its
launch-time session token (recorded as origin `manager`).
The lifecycle, packet, pin, and attestation rules are in [GATES.md](GATES.md).

## Authoring commands

| Command | Usage | Backend | Notes |
|---|---|---|---|
| `lint` | `lint <dir>` | hyperframes | Structural gate; runs the hyperframes linter |
| `check` | `check <dir>` | seek | Determinism prover |
| `stills` | `stills <dir> [t1 t2-t3 ...]` | seek | Keyframe stills plus a sheet |
| `draft` | `draft <dir> [--dry-run] [--json] [--net record\|replay\|off] [--record] [--replay]` | any | Review render plus motion sheet |

`draft --dry-run` prints the plan and executes nothing.
`--record` and `--replay` control the network record mode; `--net` sets it explicitly.

## QC commands

| Command | Usage | Notes |
|---|---|---|
| `probe` | `probe <dir\|file> [--expect width:1920,height:1080,fps:30,dur:16,faststart:yes]` | Codec, pixel format, fps, duration, faststart, loudness |
| `sheet` | `sheet <file-or-dir> [--frames N]` | Contact sheet from a video |
| `qc` | `qc <dir> [video.mp4]` | Post-assembly QC: probe with IR expectations, motion analysis, sheet |
| `cues` | `cues <dir> resolve\|verify\|check [--json] [--force] [--dry-run]` | Resolve cue intents to frames, verify onsets against the master, check staleness |

## Production commands

| Command | Usage | Notes |
|---|---|---|
| `plan` | `plan <dir> [--mode draft\|master\|assemble] [--json] [--dry-run]` | Prints the Plan JSON and executes nothing |
| `master` | `master <dir> [--dry-run] [--json] [--net record\|replay\|off]` | Gated master render, probe, and final sheet |

`master` fails before spending anything when the gate chain would block.

## Assembly commands

| Command | Usage | Notes |
|---|---|---|
| `assemble` | `assemble <dir> plan\|check [--dry-run] [--json]` | Generates or validates the filmcraft assembly plan and report |
| `edit` | `edit <dir> resolve\|check [--json] [--force]` | Resolves word-anchored trims into `edit-resolved.json` |

The engine writes plans and validates reports.
The agent executes the steps over filmcraft MCP.

## Common flags

| Flag | Meaning |
|---|---|
| `--json` | Emit one JSON document (a findings envelope where the command is an instrument) |
| `--dry-run` | Print what would happen; execute nothing |
| `--force` | Overwrite generated output that would otherwise be preserved |
| `--lock-timeout <ms>` | How long a mutating command waits for the project lock (default 120000) |

## Exit codes

| Code | Meaning |
|---|---|
| 0 | Success |
| 1 | A finding with severity `error`, a failed check, or required environment gaps |
| 2 | Usage error (unknown command, missing argument, wrong backend) |

Commands that wrap another tool (for example `lint` wrapping the hyperframes CLI) return that tool's exit code.

## JSON output

Instruments emit the findings envelope defined by `schemas/findings.schema.json`:

```json
{
  "tool": "probe",
  "project": "demo",
  "findings": [
    {
      "code": "probe.moov-after-mdat",
      "severity": "warn",
      "message": "moov atom after mdat - faststart is missing",
      "fix": "remux with -movflags +faststart",
      "evidence": { "faststart": false }
    }
  ]
}
```

- `code` is `namespace.metric` (for example `probe.*`, `board.*`, `cues.*`).
- `severity` is `error`, `warn`, or `info`.
- `fix` is always present and actionable.
- Extra top-level fields are allowed so instruments can attach raw reports and input hashes.

The process exits 1 if and only if at least one finding has severity `error`.
[PROCESS.md](../PROCESS.md) lists the finding-code namespaces.
