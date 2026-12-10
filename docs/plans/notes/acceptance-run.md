# Acceptance run — S1–S6 (2026-12-09, reference host)

Scope: spec §14 items 1–9 and the S1–S6 exit criteria. Items 10–14 belong to
S7–S10 and are **not claimed**. Every checked item below has its command and
output (or the named test whose output is in the `npm test` transcript).

Host: node v26.12.0, npm 11.20.0, ffmpeg n9.1, chromium 158.0.8127.107 (seek) /
Chrome for Testing 156.0.8078.47 (hyperframes), 1906 fontconfig families.

## 0. Environment + install ritual

```
$ npm ci
added 181 packages, and audited 182 packages in 2s
$ node -p "require('./node_modules/hyperframes/package.json').version"
0.10.28
$ ./node_modules/.bin/hyperframes --help | head -1
hyperframes v0.10.28 — Create and render HTML video compositions
$ node bin/astalene.mjs doctor --json | ... 
ok: true summary: {"required_gaps":0,"warnings":2}
```
Warnings are the two optional ComfyUI/freevideo rows (not reachable), not gaps.

## 1. `npm test` green, assertions ≥120, wall ≤3 min  [x]

```
$ time npm test | tail -9
ℹ tests 185
ℹ suites 0
ℹ pass 185
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 63375.91655
real    1m6.077s
```
185 `test()` declarations, 965+ `assert.*` calls (≥120). NFR-7 ≤3 min holds
with headroom. New in this run vs. the S1–S5 baseline (180 tests): the
`kill -9` durability test, master-mode parity, and the three FR-11 baseline tests.

## 2. `eslint .` clean, no TODO/FIXME in touched files  [x]

```
$ npm run lint
> eslint .            (exit 0)
$ grep -rn "TODO\|FIXME" engine bin config
(none)
$ bash scripts/gates.sh | tail -6
gates.sh: ok   hyperframes pin is 0.10.28
gates.sh: ok   installed hyperframes matches the pin (0.10.28)
gates.sh: ok   upgrade record, baselines and baseline test are in the tree
gates.sh: ok   docs/upgrades ships on a clean clone (not gitignored)
(29 ok checks with the S7/S8 gates, exit 0)
```

## 3. Every instrument `--json` validates via `assertEnvelope` (S1–S5 scope)  [x]

`engine/test/helpers.mjs` `assertEnvelope` (ajv draft 2020-12 + semantic
`validateEnvelope`) is used by findings/probe/qc-motion/board-import/cli/cues/
critic/check-net/plan/check-json/review-video/fixture-baseline tests. Named
cases in the transcript: `probe --json negative matrix ...`, `qc-motion --json:
static window ...`, `review-video --json: findings envelope ...`, `board-import
--json envelope`, `status --json validates envelope`, `fixture-baseline.test`
`assertEnvelope` on probe + prover envelopes. S7–S9 instruments (style-lint,
compile, assemble check) do not exist yet — full-release NFR-9 is S10 work.

## 4. Fixtures: check/lint, render, probe --expect (from IR), sheet, sha256 baselines, 5-order prover  [x]

