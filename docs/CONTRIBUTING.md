# Contributing

**Audience:** developers sending changes to astalene
**Purpose:** get you from clone to a mergeable pull request without breaking the gates
**Prerequisites:** Node.js ≥22, git, and a GitHub account for issues and pull requests

## Before you start

- Read [`../AGENTS.md`](../AGENTS.md) for repository conventions.
- Skim [`ARCHITECTURE.md`](ARCHITECTURE.md) so you know which component owns what.
- For anything non-trivial, open an issue first and describe the problem, not only the patch.

## Development setup

```bash
git clone https://github.com/lexbity/astalene.git
cd astalene
npm i
node config/env-doctor.mjs
node bin/astalene.mjs setup
npm test
```

The doctor is the dependency graph. Fix `miss` and `fail` rows before blaming the tests. `[ASSUMED]` Linux is the supported development target; macOS and Windows paths exist in the doctor but are not release-tested.

## Branching and commits

`[ASSUMED]` Trunk-based development: `main` stays releasable, larger changes live on short-lived feature branches, and merges land through a pull request. The repository currently has one long-running branch (`processcleanup`) alongside `main`, so feature branches are the practiced exception, not the rule.

Commit messages in the history are short, lowercase, imperative summaries with a semicolon when they touch several things:

```text
compile: board -> scaffolds, manifest and IR merge by id
```

No commit convention is enforced yet. `[TODO: decide whether to adopt Conventional Commits]` Until then, keep one logical change per commit and explain *why* in the body when the reason is not obvious.

## Code style

- ESLint carries bug-class rules only. There is no prettier and no stylistic lint.
- Match the surrounding code: dense, hand-formatted, no padded tables in source.
- Comments explain WHY, in one or two terse lines. Do not narrate what the code says.
- Everything is ESM (`.mjs` or `"type": "module"`). Do not add CommonJS.
- Runtime dependencies are pinned exactly. Adding one needs a reason and a schema or fixture that proves it is needed.
- Generated files are never hand-edited: `board.json`, `cues.json`, `sections-manifest.json`, `gates.log.jsonl`, `packets/`, `net/`, `out/`.

## Adding an engine command

A new command touches four surfaces, all four or none:

1. A `case` in `bin/astalene.mjs`.
2. A header comment line in the dispatcher describing the usage.
3. A test under `engine/test/`.
4. An entry in the command surface of [`../PROCESS.md`](../PROCESS.md).

Also update [`CLI.md`](CLI.md) when the public surface changes. `scripts/docs-parity.sh` enforces that every verb appears in `README.md` or `PROCESS.md`, so removing a verb from both breaks CI.

## Pull request checklist

- [ ] `npm test` passes.
- [ ] `npm run lint` passes.
- [ ] `bash scripts/gates.sh` passes (structural invariants).
- [ ] `bash scripts/docs-parity.sh` passes (verbs, finding namespaces, explicit absences).
- [ ] `node config/env-doctor.mjs` is green, or the PR documents the environment change.
- [ ] Behavior changes carry a test; bug fixes carry a test that failed before the fix.
- [ ] New or changed commands update `PROCESS.md`, and `CLI.md` when the surface changed.
- [ ] No generated artifact is hand-edited.
- [ ] No absolute host paths leak into plans or generated files.
- [ ] Commits are scoped and the PR description says what changed and why.

## CI gates

| Lane | Runs | Node |
|---|---|---|
| `lint-test` | `npm ci`, `npm run lint`, `npm test`, `bash scripts/gates.sh`, `bash scripts/docs-parity.sh` | 22 and 26 |
| `smoke` | Chromium install, doctor on a clean machine, determinism prover, hyperframes lint, stills, draft render + probe + sheet, fixture-hf draft + probe, fixture sha256 baselines, gate dispatcher wiring | 26 |

Masters are deliberately not rendered in CI: they take minutes and the project is local-first. The smoke lane is the cheap integration proof, not a quality gate. Details: [`TESTING.md`](TESTING.md).

## Bug reports

Include:

- what you expected and what happened,
- the exact command,
- the output, or the findings envelope when the tool supports `--json`,
- `node config/env-doctor.mjs --json` when the problem looks environmental,
- your OS and Node version,
- a minimal project or fixture when you can share one.

## Feature requests

Describe the creative or operational job you are trying to do. A concrete workflow ("cut a 60 s interview to a 30 s vertical short with captions") is more useful than a proposed flag name.

## License and contribution model

astalene is Apache-2.0. By submitting a contribution you license it under the same terms (Apache-2.0 §5). `[TODO: decide whether to require a DCO sign-off or a CLA]`

A code of conduct is not published yet. `[TODO: add one before the project opens to outside contributors]`
