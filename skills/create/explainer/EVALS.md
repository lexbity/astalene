# EVALS — astalene explainer

## routing
### routes here
- narrated explainers with word-timed cues and subtitles
- "sync captions/animation to my recorded voiceover"
- "check my narration matches the script" (speech-vs-script)
### routes elsewhere
- beat-synced promo → motion-graphics
- human-scale trimming → filmcraft-editing
- synthesized narration → OUT OF PROCESS: the platform has no TTS (record real speech)
- music scoring choices → music-direction

### rubric
- [ ] speech matches script.md per scene: >2% edit distance = fail (usually a stale words.json - re-transcribe after the re-record)
- [ ] no silence gap > 0.8 s inside a scene
- [ ] no black/near-black frames inside scenes (check the contact sheet)
- [ ] no display text below the platform minimum size in any sheet frame
- [ ] master loudness is -14 LUFS / TP -1.5 (probe verifies)
- [ ] word timings re-transcribed after the last re-record (audio/*.words.json hash current)