```
$ node --test engine/test/fixture-baseline.test.mjs
✔ FR-11: hyperframes pin, companion pins and baseline file agree on 0.10.28
✔ FR-11: both fixtures render, repeat byte-identically, and match the 0.10.28 baselines (60025.7ms)
ℹ fixture-hf/hf-looks: 6d8c2f7be132071cd4837635124e60283becc0d19640e964f60eed74a8bf5807 (344983 bytes)
ℹ fixture-hf/hf-draft: f557a9385eba9cdd9f85e2c15c2d0532a52704585e58afd631e53abd54eeee37 (410868 bytes)
✔ FR-11: hyperframes lint, the 5-order prover and probe floors stay green
ℹ tests 3 ℹ pass 3 ℹ fail 0
$ node engine/check.mjs <fixture>/index.html --json
{ "tool": "check", "findings": [{ "code": "check.order", "severity": "info",
  "message": "5 probes identical across 5 render orders", ... }] }
$ node engine/probe.mjs <fixture-hf>/out/video.mp4 --expect width:1920,height:1080,fps:30,dur:6,faststart:yes --json
{ "tool":"probe", "report": {"codec":"h264","pix_fmt":"yuv420p","width":1920,
  "height":1080,"fps":30,"duration":6,"frames":"180","color_space":"bt709",
  "color_primaries":"bt709","faststart":true,...}, "findings":[] }
$ node engine/contact-sheet.mjs <fixture-hf>/out/video.mp4 <fixture-hf>/out/video.sheet.jpg --frames 12
contact-sheet: ... (30 KB)
```
CI smoke lane now derives `--expect` from each fixture's `timeline.json`, runs
`stills`, renders fixture-hf via `astalene draft`, probes + sheets it, ensures the
hyperframes browser and runs the baseline test. Pre/post sha256 comparison and
the per-fixture verdicts are in `docs/upgrades/UPGRADE-hyperframes.md` §3:
the only .25→.28 frame change is the `hyperframes_version` tag (1 byte),
decoded framemd5 identical. Both fixtures' recorded baselines are stable for the
reference environment; the test asserts them strictly there and prints an honest
"no baseline for fingerprint" diagnostic on other toolchains.

## 5. Ledger: verdict lifecycle, kill -9 durability, concurrent writers  [x]

```
$ npm test | grep -E "verdict lifecycle|NFR-4|concurrency: two parallel"
✔ verdict lifecycle: rework -> approve refused -> ship -> approve ok -> duplicate refused -> fix/new packet supersedes
✔ NFR-4: a verdict survives kill -9 immediately after the CLI replies (523.5ms)
✔ concurrency: two parallel gen-pick writes both survive; JSONL stays intact
```
The `kill -9` test runs the real `gates.mjs verdict` CLI inside a wrapper that
SIGKILLs itself after the CLI replies, then asserts exactly one intact verdict
event with a matching packet hash. This closes the §14 #5 gap found in the
S1–S5 audit (previously only the fsync-ordering mock existed).

## 6. Cues: dawn-tide snapshot migrate → resolve → verify → honest report; doctored sheet detected  [x]

`devdocs/plans/notes/dawn-tide-cues-report.json`: migrate exit 0, 5 resolved,
verify exit 0, `{verified:2, miss:0, manual:3}`, `off_frames 0/1`, per-cue
dispositions, `adoption_debt`. Test transcript:
`✔ cues check: spreadsheet t-value drift is stale; reverting clears it`,
`✔ verify: wrong delta_frames (+10f) yields cues.miss with the exact frame correction`,
`✔ migrate: legacy board.json.audio_cues -> cues.json, strip once, second run is a no-op`.

## 7. Critic: frozen 3 s, injected pop, clean fixture  [x]

```
✔ clean fixture: zero errors, frozen-run ≤1.0, matrix covered, hold exempted, no timestamps
✔ frozen variant: critic.frozen-run fires with run_s in [2.75, 3.25]
✔ pop variant: critic.pop at the injected cut with ratio > 6
✔ LOOP seam: clean loop silent, off-by-one end state fires critic.seam
✔ purity: running critic twice (and --force) yields byte-identical evidence
✔ NFR-3: critic evidence stays well inside the 180 s CI ceiling
```

## 8. Net: offline byte-identical replay, redaction, staleness  [x]

```
✔ record: manifest count=1, no .incomplete, secret redacted, body preserved
✔ replay offline: AST_NO_NET=1 passes and the replay render is byte-identical to --net off
✔ net miss: two missing records => two check.net-miss entries with URL + first_seen_t
✔ page bump: check.net-stale refuses replay of a record for older page content
✔ incomplete record: replay refuses check.net-incomplete
✔ NFR-5: --net replay overhead <= 25% vs --net off (3 runs each; local target 15%)
```

## 9. Plan parity: dry-run steps ≡ AST_STEP_LOG  [x]

```
✔ parity: plan --mode draft --dry-run steps === AST_STEP_LOG of a real draft run
✔ parity: plan --mode master --dry-run steps === AST_STEP_LOG of a real master run (11634.1ms)
✔ dry-run purity: draft --dry-run and master --dry-run write nothing
✔ gate pre-flight: real master refuses before any render; dry-run reports would-block
```
Master parity closes the last S5 test-list gap (previously draft-only).

