---
name: astalene-explainer
description: >
  Narrated explainer pipeline: script → local TTS → word timings → composition cues →
  subtitles → QA (speech-vs-script). Patterns adapted from explainroo (MIT); machinery
  uses local tools only (ComfyUI audio TTS or kokoro/piper; video-agent-kit transcribe).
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
→ TTS per scene (local: ComfyUI audio workflow or kokoro-onnx/piper)
→ word timings (transcribe the TTS output: video-agent-kit transcribe, word-level JSON)
→ cues (words → composition animation times: text reveals land on their word's start)
→ render (any backend; scene durations = audio durations, never the reverse)
→ subtitles (SRT from the same word timings; ≤17 cps)
→ QA: speech-vs-script + readability + silence + black-frame checks
```

**Audio drives picture, always** (explainroo's core rule): scene durations come from the
TTS files; the board's in/out get adjusted to the measured audio before composition.

## Word-timing bridge (the machinery)

1. TTS output per scene: `audio/vo-<scene>.wav` + script line in IR `audio.vo`
2. `transcribe` (video-agent-kit, word-level) → `audio/vo-<scene>.words.json`
3. Cue mapping in the composition: word index → reveal time. hyperframes: a `tl.set`
   stagger whose per-char delay = (word.start[i] − sceneStart)/charsInWord; seek: a
   `M.step` timeline built from word starts.
4. Drift rule: re-transcribe after ANY TTS re-render; timings are per-render artifacts.

## QA (explainroo's check/verify, ported)

- **speech-vs-script**: transcript of the render's audio must match script.md (edit
  distance per scene; >2% drift = fail — usually stale TTS)
- silence gaps > 0.8s inside a scene = fail (padding, not pacing)
- black/near-black frames inside scenes = fail
- small-text check: no display text under the platform minimum in any sheet frame
- loudness: −14 LUFS master (probe verifies)

## Voice rules

One voice id per character across the whole project (ledger it in IR `variables.voices`).
Local TTS quality ceiling is real — if a script needs expressive reads, split narration
into shorter lines and vary punctuation, don't reach for cloud.
