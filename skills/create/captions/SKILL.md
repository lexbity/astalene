---
name: astalene-captions
description: >
  Caption craft doctrine: reading speed, line limits, timing floors, safe zones,
  split quality, glyph safety, burn-vs-sidecar decisions. Applies to EVERY film
  with spoken words or on-screen speech. Read with skills/core; mechanics live in
  skills/backends/filmcraft (captions.import/export, sequence.transcribe).
---

# astalene captions

Captions are a design surface with measurable rules, not a checkbox. Bad captions
(read too fast, over the face, broken glyphs) read as amateur before a single cut is
judged.

## The numbers (the floors that hold)

| rule | value | why |
|---|---|---|
| chars per line | ≤ 42 | older/broadcast standard; wider lines jump |
| lines per cue | ≤ 2 | 3+ lines can't be read in time |
| reading speed | ≤ 17 cps (register default) | adult social ~20 max; kids/slow-register ≤ 12; explainers 15–17 |
| min on-screen | 0.833 s | below this it flashes |
| max on-screen | 7 s | a cue held forever stops being read |
| gap between cues | ≥ 2 frames | cues must not butt-splice visually |

Reading speed counts GRAPHEMES, not code points — Devanagari and other composed
scripts overcount by code point and falsely fail. cps = chars / (end − start) per cue.

## Timing from word timings (the astalene way)

Cues are built FROM the same word timings that drive cues.json (`audio/<scene>.words.json`
— one timing source, never two). A cue enters when its first word starts (0–1 frame
lead), exits when its last word ends. If a cue violates the floors, fix the SPLIT, not
the timing: rebalance words across cues until every cue fits. Captions lag their audio
by more than ~0.2 s reads as dubbing.

## Split quality (where lines break)

Break at punctuation first, clause boundaries second. Never split: article + noun
("the | thing"), a name from its title, a number from its unit ("$10 | k"). Prefer
balanced line lengths (second line ≤ 25% longer than the first). **Test**: read each
cue's two lines in order — no cue should force re-reading the first line.

## Placement (safe zones)

Bottom-centered by default, inside the platform's UI insets (9:16: above the caption
UI shelf and CTA zone; 16:9: inside action-safe). Never over a face — check the
contact sheets against the face track when one exists; raise the block, don't shrink
type. Captions never fight on-screen display text: if the scene has text, captions
move or the scene re-times.

## Glyphs and fonts

Verify the skin's font stack covers the script BEFORE rendering (a missing glyph is a
tofu box on the sheet). Check one sheet frame per language; mixed-script projects
need the check per script. Emoji in captions = font roulette: keep captions plain.

## Burn vs sidecar (the delivery decision)

- Sidecar (SRT/VTT) is the default — platforms re-style it, viewers control it,
  and the assemble plan imports `finish/captions.srt` into the filmcraft project
  automatically.
- Burn ONLY for platforms that mute-autoplay their feeds, and only when the film
  has no better visual hook — burned captions are part of the LOOK, so they go
  through the same gate as everything else.
- SDH (deaf/HoH): add speaker labels + non-speech `[sound]`/`[music]` annotations
  when the brief names accessibility; SDH is a variant, not a replacement for the
  clean sidecar.

## QA (the loop)

`cues check` (if captions ride the cue system) → contact sheets: two lines, inside
safe zone, not over the face, no tofu → recompute cps per cue on the FINAL timings
(timings drift after re-renders; a cue that passed at draft can fail at master) →
human reads a sample with the sound OFF. Instruments flag; the eye decides.
