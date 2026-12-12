---
name: astalene-explainer
description: >
  Narrated explainer pipeline: real voice recordings → local speech-to-text →
  word timings → composition cues → subtitles → QA (speech-vs-script). Patterns
  adapted from explainroo (MIT); transcription ported from agent-video-toolkit
  (MIT, local whisper). The platform has no TTS: narration is a human recording.
  Read with skills/core.
---

# astalene explainer genre

**IR default:** `audio.sync.grid: word` (from `astalene new --genre explainer`,
`config/genre-defaults.json`). Word timings are the declared substrate — never
measure this genre against a beat grid. `review-video`/`cues verify` use the
declared grid; a missing transcript is `sync.words-missing`, not a global fallback.
The pack rubric lives in `EVALS.md` and flows into gate checklists (`kind: rubric`).

## Pipeline

```
script.md (approved at board gate, read-aloud prose, ~150 wpm)
→ RECORD the narration per scene (human performance → audio/<scene>.wav)
→ word timings (local STT: engine/transcribe.py → audio/<scene>.words.json)
→ cues (words → composition animation times: text reveals land on their word's start)
→ render (any backend; scene durations = audio durations, never the reverse)
→ subtitles (SRT from the same word timings: transcribe.py --srt; ≤17 cps)
→ QA: speech-vs-script + silence + black-frame + small-text checks
```

**Audio drives picture, always** (explainroo's core rule): scene durations come from
the recordings; the board's in/out get adjusted to the measured audio before composition.

## Record, don't synthesize

The platform has no TTS and none is wanted: a real voice carries a film the way a
real face does — audiences hear a synthesized narrator the way they see a stock-photo
smile. Recording floors (capture rules from sound-design): mic close and pointed at
the mouth, quiet room, −20 dBFS average / −12 dB peaks, low-cut on. Direct the read:
short lines, varied punctuation, emphasis marked in script.md — better direction
beats more takes.

## Word-timing bridge (the machinery)

1. Recording per scene: `audio/<scene>.wav`; the script line referenced in IR `audio.vo`
2. `python3 engine/transcribe.py audio/<scene>.wav` → `audio/<scene>.words.json`
   (local whisper, word-level timestamps; ported from agent-video-toolkit, MIT) —
   or transcribe in filmcraft (`sequence.transcribe`) and export the words
3. Cue mapping in the composition: word index → reveal time. hyperframes: a `tl.set`
   stagger whose per-char delay = (word.start[i] − sceneStart)/charsInWord; seek: a
   `M.step` timeline built from word starts.
4. Drift rule: re-transcribe after ANY re-record; timings are per-take artifacts.

## QA (explainroo's check/verify, ported)

- **speech-vs-script**: `python3 engine/transcribe.py audio/<scene>.wav --script script.md`
  per scene (token edit distance; >2% drift = fail — usually a stale words.json after
  a re-record)
- silence gaps > 0.8 s inside a scene = fail (padding, not pacing). Note:
  review-video's `sync.silence` flags DIGITAL-silence holes (≥1.5 s, −50 dB) — the
  0.8 s speech-gap check is this one, judged on the waveform strip + sheets
- black/near-black frames inside scenes = fail (contact sheet)
- small-text check: no display text under the platform minimum in any sheet frame
- loudness: −14 LUFS master (probe verifies ±1)

## Take direction (voice rules, without synthesis)

One narrator across the whole project (ledger it in IR `variables.voices`). Keep
every selected take — the ledger pins them; a retake replaces a line, not the mood.
If a line keeps failing, fix the LINE (shorter, re-worded), not the reader. Word
timings feed `M.track` cues so text lands on words.
