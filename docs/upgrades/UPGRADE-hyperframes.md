# hyperframes 0.10.25 → 0.10.28 — upgrade record (S6 / FR-11)

Date 2026-12-09. Patch-line bump only; capture architecture is **not** re-based on
`beginFrame` (v0.6 evaluation, spec §11.1). Fixture sha256 baselines are the
accept/reject oracle. Pre-bump capture: `pre-bump-0.10.25.json`; post-bump oracle:
`baselines-0.10.28.json`; test: `engine/test/fixture-baseline.test.mjs`.
Tracked records live in `docs/upgrades/` — `devdocs/` is local working state only
and is gitignored, so nothing a clean clone needs may live there.

## 1. Ritual (commands actually run, in order)

| # | Step | Command / result |
|---|---|---|
| 1 | Pre-bump hashes | Copied both fixtures to `/tmp/opencode/hf-upgrade/pre`, rendered draft+looks by `hyperframes render -q draft|-q looks --fps 30` and `seek-render.mjs --fast | --subframes 4`; sha256 recorded in `pre-bump-0.10.25.json`. `fixture-hf/hf-looks` = `4b10f606…` = the committed `examples/fixture-hf/out/video.mp4` hash, so the pre-bump render was reproducible on this host. |
| 2 | Bump | `package.json` `hyperframes: 0.10.28` (in **dependencies**, see §5); `npm i --package-lock-only`; `npm ci` → installed `0.10.28`, CLI `hyperframes v0.10.28`. `package-lock.json` regenerated. |
| 3 | lint diff | `hyperframes lint` on a fixture-hf copy at .25 and .28: both `0 error(s), 2 warning(s)`, same two `nested_structure_needs_subcomposition` codes (s1, s2), same lines. Path-normalized `diff -u` is **empty**. |
| 4 | Re-render | Both fixtures draft+looks at .28 into `/tmp/opencode/hf-upgrade/post`; hashes recorded in `baselines-0.10.28.json` (see §3). |
| 5 | Prover | `node engine/check.mjs <fixture>/index.html --json` → `check.order` info `5 probes identical across 5 render orders`, zero errors. |
| 6 | Probe + sheet | `probe.mjs --expect width:1920,height:1080,fps:30,dur:6,faststart:yes --json` → zero findings, `codec h264`, `pix_fmt yuv420p`, `color_space bt709`, `color_primaries bt709`, `faststart true` on both fixtures; `contact-sheet.mjs --frames 12` produced sheets on both. |
| 7 | Frame diff | See §3: one metadata byte, decoded frames identical. |
| 8 | Full suite | `npm test` (185 tests green, 63–66 s), `eslint .`, `bash scripts/gates.sh` (25 ok with S7 gates), `node bin/astalene.mjs doctor --json` (see `devdocs/plans/notes/acceptance-run.md`). |

## 2. Release-notes diff (upstream GitHub releases v0.10.26/27/28)

The spec's S6 table (line 1106) mis-attributes "HDR alpha through color
conversion, producer disk halving, VP9 deadline, stall diagnostics" to 0.10.28.
Verified against the actual release bodies:

