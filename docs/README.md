# astalene documentation

**Audience:** anyone using or working on astalene
**Purpose:** index the doc set and give each audience a reading path
**Prerequisites:** none

## Reading paths

**You want to make a video.**

1. [`../README.md`](../README.md) — what astalene is and a five-step start.
2. [`GETTING_STARTED.md`](GETTING_STARTED.md) — install, environment, first project.
3. [`../PROCESS.md`](../PROCESS.md) — the production stages and where the gates sit.
4. [`GATES.md`](GATES.md) — what you approve and how the ledger records it.

**You want to work on the code.**

1. [`CONTRIBUTING.md`](CONTRIBUTING.md) — dev setup, conventions, PR checklist.
2. [`ARCHITECTURE.md`](ARCHITECTURE.md) — components, data model, decisions.
3. [`TESTING.md`](TESTING.md) — suites, fixtures, how to run them.
4. [`../AGENTS.md`](../AGENTS.md) — notes for coding agents working in this repo.

**You want to ship a release.**

1. [`RELEASING.md`](RELEASING.md) — qualified archive, packages, AppImage, AUR, npm.

## Index

| Doc | What it covers | Audience |
|---|---|---|
| [`../README.md`](../README.md) | Pitch, features, quick start, prerequisites | creators |
| [`GETTING_STARTED.md`](GETTING_STARTED.md) | Install channels, doctor and setup, environment variables, first project, troubleshooting | creators |
| [`CLI.md`](CLI.md) | Every verb, flag, exit code, JSON envelope, and the project directory layout | creators, operators |
| [`GATES.md`](GATES.md) | Human-gate protocol: ledger, packets, pins, provenance, locking | creators, reviewers |
| [`../PROCESS.md`](../PROCESS.md) | The production spine, backends, craft packs, command surface | creators, agents |
| [`ARCHITECTURE.md`](ARCHITECTURE.md) | System diagram, components, data model, integrations, ADRs, scaling | contributors |
| [`CONTRIBUTING.md`](CONTRIBUTING.md) | Setup, branching, commit practice, lint style, PR and CI checklist | contributors |
| [`TESTING.md`](TESTING.md) | Test levels, suites, fixtures, commands, coverage status | contributors |
| [`RELEASING.md`](RELEASING.md) | Release pipeline, packaging, distribution channels | maintainers |
| [`../AGENTS.md`](../AGENTS.md) | Repo conventions for coding agents | agents, contributors |

## Conventions

- Docs carry no version numbers. Releases are identified by git tags and GitHub releases.
- Core terms are defined once in the index plan and used consistently: project, gate, ledger, packet, pin, backend, IR, board, scene, composition, finding, envelope, style pack, cue.
- One sentence per line keeps diffs readable.
- Commands run from the repository root unless a section says otherwise.
- `docs/plans/` and `docs/upgrades/` hold working records, not onboarding material.

## Reporting problems

Use the GitHub issue tracker at <https://github.com/lexbity/astalene/issues>. Include the command you ran, its output, and `node config/env-doctor.mjs --json` when the problem looks environmental.
