---
name: astalene-soundcraft
description: >
  Soundcraft backend doctrine: the local music/audio DAW driven over MCP
  (sessions, audio import, mixing, bounce). Use for the cue-mix stage when a
  project's audio needs real DAW work beyond synth-music.py/mix-audio.py - music
  edits, SFX passes against the cue sheet, stems. Read with skills/core and
  skills/create/music-direction.
---

# astalene × soundcraft (the audio DAW)

soundcraft is to audio what filmcraft is to video: a local app driven entirely
over MCP, wired per workspace by `astalene workspace` (server name
`soundcraft`; discovery `AST_SOUNDCRAFT_CMD`, e.g. `soundcraft-cli mcp`).
The engine remains the loudness authority - everything a soundcraft session
produces still masters through `engine/mix-audio.py` two-pass loudnorm to
−14 LUFS / TP −1.5, and the master probe verifies ±1 LU.

## Doctrine (the platform's audio rules do not change)

- **The cue sheet is the spec.** cues.json (from board.xlsx#sound) is what the
  session works from: bed at t, SFX at resolved frames, music events on the
  grid. A soundcraft pass that ignores the cue list is out of process.
- **Determinism where it counts.** Prefer session operations that re-render
  identically (fixed edits, no live-recorded takes mid-film); record what is
  non-deterministic in the ledger note. Generated audio (ComfyUI) stays
  seed-pinned; imported audio is content, not generation.
- **Masters stay in the pipeline.** Bounce stems/mixes OUT of soundcraft to
  `audio/` in the project, then run mix-audio.py + probe like any other audio.
  Never treat a DAW bounce as the delivered master by itself.
- **Verify like media.** Anything bounced goes through the same probe/loudness
  checks (review-video.mjs measures the film; cues verify checks offsets).

## Session playbook (verify against the live surface first)

Probe the running server's command list before scripting (`list_commands` /
`parity`), then the shape is: `new_session` / `open_session` → `import_audio`
(project audio/, SFX assets, generated stems) → session edits (track ops,
`execute`/`batch` for scripted changes, `key`/`click`/`ui_set` only for UI
features without a command) → `bounce_mix` (per-stem or full mix to `audio/`)
→ `save_session` (keep the session file in the project for reproducibility)
→ hand the bounce to the engine mix path.

## Pipeline placement

```
board GATE ✓ (audio_intent + cue sheet approved)
  → synth-music.py / ComfyUI audio (seed-pinned) - the DEFAULT bed path
  → soundcraft (OPTIONAL, when the cue sheet needs real edits: trims, rides,
    stems) → bounce to audio/ → mix-audio.py two-pass → probe
look GATE ✓ → master mux (filmcraft path unchanged)
```

When in doubt, skip soundcraft: synth-music + mix-audio is the proven floor.
Use the DAW when the cue sheet names edits a renderer cannot express.