- **0.10.26** (fix-only, security line): local file servers answer page loads only
  from their own origin (#9729); refuse other sites' script/style/image/media loads
  of project files (#9710); refuse sign-in return parameters (#9723); a GIF set by a
  script or variable follows the timeline or is refused (#9617, the
  *script-injected media refusal*). Producer plans keep one copy of downloaded
  media (#9730, *disk halving*); configurable VP9 deadline (#9696); a capture page
  that stops responding fails in seconds, by name (#9701/#9724, *stall diagnostics*).
- **0.10.27**: captured animations saved as **plain keyframe data with embedded
  assets only** (#9738); transparent video keeps alpha through HDR color
  conversion (#9734/#9736); audio reads wait up to a minute for a fresh upload
  (#9739).
- **0.10.28**: five fixes only — failed probe stack reaches the debug log (#9750);
  sealed preview timeline edits find their clip (#9749); blurred grow/turn renders
  draw copies sized to the path (#9746); reload stops spending its wait while the
  preview stage is hidden (#9741); Auto's edit check reads scripts and values as
  the page runs them (#9743). **No capture, lint, origin or renderer-behavior
  change.**

`npm view hyperframes@{0.10.25,0.10.26,0.10.27,0.10.28} dependencies bin engines`
is byte-identical (18 deps, `puppeteer-core ^25.10.0`, `esbuild ^0.28.2`,
`undici 8.13.0`, `engines.node >=22.19.0`, two bins). No peerDependencies at any
pin. **Lint-rules diff**: upstream `docs/reference/lint-rules.mdx` at tags
v0.10.25 and v0.10.28 is byte-identical (52,482 bytes, 12 `##` sections);
rule-code strings in `dist/lint-*.js` are unchanged across .25–.28. So no new
lint error classes were introduced — consistent with the empty fixture lint diff.

**0.10.26 special attention (spec step 7)**: `fixture-hf` uses only vendored
`vendor/gsap.min.js` and local assets, no injected media, no shader transitions,
no remote loads. The origin-hardening / script-injected-media refusal therefore
cannot bite it; lint output confirms 0 errors and no new codes.

## 3. Fixture verdicts (per fixture, per quality)

| Fixture / quality | 0.10.25 sha256 | 0.10.28 sha256 | Verdict |
|---|---|---|---|
| `fixture-hf/hf-looks` | `4b10f606e31775f8d43f918d26d8b575609587387ee3af974ee1d4d0f9074b8f` | `6d8c2f7be132071cd4837635124e60283becc0d19640e964f60eed74a8bf5807` | **ACCEPTED**: `cmp -l` shows exactly 1 differing byte (offset 1672: octal `65`→`70`), the last character of MP4 tag `hyperframes_version=0.10.25`→`0.10.28`. All other format tags identical (`encoder=Lavf63.16.100`). `ffmpeg -map 0:v -f framemd5` digest of the decoded frame stream is `e25d6ac06d7d13bd89d5f226f7e56168fd1fd42996183c60b615e10846582e6c` on **both**. Repeat .28 render is byte-identical. Pure metadata change, no frame diff to classify. |
| `fixture-hf/hf-draft` | `585fc7ede2dd26847ed7da94e4f881afc67009919ffd674f0e0b5e8213e4fb56` | `f557a9385eba9cdd9f85e2c15c2d0532a52704585e58afd631e53abd54eeee37` | **ACCEPTED**: same metadata-only tag change; decoded frames identical. |
| `fixture/seek-draft` | `0af93c0b…` (4-worker --fast, not stable — see §6) | `60d6e4de6fe9ea1b60ddd3cb7b5dce3d5aef1b99e80176dbc35042aa9d1d4f22` (`--workers 1`) | **CONTROL**: the seek path does not use hyperframes; no behavior change from this bump. 5-order prover, IR-derived probe floors and sheet all hold. |
| `fixture/seek-looks` | `825de391f5b557ecedd914b1a48235e8a06286ae4d2d7a9fadbd312fdf062b81` (`--subframes 4`) | `af374c0840202d784e1c16d2212c4faf54f836639ff096a3272fefc24efaab2a` (`--subframes 4`) | **CONTROL, NOT A REGRESSION**: both were rendered with the default 4-worker capture, whose `--fast`/JPEG path is not byte-stable run-to-run on this host (§6), so these two hashes are not comparable. Recorded in `pre-bump-0.10.25.json` as ritual evidence; deliberately **not** used as a baseline oracle. |

Frame-by-frame sheet diff: not needed for the hf fixtures (decoded framemd5
identical); contact sheets were still rendered for both fixtures as ritual step 5.

## 4. Baseline policy (why `baselines-0.10.28.json` is fingerprinted)

MP4 sha256 depends on the chromium build, installed fonts and ffmpeg/x264, so a
single global hash cannot be a cross-machine oracle. The test computes
`envDetails()` (node, ffmpeg version, seek chromium, hyperframes chromium, font
count, installed hyperframes version), sha256-hashes the canonical JSON into a
fingerprint, and compares strictly **only** against a recorded environment entry.
On an unmatched environment it still renders, asserts repeat-render byte-identity,
lint, 5-order prover and IR-derived probe floors, and prints an explicit
`no baseline for fingerprint …; strict sha256 comparison skipped` diagnostic —
never a silent pass. Record a new environment with:

```
AST_BASELINE_RECORD=/tmp/candidate.json node --test engine/test/fixture-baseline.test.mjs
```

then append the candidate as an `environments[]` entry with a documented verdict.
The reference host entry (fingerprint `dc4d4ef4…`) was recorded this way from the
post-bump render. CI's smoke lane runs this test with `hyperframes browser ensure`;
its different toolchain produces its own (unmatched) fingerprint and therefore
proves determinism + floors there, with the diagnostic on the transcript.

## 5. Pin topology (spec deltas, deliberately not "fixed" here)

- FR-11 says "devDep `hyperframes`"; reality is a **runtime dependency** because
  `scripts/release` vendors `npm ci --omit=dev` and asserts the CLI exists in the
  archive. Moving it to devDependencies would break the release pipeline. The bump
  is in `dependencies`; `devDependencies` are unchanged (NFR-8).
- Companion pin `@hyperframes/shader-transitions: 0.10.25` stays. Upstream declares
  no peer requirement; 0.10.28's dependency set is identical to 0.10.25 and the
  package has only `html2canvas ^1.4.1` as a dependency (`@hyperframes/core`
  0.10.25 is a *dev* dependency of that package). `baselines-0.10.28.json` records
  it under `companion_pins` and the baseline test asserts it, so a future paired
  bump cannot drift silently. Bumping it is a separate decision with no fixture
  coverage (no shader transitions in either fixture).
- `config/env-doctor.mjs:156` still calls it a "devDependency" and only checks CLI
  presence, not the version. Stale prose; check ids are a contract (AGENTS.md), so
  no id/shape change here. Surfaced as S10 docs-parity work.
- `skills/backends/hyperframes/SKILL.md` mentions `hyperframes@0.10.25` in six
  places; `devdocs/stale-status.md` too. S6's exit criterion "no other file
  touched" keeps doctrine untouched; updating those version strings is S10 docs
  parity, tracked here as an explicit follow-on (not a missing behavior).
- `npm audit` reports 1 high advisory on `xlsx@0.18.5` (GHSA-4r6h-8v6p-xvw6,
  GHSA-5pgg-2g8v-p4x9), no fix available on the npm-pinned version. Known debt
  outside the blast radius (spec §11.3 / §13, v0.6 vendored-SheetJS slice).
- Upstream 0.10.29 is published; this release pins **0.10.28** per FR-11, and the
  baseline test asserts the installed version.

## 6. Determinism debt surfaced (not in this blast radius)

While establishing the oracle: `seek-render.mjs --fast` with the default 4 workers
produced **different** sha256 and different decoded framemd5 on three consecutive
renders of the unchanged seek fixture (JPEG capture timing). With `--workers 1`
two consecutive renders are byte-identical, so the baseline test uses that flag;
the renderer itself was not modified (S6 non-goal "no rewriting the renderer").
This is a real NFR-1 risk for default-worker `--fast` masters and should get its
own slice (worker determinism / capture-path investigation), not a pin bump.

## 7. Slice-purity deviations (explicit, each necessary to ship the exit criteria)

The S6 exit criterion asks `git diff --stat` to show only package.json, lock,
the upgrade record and the new test. Also touched:

- `docs/upgrades/` — after the S6 commit the records had been left under
  gitignored `devdocs/`, so a clean clone could not read the baselines. Moved to
  `docs/upgrades/` (tracked, alongside `docs/RELEASING.md`); `.gitignore` restored
  to plain `devdocs/`. `scripts/release` + package.json `files` allowlists now
  carry `docs` so the packaged tree has the oracle too.
- `.github/workflows/ci.yml` — S6 requires "CI runs it"; smoke lane now ensures
  the hyperframes browser, runs the baseline test, renders/probes/sheets
  fixture-hf, derives `--expect` from IR, and exercises `stills` (closing the S1
  fixture-suite gap).
- `engine/test/gates-cli.test.mjs` — adds the §14 #5 `kill -9` durability test.
- `engine/test/plan.test.mjs` — adds master-mode parity (S5 test-list bullet),
  closing the last S5 gap.
- `scripts/gates.sh` — S6 grep gate (`"hyperframes": "0.10.28"` + baselines
  shipped).

No engine source, schema, skill doctrine or project state was changed.
