# Contributing

**Audience:** developers sending changes to astalene.
**Purpose:** set up a dev environment, follow the house style, and pass the review gates.
**Prerequisites:** Node.js ≥22, npm, git; ffmpeg and Chromium for the full test suite.

## Dev setup

```bash
git clone https://github.com/lexbity/astalene.git
cd astalene
npm ci                       # exact lockfile install
node config/env-doctor.mjs   # required checks should be green
npm test
npm run lint
```

Use `npm i` when you intentionally change dependencies; use `npm ci` otherwise.

## Branching and commits

- `main` is the trunk. Create a short-lived branch per change and open a pull request. [ASSUMED]
- Write commit messages in Conventional Commits form, for example `fix(gates): refuse approve without a staged packet`. [ASSUMED]
- Keep one logical change per pull request.

The project follows SemVer for releases and Keep a Changelog for history.
Add user-visible changes under `Unreleased` in [CHANGELOG.md](../CHANGELOG.md).

## Code style

The house style is dense and hand-formatted. Match the surrounding code.

- No prettier and no stylistic lint. ESLint enforces bug-class rules only (`eslint.config.js`).
- Comments explain why, tersely. Do not narrate what the code already says.
- Generated and vendored trees are lint-ignored: `projects/`, `dist/`, `artifacts/`, `docs/`, `**/vendor/**`, and `*.html` compositions.

Run:

```bash
npm run lint
```

## Contracts that must not break

| Contract | Rule |
|---|---|
| Doctor JSON (`config/env-doctor.mjs --json`) | Additive fields only; never rename an id |
| Findings envelope (`schemas/findings.schema.json`) | Every instrument emits it on `--json`; exit 1 iff an `error` finding |
| Timeline IR (`schemas/timeline.schema.json`) | Additive changes only; readers accept older versions |
| Gate ledger events | Append-only; unknown valid events are ignored, corrupt lines fail loud |
| MCP boundary | The engine never calls an MCP server; the agent executes |

## Adding an engine command

A new command needs all four of these, or none (from `AGENTS.md`):

1. A dispatcher case in `bin/astalene.mjs`.
2. A header comment line describing the command.
3. A test in `engine/test/`.
4. A command-surface entry in `PROCESS.md`.

`scripts/docs-parity.sh` fails CI when a CLI verb is missing from `README.md` and `PROCESS.md`.

## System-layer fixes

Environment fixes are advisory: the doctor prints the command and the human runs it.
Only the Node and Python layers may be automated in `engine/setup.mjs`.
Never call `sudo` from a script.

## Pull request checklist

Before you request review:

- [ ] `npm test` passes.
- [ ] `npm run lint` passes.
- [ ] `bash scripts/gates.sh` passes.
- [ ] `bash scripts/docs-parity.sh` passes.
- [ ] `node config/env-doctor.mjs --json` is green on required checks (or the gaps are explained).
- [ ] New behavior has tests (see [TESTING.md](TESTING.md)).
- [ ] User-visible changes update the docs and `CHANGELOG.md`.
- [ ] A new CLI command updates `PROCESS.md` (and `README.md` when it belongs there).

## CI gates

CI runs two lanes on every push and pull request (`.github/workflows/ci.yml`):

| Lane | Node | What it runs |
|---|---|---|
| `lint-test` | 26.15.1 | `npm run lint`, `npm test`, `scripts/gates.sh`, `scripts/docs-parity.sh` |
| `e2e` | 26.15.1 | Doctor on a clean machine, determinism prover, hyperframes lint, stills, real draft renders with probe and sheet, fixture baselines, gate dispatcher wiring |

A pull request must pass both lanes.

## Reporting bugs and requesting features

Open an issue at <https://github.com/lexbity/astalene/issues>.
For a bug, include:

- the exact command and the project shape (a fixture is ideal),
- what you expected and what happened,
- the finding codes or the JSON envelope output,
- `node config/env-doctor.mjs --json` when the environment may matter,
- your OS and Node.js version.

Do not attach private media. Reduce the problem to a fixture first.

For a feature request, describe the problem before the solution: what are you trying to make, and what blocks it?

## Community

Participation is covered by [CODE_OF_CONDUCT.md](../CODE_OF_CONDUCT.md).
