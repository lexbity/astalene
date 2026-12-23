# Testing

**Audience:** contributors changing code.
**Purpose:** how the test suite is organized, how to run it, and what CI enforces.
**Prerequisites:** Node.js ≥22; ffmpeg and Chromium for the environment-dependent tests.

## Test pyramid

astalene uses four layers:

| Layer | Examples | Needs external tools |
|---|---|---|
| Unit and library tests | `findings.test.mjs`, `gates-lib.test.mjs`, `ff.test.mjs`, `schema.test.mjs` | No |
| Front-door CLI tests | `cli.test.mjs`, `gates-cli.test.mjs`, `status.test.mjs`, `doctor.test.mjs` | No |
| Fixture integration | `board-import.test.mjs`, `compile.test.mjs`, `cues.test.mjs`, `assemble.test.mjs`, `style-lint.test.mjs`, `plan.test.mjs` | Mostly no |
| Environment-dependent | `probe.test.mjs`, `qc-motion.test.mjs`, `contact-sheet.test.mjs`, `check-json.test.mjs`, `check-net.test.mjs`, `review-video.test.mjs`, `fixture-baseline.test.mjs` | ffmpeg, Chromium |

Tests spawn the real CLI or the real script (the front door), not internal mocks.
Environment-dependent tests skip when the required tool is absent.

## Run the suite

```bash
npm test                                    # node --test "engine/test/*.test.mjs"
node --test engine/test/gates-lib.test.mjs   # one file
node --test --test-name-pattern="lock" engine/test/gates-cli.test.mjs
```

Useful test-only environment variables:

| Variable | Effect |
|---|---|
| `AST_BASELINE_RECORD=<file>` | Records a candidate fixture baseline (fingerprint, details, hashes) instead of asserting |
| `CI_SLOW=1` | Waives the timing-overhead assertion in `check-net.test.mjs` |

The suite runs under `node:test` with `node:assert/strict`.
`engine/test/helpers.mjs` provides `assertEnvelope` (schema-validates a findings envelope), `codesOf`, and `hasCode`.

## Layout and naming

```text
engine/test/
├── helpers.mjs          shared assertions
├── fixtures/            test-local fixture data
└── *.test.mjs           one file per concern, named after the module or command
```

- Name test files `<subject>.test.mjs`.
- Keep tests deterministic: no wall-clock assertions, no unordered output assumptions.
- Use a temporary directory (`fs.mkdtempSync`) when a test writes a project.
- Assert findings by code and severity, not by whole stdout text.

Example, following the front-door pattern:

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const BIN = path.join(ROOT, 'bin', 'astalene.mjs');
const run = (...args) => spawnSync(process.execPath, [BIN, ...args], { encoding: 'utf8' });

test('usage errors exit 2 with guidance', () => {
  const r = run('bogus-command');
  assert.equal(r.status, 2);
  assert.match(r.stderr, /unknown command/);
});
```

## Fixtures

| Fixture | Backend or feature |
|---|---|
| `examples/fixture` | `seek` project used by the CLI, gates, status, and smoke tests |
| `examples/fixture-hf` | `hyperframes` project |
| `examples/fixture-compile` | Board-to-scene compilation |
| `examples/fixture-cues` | Cue contract |
| `examples/fixture-migrate` | IR 0.3 to 0.4 migration |
| `examples/fixture-net` | Network record and replay |
| `examples/fixture-style` | Style pack and house rules |
| `examples/fixture-baseline-v03.json` | Recorded baseline for the 0.3 fixture |

Fixtures are real project trees and are also used by CI.

## Structural gates

Two shell gates run in CI and locally:

```bash
bash scripts/gates.sh
bash scripts/docs-parity.sh
```

`scripts/gates.sh` checks invariants that ESLint cannot express, for example:

- one `sh()` implementation, in `engine/ff.mjs`;
- no direct `spawnSync` in the instruments (`probe`, `qc-motion`, `review-video`);
- fsync append in `gates-lib` and a lock around every mutating gate command;
- no return of the removed verdict machinery;
- cue-contract and IR v0.4 wiring present.

`scripts/docs-parity.sh` checks that every CLI verb and finding namespace is documented, that the explicit absences are stated, and that the engine does not execute MCP processes.

## CI

`.github/workflows/ci.yml` runs two lanes:

| Lane | Node | Commands |
|---|---|---|
| `lint-test` | 26.15.1 | `npm run lint`, `npm test`, `scripts/gates.sh`, `scripts/docs-parity.sh` |
| `e2e` | 26.15.1 | Doctor, determinism prover, hyperframes lint, stills, real draft renders (seek + hyperframes) with probe + sheet, fixture baselines, gate dispatcher |

The `lint-test` lane stays pure by design: no ffmpeg and no network assumptions.
The `e2e` lane proves the toolchain assembles and renders on a clean machine; chromium
comes from the project's own `playwright-core`, so browser and runtime never drift.
Masters are not rendered in CI; the draft render is the cheap integration proof.

## Coverage

No coverage threshold is configured. [TODO: add coverage tooling and a target if the project wants one]
New behavior is expected to come with tests that would fail without the change.
