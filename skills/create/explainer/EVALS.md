# EVALS — astalene explainer

## routing
### routes here
- narrated explainers with word-timed cues and subtitles
### routes elsewhere
- beat-synced promo → motion-graphics
- human-scale trimming → filmcraft-editing

### rubric
- [ ] speech matches script.md per scene: >2% edit distance = fail (usually stale TTS - re-transcribe)
- [ ] no silence gap > 0.8 s inside a scene
- [ ] no black/near-black frames inside scenes (check the contact sheet)
- [ ] no display text below the platform minimum size in any sheet frame
- [ ] master loudness is -14 LUFS / TP -1.5 (probe verifies)
- [ ] word timings re-transcribed after the last TTS re-render (audio/*.words.json hash current)
