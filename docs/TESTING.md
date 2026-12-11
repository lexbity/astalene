# Testing

**Audience:** developers changing astalene
**Purpose:** describe the test levels, where each suite lives, and how to run and extend them
**Prerequisites:** `npm i` ([`CONTRIBUTING.md`](CONTRIBUTING.md))

## Test levels

| Level | What it proves | Where | CI lane |
|---|---|---|---|
| Unit | Pure modules: envelope validation, canonical JSON, ledger derivation, pin verification, schema acceptance, shared ff API | `engine/test/*.test.mjs` importing `engine/*.mjs` | `lint-test` |
| CLI integration | The real dispatcher and instruments behave as a user runs them: gates lifecycle, plan/execute parity, cues, compile, assemble, status, workspace, brand, library | `engine/test/*.test.mjs` spawning `node bin/astalene.mjs` or an engine script | `lint-test` (pure ones) |
| Render smoke | A real draft render, probe and contact sheet on the seek fixture; hyperframes lint and draft on the hf fixture | `examples/fixture`, `examples/fixture-hf` via the CI smoke steps | `smoke` |
| Fixture baseline | Byte-level sha256 of fixture renders against a recorded environment fingerprint | `engine/test/fixture-baseline.test.mjs`, `docs/upgrades/baselines-*.json` | `smoke` |

There is no separate end-to-end browser suite: the CLI is the front door, so spawning it covers the integration path.

## Run commands

```bash
npm test                                            # every suite under engine/test/
node --test engine/test/gates-cli.test.mjs           # one suite
node --test --test-name-pattern "lock" engine/test/  # suites matching a pattern
npm run lint                                        # eslint, bug-class rules
bash scripts/gates.sh                               # structural grep gates
bash scripts/docs-parity.sh                         # docs/behavior parity
```

Some tests assert wall-clock behavior. Waive those assertions on a slow machine:

```bash
CI_SLOW=1 npm test
```

Render-dependent tests look for Chromium and skip honestly when it is absent, rather than failing as if the code were broken.

## Naming and layout

- One suite per module or concern: `engine/test/<module>.test.mjs`.
- Shared helpers live in `engine/test/helpers.mjs` (`assertEnvelope`, repository paths).
- Example projects live under `examples/fixture*`; each fixture README names what it seeds and which findings it must produce.
- `engine/test/fixtures/` is reserved for small local fixtures.

## What a good test looks like

- **Spawn the real front door** when the contract is user-visible. Import internals only for pure logic.
- **Use `node:test` and `assert/strict`.** No external assertion library.
- **Stay pure in the `lint-test` lane.** No ffmpeg, network or Chromium assumptions there.
- **Be falsifiable.** Assert the accepted case *and* the rejected case, not just one.
- **Skip honestly.** If a binary or browser is missing, skip with a reason instead of passing silently.

A compact real example, from `engine/test/findings.test.mjs`:

```js
test('exitCode: 1 iff any error, regardless of warn/info', () => {
  assert.equal(exitCode([]), 0);
  assert.equal(exitCode([finding('x.y', 'info', 'm', 'f')]), 0);
  assert.equal(exitCode([finding('x.y', 'warn', 'm', 'f')]), 0);
  assert.equal(exitCode([finding('x.y', 'error', 'm', 'f'), finding('x.z', 'info', 'm', 'f')]), 1);
});
```

## Fixtures

| Fixture | Area | What it seeds |
|---|---|---|
| `examples/fixture` | seek render | A seek film with media and a fixture ledger. |
| `examples/fixture-hf` | hyperframes | A block composition with vendored GSAP; the sha256 baseline fixture. |
| `examples/fixture-style` | style pack | One seeded instance of every house rule, plus a clean counterpart page. |
| `examples/fixture-compile` | compile | Four board sections, a named hold, an intentional gap, a declared duration. |
| `examples/fixture-cues` | cue contract | A beat grid and four cue rows covering all anchor types. |
| `examples/fixture-net` | net record/replay | A page that fetches JSON with a secret query parameter. |

Tests copy a fixture to a temp directory before mutating it. Fixtures stay pristine.

## Coverage

No coverage tool or coverage target is configured. `[TODO: add a coverage runner and a target]`

What the suites cover today: the findings envelope, gate lifecycle and provenance, pins and board doctrine, the IR schema, plan/execute parity, net record and replay, cue resolution and verification, style linting, compile ownership and boundaries, assembly report validation, word-anchored trims, workspace and agent emission, brand and library operations, doctor output, and the shared ff API.

To see what a suite covers without a tool, read its test names:

```bash
node --test --test-reporter spec engine/test/gates-cli.test.mjs
```

## Baseline tests

`fixture-baseline.test.mjs` hashes the environment (Node, ffmpeg, Chromium, font count, hyperframes version), compares only against a recorded fingerprint, and otherwise still asserts repeat-render byte identity, lint, the five-order prover and IR-derived probe floors, with an explicit diagnostic. It never passes silently on an unknown environment.

Record a new environment:

```bash
AST_BASELINE_RECORD=/tmp/candidate.json node --test engine/test/fixture-baseline.test.mjs
```

Then append the candidate to `docs/upgrades/baselines-<version>.json` with a documented verdict. The current baseline and its reasoning: [`upgrades/UPGRADE-hyperframes.md`](upgrades/UPGRADE-hyperframes.md).

## Related

- [`CONTRIBUTING.md`](CONTRIBUTING.md) — PR checklist and CI gates.
- [`ARCHITECTURE.md`](ARCHITECTURE.md) — what each module is responsible for.