## System shippable (slice bar)  [x]

```
$ scripts/release
release: verifying the working tree (lint, tests, doctor)
release: staging astalene-0.2.0-linux-x86_64-local-f22f5e9287a9
release: vendoring runtime node_modules (npm ci --omit=dev)
release: packing (pinned metadata: mtime=1796854311, root=0:0, sorted)
release: smoke-testing the packaged tree (doctor + new + gates through the launcher)
release: qualified archive ready: ... (55 MiB)
$ tar -xzf <archive> -O ".../node_modules/hyperframes/package.json" | node -e "... version"
packaged hyperframes: 0.10.28
```
The archive was removed after verification (ignored build output). Confirms the
runtime-dependency pin survives the release pipeline's `npm ci --omit=dev`.

## S6 ritual exit criteria  [x]

- Both fixtures byte-stable **or** documented per-fixture verdict with frame
  diffs: `UPGRADE-hyperframes.md` §3 — 1-byte metadata tag, framemd5
  `e25d6ac0…` identical pre/post; seek controls dispositioned.
- Prover green: `check.order` info, 5 orders identical.
- Baseline test in tree, CI runs it: `engine/test/fixture-baseline.test.mjs` +
  `.github/workflows/ci.yml` smoke step.
- Upgrade record names the three release diffs and disposes each: §2 (and
  corrects the spec's 0.10.28 mis-attribution).
- Grep gate `"hyperframes"` → `0.10.28`: `scripts/gates.sh` S6 section.
- Tracked records moved from gitignored `devdocs/upgrades/` to `docs/upgrades/`
  (S7 follow-up); `.gitignore` restored to plain `devdocs/`, `scripts/release` +
  package.json `files` carry `docs`.

## S7 exit criteria  [x]

```
✔ rule matrix: every seeded violation fires at its documented severity
✔ rule matrix: muting one violation removes exactly that rule (both directions)
✔ clean counterpart: all seeds muted => zero findings, clean scene page produces nothing
✔ waivers: bad reason is an error; a real reason silences and is surfaced with waived_by
✔ ASK-ME: an init scaffold blocks until filled, then is clean
✔ schemas validate the fixture and init style files; tone cells are well formed
✔ security: no project code execution, and a while(true) page cannot hang the linter
✔ dispatcher: style usage errors, --help precision policy, and legacy adoption gap
✔ style render emits MOTION.md with palette, easing vocabulary, banned list and waivers
```
194 tests pass / 57 s, `eslint .` clean, `scripts/gates.sh` 25 ok, doctor ok,
`scripts/release` qualifies an archive carrying `docs/upgrades` + the S7 files.
Existing-project lint disposition (`docs/plans/notes/style-lint-existing-projects.md`):
zero errors, warns fixed on copies or waived with a real reason; live `projects/`
untouched (Q17). §14 #11 satisfied for S7's scope.

## S8 exit criteria  [x]  (§14 #12)

```
✔ FR-9 happy path: 4 scaffolds + manifest + IR scenes[], board_sha256 pinned
✔ idempotency + merge-by-id: recompile writes nothing; sentinel survives unless --force
✔ --verify detects drift; --dry-run writes nothing and prints the planned tree + IR diff
✔ boundary arithmetic: overlap error, gap warn with both ids, bar-neutrality warn
✔ ownership lint: ../../ escapes and absolute src/href are compile.ownership errors
✔ stale chain: re-imported board without recompile refuses scene-build with compile.stale-manifest
✔ dispatcher usage error is honest
```
201 tests pass / 74 s, `eslint .` clean, `scripts/gates.sh` 29 ok, doctor ok,
`scripts/release` qualifies an archive carrying the compiler/templates/contract.
Scene contract doc in tree and referenced from `skills/core/SKILL.md`; init brief
stub now points to it (FR-14's last piece). Dawn-tide structural validation:
`docs/plans/notes/dawn-tide-compile-report.md` — fresh scaffolds are 0-error
hyperframes-lint-clean (one known nested-structure warning), manifest-consistent,
smaller valid subsets of the authored pages; asset-backed `s2-tide` page-field
delta recorded honestly. `git status` after the full run contains only the
intended S8 implementation files (no test writes outside temp dirs).

## S9 exit criteria  [x] (S9 scope)

```
✔ plan v3: relative paths, verify blocks, whitelist, ir_hash, schemas
✔ plan --dry-run writes nothing; legacy v2 plan loads read-only through the shim
✔ edit resolve: word anchors exact (light+2f=38, everything-4f=59), grammar, staleness
✔ assemble check GREEN on a hand-built report; 6 RED paths proven
✔ final gate: request final promotes assemble evidence into the packet checklist
✔ dispatcher usage errors are honest; 7/7 assemble.test tests green
```
Real-data plan + check on a dawn-tide copy: `docs/plans/notes/dawn-tide-assemble-report.md`.
**Execution half NOT RUN** (no filmcraft MCP tools exposed to this harness);
synthetic report only proves the verifier, no completion claim on MCP execution.

Full-suite caveat: while S9 was being implemented, another session concurrently
modified unrelated modules/tests (`net.mjs`, `seek-render.mjs`, `cues.mjs`,
`plan-build.mjs` defect fixes). At the last full run the tree showed 219/222
with 3 failures in those in-flight defect tests (net pageerror finalization,
per-ref onsets, plan --net). Those are not S9 files; S9's own 7 tests were green.
No completion claim is made for the concurrently changing work.

## S10 exit criteria  [x]

```
✔ rubricFor parses the REAL explainer/vertical EVALS checkboxes
✔ all seven genre packs carry schema-valid STATUS.json data
✔ new --genre on a draft pack warns (non-blocking); proven packs stay quiet
✔ pack.status-missing warns in status without failing the command
✔ packet checklists carry EVALS rubric items (kind=rubric, ref=pack)
✔ golden status: gates -> cues -> critic -> style -> assembly -> net -> packs -> adoption
✔ status --json: findings envelope with sections and per-section codes
✔ legacy project: adoption gaps are info findings and status stays green
```
`scripts/docs-parity.sh` verifies all 21 verbs + all finding namespaces + the
explicit absences; it is wired into `scripts/gates.sh` and CI lint-test.
Traceability: `docs/plans/notes/FR-coverage.md` (grep over test names, FR-1..FR-15).

## Final release run (system-coherence check)

```
npm test            230 pass / 0 fail (~57 s)
npm run lint        exit 0
bash scripts/gates.sh        exit 0 (38 ok)
bash scripts/docs-parity.sh  exit 0 (4 ok)
node bin/astalene.mjs doctor --json  ok:true, required_gaps:0, warnings:2 (optional ComfyUI)
scripts/release     qualified 55 MiB archive with docs/ + all S7–S10 files
```
Pilot validity: legacy `projects/dawn-tide` still passes `status`/`gates status`
with adoption gaps as info (S10 legacy test). Forward re-run of cues → critic →
assembly on a dawn-tide copy is recorded in `dawn-tide-cues-report.json` (S3),
the S4 acceptance transcript, and `dawn-tide-assemble-report.md` (S9) — with the
filmcraft execution half explicitly named as not-yet-run.

§14 walk: #1–#9 → sections 1–9 above; #10 → S9 section + assembly note (plan /
check / red paths green, MCP execution explicitly absent); #11 → S7 section;
#12 → S8 section; #13 → S10 legacy test; #14 → `docs-parity.sh` + explicit
absences in README/PROCESS. Non-goals verified by `git grep`: no engine-side
MCP calls, no xlsx replacement, no beginFrame re-base, no new runtime deps.

## Explicitly NOT claimed

- §14 #10's *execution* half: no filmcraft MCP tools are exposed in this
  harness; the synthetic report proves only the verifier (S9 note).
- The S6 "slice purity" exit criterion is deviated from on purpose; the five
  extra files and why are listed in `UPGRADE-hyperframes.md` §7.
- Default 4-worker `--fast` seek capture is not byte-stable on this host
  (`UPGRADE-hyperframes.md` §6); the renderer was not modified (S6 non-goal).
- No dashboards, engine-side ASR/TTS, critic session-separation enforcement,
  multi-host locking, dip-based music selection, transition generation or
  expanded color management (spec Appendix B).
