# S7 real-data validation — style lint on existing projects

Date 2026-12-09. Command: `node bin/astalene.mjs style <copy> lint --json`.
Copies of `projects/promo-videocraft` and `projects/dawn-tide` were made under
`/tmp/opencode/style-real/`; the live `projects/` trees were **not modified** (Q17:
shipped work is never invalidated; the pinned look composition stays untouched).
Tracked here rather than in `devdocs/`, which is gitignored local state.

## Before (raw copies, no style/ directory)

```
promo-videocraft: info style.adoption-missing; warn style.easing-families (index.html); 2 findings, 0 errors
dawn-tide:       info style.adoption-missing; warn style.easing-families (index.html);
                 warn style.banned-default style.pure-black-white (scenes/s2-tide/index.html);
                 info style.hold-budget (s2-tide); 4 findings, 0 errors
```
Zero errors as the spec predicted; a small honest set of warns. An earlier
iteration of the `enter-linear` detector (blind 3-line window) also reported 8
false-positive errors from *following* `tl.to(... ease:'none')` hold tweens; the
detector now uses brace/paren balance over ≤3 lines (§8.6 "same logical
statement") and exempts 0.01 s instant toggles, so these disappeared without
waiving anything. This is the linter-trust risk in §13 caught by real data.

## Disposition of every warn (fixed in place or waived, on the copies)

| Project | Finding | Disposition |
|---|---|---|
| promo-videocraft | `style.easing-families` (expo, power, back, sine vs ≤2 declared) | **Waived with a real reason**: `{"rule":"style.easing-families","reason":"pilot uses four ease families: back springs, sine card float, expo window rise, power bars"}`. Reducing a shipped pilot's easing vocabulary is a craft change, not a structure fix; the waiver is `info` with `waived_by` and appears in the packet surface. |
| dawn-tide | `style.easing-families` (power, sine vs premium cell power, expo) | **Fixed by adoption, no craft change**: scaffolded `style/MOTION.json` with `tone: corporate`, whose cell declares `["power","sine"]` — exactly the families the pages already use. |
| dawn-tide | `style.banned-default` (`style.pure-black-white` in `scenes/s2-tide/index.html`) | **Fixed in place**: `html,body{...background:#000}` → `background:#060a0e` (matches `#stage`'s own background; the body color was invisible). |
| both | `style.adoption-missing` (info) | Scaffolded filled `style/MOTION.json` + `style/brand.json`; no ASK ME left. |
| dawn-tide | `style.hold-budget` (info, `s2-tide` 8 s without `hold` intent) | Accepted adoption gap, re-emitted from `board-import --check`; naming the hold in the board would rewrite an approved board pin. |

## After

```
promo-videocraft: info style.easing-families (waived_by: "pilot uses four ease families: ...")
                  info style.waiver (waived_by: ["style.easing-families"]); 0 errors, 0 warns
dawn-tide:       info style.hold-budget (s2-tide); 0 errors, 0 warns
```
Both post-disposition envelopes were schema-valid findings envelopes with
`waivers_applied` populated for promo-videocraft. The same scaffold/fix/waiver
set is the recommended adoption path for the live projects, but applying it
there requires re-gating the look stage (pins bind the composition) — a
follow-on decision, not part of S7.
