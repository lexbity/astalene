# astalene — contributor notes (for agents working ON the platform)

The platform: local-first video creation, human-gated, agent-operated. Start at
`PROCESS.md` (the bird's-eye map) and `skills/core/SKILL.md` (the doctrine). The v0.4
engineering spec lives in `devdocs/`.

## Layout

- `bin/astalene.mjs` — the dispatcher (thin: routes to engine scripts, owns concat + QC wiring)
- `engine/` — one script per concern (seek-render, gates, probe, comfy, init, setup, workspace, ...)
- `config/env-doctor.mjs` — the dependency graph (check ids + statuses + per-distro fixes; `--json` is the machine contract consumed by CI, setup and the desktop manager)
- `docs/upgrades/` — tracked release/upgrade records + fixture sha256 baselines; `devdocs/` is gitignored local working state (the spec draft and honesty notes live there, never files a clean clone needs)
- `schemas/timeline.schema.json` — the IR (v0.3, additive changes only)
- `skills/` — agent doctrine (core, backends/*, create/*); SKILL.md frontmatter names are `astalene-*`
- `examples/fixture*` — CI fixtures; `probes/` — verified capability notes (filmcraft MCP)
- `projects/` — local working state (lint-ignored, never shipped)

## Dev loop

```
npm i && npm test && npm run lint        # node:test under engine/test/, eslint bug-class rules only
node bin/astalene.mjs doctor --json  # the contract; keep green
```

## Conventions

- House style is dense and hand-formatted — no prettier, no stylistic lint. Match the
  surrounding code; comments explain WHY, terse.
- `engine/test/` tests spawn the real CLI (front door), use `node:test` + `assert/strict`,
  and stay pure where the lint-test CI lane runs (no ffmpeg/network assumptions).
- New engine commands get: a dispatcher case, a header comment line, a test, and a
  PROCESS.md command-surface entry — all four or none.
- System-layer fixes are always advisory (doctor prints, the human runs); only node/python
  layers may be automated (`engine/setup.mjs`). Never sudo from a script.
- The doctor's JSON shape is a contract: additive fields only, never rename an id.
- The platform teaches while it gates: the option space lives in `docs/CRAFT.md`,
  craft jargon decodes in `docs/GLOSSARY.md`, and agents present that surface at the
  brief when the human doesn't know the options. Teach by presenting, never judge taste.
