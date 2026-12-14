---
name: astalene-sound-design
description: >
  Sound-design craft doctrine: physicality→sound selection rules, semiotics
  (sounds the audience already hears in their head), and designed silence.
  Distilled from public sound-design craft breakdowns (MKBHD editing-team
  method) and claude-video-editing-skills (MIT). Read with skills/core,
  skills/create/music-direction and skills/backends/soundcraft.
---

# astalene sound design

Sound is decided at the board (the cue sheet), placed against measured moments, and
verified acoustically. Three disciplines: pick by physicality, pick by meaning, never
leave true silence.

## 1. Sound design is pre-production, not a bolt-on

Every cue lives in board.xlsx#sound (`t, kind, event, spec, sync_to`) → cues.json →
resolved integer frames. A sound that starts "because it felt right" mid-assembly with
no cue row is out of process. **Test**: every audible event in the master traces to a
cue row whose `sync_to` names a measured moment.

## 2. Physicality → sound (how to choose the SFX)

The picture dictates the physics of the sound:

| on-screen fact | sound consequence |
|---|---|
| size/mass | big = low pitch, slow attack, audible weight; small = high, fast |
| material | what it appears to be made of (metal rings, cloth thuds, air whooshes) |
| speed + easing | eased moves → swells/whooshes that build; constant/hard stops → impacts that start and stop |
| contact | what it only touches is what it sounds like (no actuator → air is the actor) |

**Test**: mute the master, watch the biggest on-screen move, then play audio only —
the move's sound should let you guess its size and easing blind.

## 3. Semiotics — sounds that mean something

There is a sound the audience already carries in their head for famous actions (the
wand-draw sound, the camera-focus beep, the interface tick). Use it: it lands
emotionally and no one questions it. Pick the variant the audience's cultural memory
expects, not the objectively more accurate foley. The goal of sound design is
invisibility — you did your job well when no one notices it. **Test**: could a viewer
name the "famous" sound you used? If you invented a new one for a familiar action,
justify it or switch.

## 4. Designed silence (no digital silence, ever)

True digital silence reads as broken — real rooms never stop sounding. Three fills:

- **Room tone** under dialogue gaps and edit joins.
- **Ambience beds** (`kind: ambience` cues) that run CONTINUOUSLY under a scene —
  believability comes from the background that "wasn't there" (the birds that make the
  aerial shot real).
- **Reverb tails** carrying a music exit — the space keeps sounding after the song
  stops; the tail tells the ear the world is still there.

**Test**: `review-video.mjs` emits `sync.silence` on true-silence holes — a clean run
with zero holes is the floor, not the goal. The goal is holes filled so well the
audience never thinks about sound at all.

## 5. Levels and density (the floors that hold)

Ambience −18 to −24 LUFS under the mix · SFX peaks ≤ −8 dBTP · music under dialogue
18–24 LU below DX · master −14 LUFS / TP −1.5 via mix-audio.py (±1 LU verified).
One sound per idea; most of the film dry. If everything is emphasised, nothing is.

Density by genre (SFX per minute, from the measured editing corpus —
`skills/teach/references/editing/picture-editing.md` §8): none for documentary/ASMR/
e-learning · low 3–6 for long-form · medium 10–15 for reels · high 20+ for gaming/kids/
trailers. Every effect is motivated by on-screen motion — no decorative whooshes.
Bass under 100 Hz stays mono; a thump that only lives under ~200 Hz vanishes on a phone
speaker (add harmonics instead of level — `skills/teach/references/delivery/mix-and-loudness.md`).

## 6. Where each sound comes from (in order of preference)

1. `assets/sfx/` — 109 CC0 effects, manifest + credits kept (license rule enforced by
   cues check).
2. ComfyUI audio (`audio-sfx` templates: impact/whoosh/ambience bed) — seed-pinned,
   prompt derived from the cue spec, never a template default prompt.
3. soundcraft session work (placement, rides, stems) — see the backend skill.

## 7. QA (the sound loop)

`cues verify` (acoustic onsets vs master, bound by master hash) → `review-video.mjs`
sync.* (cut/onset alignment, loudness, silence holes) → probe.mjs (−14 ±1) → human
plays the master with headphones. Instruments are findings; the ear is the judge.
