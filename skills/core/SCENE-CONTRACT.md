---
name: astalene-scene-contract
description: >
  Frozen briefing document for any agent authoring ONE scene folder produced by
  `astalene compile`. Read with skills/core/SKILL.md and the backend pack in use.
---

# Scene contract — compiled-artifact discipline

`astalene compile` turns the approved board into `scenes/<id>/` folders with a
scaffold `index.html`, `sections-manifest.json` (section text/intent/motion/refs,
verbatim from `board.json`, plus `board_sha256` and fps) and IR `scenes[]`. The
scaffold is a starting point, NOT finished art. These rules are the frozen brief
for whoever authors a scene (the functional-emotions per-scene subagent pattern).

1. **You own `scenes/<id>/` ONLY.** Never edit: other `scenes/`, `timeline.json`,
   `board.json`, `cues.json`, or `index.html` at root. Compile merges IR scenes
   by id; it owns only `page/path/duration/reason/transition`. Agent-authored
   content inside your folder survives a recompile (without `--force`).
2. **Your page is a pure function of t** (seek contract) or a lint-clean
   hyperframes composition. No `Math.random` / `Date` / `performance.now`
   outside `@astalene-allow-wallclock` preview guards. The determinism prover
   (`astalene check`) and backend lint are the gates, not your judgment.
3. **Your scene MUST end exactly at its board out-time** (`sections-manifest.json`
   out × fps). No tail drift: the last frame state equals the settled state.
4. **Read your inputs from `sections-manifest.json`** (text, intent, motion,
   refs). Do not invent facts; refs point at ledgered generated assets. A new
   claim traces to the brief or a project source, never to memory.
5. **Shared bugs (motion-kit, fonts, vendored assets): REPORT, do not fix in your
   folder.** Shared files belong to the platform maintainer; editing them breaks
   every other scene's pin.
6. **Deliverables per scene:** `scenes/<id>/index.html` +
   `out/scenes/<id>.mp4` + `out/scenes/<id>.sheet.jpg` (via `scene-build`).
   `scene-build` refuses a stale manifest: if `board.json` changed, recompile.
7. **Your scene sheet is reviewed before the combined look packet.** A rework
   verdict on your scene re-runs only your scene (`--range` semantics), not the
   whole film.

`astalene compile` lints folder ownership mechanically: scene pages MUST NOT
reference `../` outside their folder (only `../vendor/` is allowed) or absolute
paths (`src="/`, `href="/`, `file://`) — violations are `compile.ownership`
errors. Path-escape detection is a static scan; symlinks and runtime-computed
paths are a documented false-negative (same precision policy as `style lint`).

## Loop

```
board approved -> astalene compile <dir> -> author scenes/<id>/index.html
  -> astalene check / astalene lint -> scene-build -> per-scene sheet review
  -> combined look packet -> fresh critic -> verdict -> approve
```
