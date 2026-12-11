---
name: astalene-motion-graphics
description: >
  Motion-graphics craft doctrine for compositions: brand intake, house rules, motion
  grammar, genre looks (launch, keynote pastiche, explainer, counter, micro-effects,
  3D titles). Ported from motion-graphics-skills (MIT), motion-video-kit (MIT) and
  motion-design-skills (MIT). Read with skills/core and the backend pack in use.
---

# astalene motion-graphics craft

## Brand intake (the state every skill reads first)

Before any composition: fill `style/brand.json` + `style/MOTION.json` in the project
(the `init` scaffold marks unfilled values `ASK ME`). JSON is canonical — the linter
reads it; `astalene style <dir> render` emits `style/MOTION.md` for humans, one-way
(the MD is a derivative, never an editing surface). Q7 of the v0.4 spec.

`style/brand.json`: palette (role → hex + usage), type pairing (display + data font,
real names, weight contrast dramatic — 300 vs 900, not 400 vs 700), logo/lockup paths,
voice (three adjectives), banned visuals (what this brand would never do).

`style/MOTION.json`: motion language, one choice per row — tone cell (`playful`,
`premium`, `corporate`, `energetic`, `custom`), base unit, ≤2 easing families, enter
policy, transition family, stagger rhythm, hold discipline, overshoot budget, damping
floor, project-specific banned defaults, and named waivers with real reasons.
`config/tone-cells.json` owns the platform cells; `tone_overrides` patches one.

`astalene style <dir> lint --json` is the mechanical check: `style.*` findings for
ASK-ME placeholders, linear entrance eases, CSS `display:none` on vis-managed elements,
too many easing families, per-frame `left`/`top` on text, banned defaults, tone-cell
override typos and low weight contrast (§8.6). Structure is linted; taste is not —
the Gauntlet below stays the judge of beauty.

**ASK ME must be zero before the look gate.** Every scene draws from these files;
drift from them is a review reject. A waiver is a named exception with a reason,
surfaced in the packet — never a silent pass.

## House rules (anti-slop defaults)

Banned defaults (each needs a named reason to override): Inter/Roboto/Poppins-class
default fonts, gradient text, cyan-on-dark, pure #000/#fff, identical card grids,
left-edge accent stripes, everything centered at equal weight, bouncy-ease-everything,
particles-for-nothing, glow-on-everything. Facts first: never invent a price, stat,
quote or testimonial — every claim traces to the brief or a source in the project.
Motion on twos is a choice, not an accident.

## Motion grammar (mechanism catalog — pick, don't improvise)

From motion-video-kit's `motion-grammar.md` lineage: **entrances** (rise+fade, blur-in,
clip-reveal, scale-settle via spring), **holds** (Ken Burns drift, breathing float ±6px,
counter run, bar fill, highlight sweep), **exits** (blur-out, scale-down-fade — only at
scene ends or shader moments). Every visible element keeps moving after entrance; a
still element is a JPEG with a progress bar. Cursor paths follow human arcs; UI
re-creations use `agent-cursor`-style motion with presses on a spring (`M.presses`).

## Genre looks (each = board section patterns + reference anchors)

- **Launch film** (concept A lineage): problem → mechanism → proof → CTA; log/terminal
  or product-stage world; one hero moment max.
- **Keynote pastiche**: dark stage, one giant claim per scene, slow push-ins, reveal
  beats on the music grid; typography IS the design.
- **Vox-style explainer**: concept map building across scenes, constant gentle motion,
  annotated imagery, accent underline draws.
- **Milestone counter / stat scene**: count-up with tabular-nums, ease-the-value rule
  (see skills/create/dataviz), context line lands after the number settles.
- **UI micro-effects (16 named patterns)**: toggle, checkbox, slider, tab switch,
  pull-to-refresh, heart/like burst, progress, notification drop, ripple press, loader,
  toast, badge, avatar group, swipe reveal, dropdown, modal — each ≤0.5s, spring-softened.
- **3D title sequence**: three.js only in hero scenes; deterministic camera paths; projected
  overlays per motion-video-kit (`projected-overlays` pattern) — 3D rendered per frame,
  never wall-clocked.

## QA

Standard loop (check/lint → `astalene style <dir> lint` → draft → sheet → master →
probe) plus the Gauntlet for
anything commercial: builder ≠ judge — hand the render to the human cold (they have no stake in your framing)
against the board, verification ledger in the project. Three named problems minimum,
fixed, re-sheet, then deliver.
