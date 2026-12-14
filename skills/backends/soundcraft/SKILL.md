---
name: astalene-soundcraft
description: >
  Soundcraft backend doctrine: the local music/audio DAW driven over MCP
  (sessions, tracks/busses, automation, bounce). Use for the cue-mix stage
  when a project's audio needs real DAW work beyond synth-music.py/mix-audio.py
  - music edits, SFX + ambience passes against the cue sheet, stems, fader
  rides. Read with skills/core, skills/create/music-direction and
  skills/create/sound-design.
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

## Session layout (the convention)

48 kHz / 24-bit stereo session. Three stem groups, one aux bus per stem,
everything routed through one master:

- **DX** - dialogue/VO. The mix is dialogue-forward: DX is balanced to
  conversational level FIRST; music and FX are mixed under it, never over.
- **MX** - music bed(s): synth-music.py output, ComfyUI beds, licensed imports.
- **FX** - SFX + ambience from the cue sheet (`kind: sfx` and `kind: ambience`).

Name tracks after the cue they carry where one maps 1:1 (`sfx-act-turn`,
`amb-rural`) so `cues verify` results trace back to the sheet.

## The passes (run in this order)

1. **Dialogue pass.** Import VO/takes onto DX; clean joins (strip silence,
   short fades); ride to conversational level. No master-bus processing yet.
2. **SFX + ambience pass.** Work FROM cues.json resolved frames (integer
   frames, idempotent by input hash): every `sfx` cue lands at its resolved t;
   every `ambience` cue is a continuous bed under the scene, not a one-shot.
   Physicality picks the sound: on-screen size sets pitch and mass (big = low,
   slow attack); easing sets the envelope (eased moves take swells/whooshes,
   hard stops take impacts). Semiotics picks the variant: use the sound the
   audience already hears in their head - the goal is that no one notices the
   sound design (details: `skills/create/sound-design`).
3. **Music + rides pass.** Bed under dialogue; duck with fader-automation
   rides drawn at word boundaries (`audio/<scene>.words.json`), not static
   volume chops. Music carries transitions: let it run through scene changes
   or hand the exit to a reverb tail - never digital silence (see
   sound-design: designed silence is filled).
4. **Bounce.** Per-stem + full mix OUT to the project, 24-bit:
   `audio/stems.dx.wav`, `audio/stems.mx.wav`, `audio/stems.fx.wav`, full mix
   `audio/mix.wav`. Then mix-audio.py masters to −14 LUFS / TP −1.5 and probe
   verifies ±1 LU. Save the session file into the project for reproducibility.

## Loudness practice (why dialogue-forward matters)

mix-audio.py measures the FULL programme (EBU R128 integrated), not
dialogue-gated. A mix where music/SFX swamp dialogue hits the integrated
number while the words disappear. Balance DX first, MX/FX under it, and the
−14 integrated target lands with intelligible dialogue. Levels that hold:
ambience −18 to −24 LUFS under the mix, SFX peaks ≤ −8 dBTP (music-direction
table), music under dialogue 18–24 LU below DX.

The measured floor behind the ride: the audience needs DX ≥ 10 LU over music
while it speaks (15 over ambience; non-experts prefer ~4 LU more — Torcoli et
al., JAES 2019, cited in `skills/teach/references/delivery/mix-and-loudness.md`).
The ride depth is only the means; the margin is the goal. Two cheap wins: keep
bass under 100 Hz mono (phone speakers lose it anyway), and carve 1–4 kHz a few
dB on the music while DX plays rather than ducking the whole track further.
Depth: `skills/teach/references/delivery/mix-and-loudness.md`.

## Session playbook (verify against the live surface first)

Probe the running server's command list before scripting (`list_commands` /
`parity`), then the shape is: `new_session` / `open_session` (48 kHz / 24-bit)
→ `import_audio` (project audio/, SFX assets, generated stems) → session edits
(track ops, automation lanes for rides, `execute`/`batch` for scripted changes,
`key`/`click`/`ui_set` only for UI features without a command) → `bounce_mix`
(stems + full mix to `audio/`) → `save_session` (keep the session in the
project) → hand the bounce to the engine mix path.

## Pipeline placement

```
board GATE ✓ (audio_intent + cue sheet approved)
  → synth-music.py / ComfyUI audio (seed-pinned) - the DEFAULT bed path
  → soundcraft (OPTIONAL, when the cue sheet needs real edits: trims, rides,
    SFX placement, stems) → bounce to audio/ → mix-audio.py two-pass → probe
look GATE ✓ → master mux (filmcraft path unchanged)
```

When in doubt, skip soundcraft: synth-music + mix-audio is the proven floor.
Use the DAW when the cue sheet names edits a renderer cannot express.
