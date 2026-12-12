---
name: astalene-music-direction
description: >
  Scoring direction for films: translating board moods into concrete music decisions
  (mode/key, tempo, progression, cadence, form, groove) that feed synth-music.py
  parameters or ComfyUI audio prompts (ACE-Step music, Stable Audio SFX). Includes a
  full reference library ported from the Music Composition Agent Skill (CC BY 4.0).
  Read with skills/core; consult references on demand per the router below.
---

# astalene music direction

Music is decided at board stage (the beat map names BPM + mood per section), before any
audio is synthesized or generated. This skill turns mood words into concrete parameters,
with a reference library for depth.

## Mood → musical parameters (quick table — the references go deeper)

| mood word | mode/key feel | tempo | texture |
|---|---|---|---|
| confident, driving | major, or minor with strong IV/V | 110–130 BPM | pulse bass + kick (`pulse`) |
| calm, hopeful | major with 7ths / lydian color | 80–100 BPM | soft pad (`pad`) |
| tense, uneasy | minor, tritone color | 90–120 BPM | sparse pulse + risers |
| melancholy | natural minor, descending bass | 70–90 BPM | pad + slow arpeggio |
| epic, awe | aeolian/dorian, wide voicings | 100–120 BPM | pad + low pulse + impacts |
| ambient, meditative | modal drone, no cadences | any (slow) | pure pad (`ambient`) |

Trade-off framing: a technique is an option, not a commandment — minor-with-strong-V
reads "determined", pure aeolian reads "sad". Name the chosen sound in the board's
audio_intent.

## The beat grid (non-negotiable math)

One beat = `fps·60/BPM` frames — must be a whole number or cuts drift off the grid:
30fps → 90/120/180 BPM; 60fps → 60/120. Cuts and SFX land ON beats (verify with
`engine/onsets.py` on the rendered bed).

## Feeding the engines

- **synth-music.py** (deterministic, offline): `--key Am --bpm 120 --style pulse --bars 8`
  — built-in i–VI–III–VII loop; pick key+mode via the table, BPM via the grid, SFX via
  `--sfx "t:pop"` at measured onsets.
- **ComfyUI audio** (ACE-Step music, Stable Audio SFX — templates under
  `assets/comfyui-templates/audio/`): IR `generation.items[]` prompts carry style + mood +
  instrumentation tags; seed-pinned like every generation; beds master through
  `mix-audio.py` like everything else.

## SFX doctrine

Pops/impacts at type-on moments AND at detected bed onsets — they should coincide
(`engine/onsets.py`). Risers end exactly at hard cuts or hero reveals. Ambience sits
−18 to −24 LUFS under the mix; effects peak ≤ −8 dBTP. Master: −14 LUFS.

## Music usage doctrine (selection, transitions, running dry)

Choosing and placing music is a different craft from composing it. The rules that
decide whether a bed helps or hurts:

- **The conveyance rule**: music must carry something the picture does not already
  say — subtext, tone, expectation. A cue that duplicates the on-screen mood is
  noise with a melody. Before adding music, name what it conveys that the visuals
  don't; if you can't, run dry.
- **Transitional music is a segue, not a bed**: short (≤ 20–30 s), placed to tell
  the brain a switch is coming — chapter changes, act turns, topic shifts. It
  provides context and momentum, then gets out of the way.
- **When to run dry**: dense dialogue and information-heavy stretches (a constant
  bed makes honest content feel like an ad); after a hard emotional beat (let the
  room tone hold it — sound-design's designed silence); before a drop (the silence
  IS the build-up). Dry sections make the next cue land harder.
- **Music-led genres are the exception**: weddings, travel, montage, music video —
  there the music IS the structure (cuts on beats and phrases, `audio.sync: beat`).
  The conveyance rule still applies: the track must say what the footage can't.
- **End on resolution**: a bed ends on a resolved bar, never mid-phrase —
  `music_fit.py` bar-editing and the button ending exist for exactly this;
  soundcraft rides handle it when the cut demands it.
- **Audience memory beats taste**: pick the track your VIEWER already resonates
  with (the style they hear in their head for this genre), not the one you
  personally like — same semiotics rule as sound-design.

## The cue list — sound design is pre-production 

Sound design and music are specified AT THE BOARD, synced to the footage — never a
template default bolted on at the end. The editing principles this encodes : SFX synced to on-screen actions and transitions make cuts feel
tactile; cuts land on the beat; music swells are timed to visual reveals; text/word
reveals land on musical events.

The board's **sound sheet** (columns `t, kind, event, spec, sync_to`) is that spec:

```
t      kind      event              spec                              sync_to
0      music     bed starts         aeolian ambient pads, 90bpm       film start
3.04   sfx       act turn           wave wash, distant                J-cut before s2
12     sfx       act turn           wave wash, brighter               onset 11.96
12.4   music     word reveal        pad swell                         s3 words land on grid
17     music     final chord        resolve, bright                   s4 end card
```

Rules:
- **Every sync target must be a measured moment**: act turns, word-reveal times from the
  compositions, or detected bed onsets (`engine/onsets.py`) — never round numbers guessed
  from memory.
- Music generation prompts are DERIVED from the cue list (mood + instrumentation + bpm
  tags for ACE-Step via `overrides`), not from template defaults. Duration = film length.
- **Verify the applied prompt**: after queue, check the running/pending graph's text
  values match the item prompt (the demo-prompt trap hit this project twice).
- Word reveals sync by construction: composition word times are known (`tl` positions);
  place musical events at those times, or shift the words to the grid.

## Reference library (CC BY 4.0 — read on demand, don't load all at once)

| file | consult when |
|---|---|
| `references/film-tv-scoring.md` | ALWAYS for scored films — scoring craft per media genre |
| `references/progressions-catalog.md` | choosing the progression per mood/arc |
| `references/modes-cheatsheet.md` | mode ↔ emotional color mapping |
| `references/cadence-reference.md` | section endings, "arrival" moments |
| `references/form-templates.md` | structuring a 15–60s cue (sections, development) |
| `references/groove-and-feel.md` | tempo/feel decisions, swing, push-pull |
| `references/modal-harmony.md` | modal color beyond major/minor |
| `references/energy-and-dynamics.md` | intensity arcs across acts |
| `references/pre-production-decisions.md` | the decisions to lock BEFORE generating |
| `references/arrangement-for-mix.md` | instrumentation that survives a −14 LUFS mix without frequency fights with VO |

Per-genre style files (electronic, classical, hip-hop, game music, …) remain in the
source repo (`repo-review/music-composition-main/references/genres/`) — consult locally
when a brief names a genre.

## Attribution

Reference library copied from the **Music Composition Agent Skill**
(`repo-review/music-composition-main`), licensed **CC BY 4.0** by SJY051 and contributors;
files carry source headers. Scoring workflow adaptation for astalene by this project.
