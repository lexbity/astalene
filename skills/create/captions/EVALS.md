# Eval — astalene-captions

## Routes here

- "add subtitles/captions to my film" / "the captions are unreadable"
- "caption safety zones / text over the face"
- "SDH / accessibility captions"

## Routes elsewhere

- Caption mechanics in the NLE (import/export/track ops) → `skills/backends/filmcraft`
- Word timings and cue sync → engine (`cues.mjs`, `edit resolve`) — machinery, not style
- On-screen display TEXT design (titles, kinetic type) → motion-graphics / animation-fundamentals

## rubric (captions)

- [ ] every cue ≤ 42 chars × 2 lines, built from the same word timings as cues.json
- [ ] per-cue reading speed within the register's cps ceiling (graphemes, not code points)
- [ ] cue durations inside 0.833–7 s with ≥ 2-frame gaps
- [ ] line breaks honor punctuation/clauses; no split names, numbers-units, or article+noun
- [ ] captions inside platform safe zones, never over a face (checked on contact sheets)
- [ ] fonts cover the script — no tofu in any sheet frame
- [ ] burn-vs-sidecar decision made per platform and taken through the gate when burned
