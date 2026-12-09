# S8 real-data validation — compile vs. hand-authored dawn-tide scenes

Date 2026-12-09. Tracked here (not in gitignored `devdocs/`). Two runs on a copy
of `projects/dawn-tide` under `/tmp/opencode/dawn-compile-*`:

1. **Existing scenes preserved** (`/tmp/opencode/dawn-compile/proj`): all four
   `scenes/<id>/index.html` files were already present. `astalene compile --json`
   emitted `compile.page-owned` info ×4 (merge-by-id), `compile.skipped` for the
   unchanged vendored `gsap.min.js` ×3, and wrote the new `s2-tide`
   `vendor/gsap.min.js`, `sections-manifest.json` and the IR scenes[] merge.
   Zero errors. This is the intended behaviour: compile never clobbers art.
2. **Fresh scaffold** (`/tmp/opencode/dawn-compile-fresh/proj`): removed `scenes/`,
   `out/`, `packets/`, `.hyperframes/` and the IR `scenes[]` from the copy, then
   compiled. All four scaffold pages + vendored GSAP + manifest were written.

## Structural deltas (fresh scaffolds vs. hand-authored art)

| Scene | Generated scaffold | Hand-authored page | Delta |
|---|---|---|---|
| `s1-hook` | 1307 B | 1912 B | 50 changed lines: scaffold has one title in a centered flex scene + one power2 entrance; the authored page has the full dark-frame, line-fade choreography and its own GSAP timeline. |
| `s2-tide` | 1296 B | 2264 B | 64 changed lines: authored page carries Ken Burns on the generated still; scaffold is the contract skeleton. |
| `s3-type` | 1308 B | 2126 B | 58 changed lines: authored page builds words one-by-one with a full light ramp. |
| `s4-cta` | 1307 B | 1997 B | 53 changed lines: authored end card has wordmark + action; scaffold has a single title. |

The assertion is **subset validity, not art reproduction**: each scaffold is a
manifest-consistent starting point under `skills/core/SCENE-CONTRACT.md`, not a
copy of the shipped composition.

## Checks on the fresh scaffolds

```
$ astalene compile <copy> --verify --json
info compile.verified compiled tree matches board.json + IR (4 scenes)
$ hyperframes lint scenes/<id>      # per scene; no root index.html in this film
◇  0 error(s), 1 warning(s)         # nested_structure_needs_subcomposition [s#]
$ astalene style <copy> lint --json
info style.adoption-missing; info style.hold-budget (s2-tide); 0 errors
```
The single hyperframes warning is the same `nested_structure_needs_subcomposition`
class already accepted for `examples/fixture-hf` in the S6 upgrade record: a
timeline clip containing a nested `<h1>` in a scene scaffold. Zero errors —
lint-clean at the gate's failure level. `style.hold-budget` re-emits the board's
8 s `s2-tide` section, which the authored film names as a hold in board intent.

## Honest deltas / limitations (v1)

- `s2-tide` is **asset-backed** in the live IR (`asset: assets/gen/tide-clip.mp4`,
  no `page`). Compile owns the `page` field, so a fresh compile adds
  `page: scenes/s2-tide/index.html` to that scene. On the copy this is harmless;
  on a live project it would make the IR claim a page that is not the rendered
  asset. Disposition: v1 compiler does not model asset-backed scenes; the
  authored project's IR is left untouched (copy-only validation), and this is
  surfaced as a follow-on for the compile contract rather than silently fixed.
- No `cues.json`/`audio.wav`/`out/` changes; compile writes only scene folders,
  `sections-manifest.json` and IR `scenes[]` owned fields.
- `board.xlsx` stays the human surface; re-importing a changed board without
  recompiling is refused at render time (`compile.stale-manifest`, S8 test).
