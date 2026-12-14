---
name: astalene-filmcraft-editing
description: >
  Edit-genre doctrine for cutting existing footage in filmcraft (the local NLE).
  Editorial rules ported from claude-video-editing-skills (MIT); commands mapped to
  filmcraft's Premiere-class surface. Use for the assembly backend and any
  footage-cutting project. Read with skills/core.
---

# astalene × filmcraft editing (filmcraft as the NLE)

filmcraft is a Premiere-class NLE driven entirely over MCP. Everything Premiere's editing
model offers maps 1:1: source monitor ≈ `sourceItem` (doc_inspect), program monitor ≈
`render_preview`, razor ≈ `sequence.addEdit`, ripple trim ≈ `trim` modes, Essential Sound ≈
`essentialSound.*`, Lumetri ≈ `lut.*`/`lumetri.*`, Media Browser ≈ `mediaBrowser.import`,
Export ≈ `file.exportMedia` (with `loudnessLufs` + caption burn-in), Exchange ≈
`file.exportInterchange` (edl/xml/fcpxml/otio/aaf/omf).

## Editorial doctrine (ported from claude-video-editing-skills, MIT)

- **Plan before you touch the timeline.** The edit plan lives in the project spreadsheet
  (board.xlsx sheet "edit": asset, in, out, transition, note) → board-import → scenes[].
  Never improvise cuts mid-render.
- **Retention craft (short-form)**: average shot length 1.5–3s; hook in the first 1.5s;
  alternate shot sizes (punch-in alternation: wide → close → wide) so consecutive shots
  differ in scale; captions ≤17 characters/second of speech.
- **Structure beats duration**: cut on motion or beat, never mid-gesture; the last
  readable element finishes entering before the cut lands.
- **Split edits and placement (numbers)**: J-cut = next shot's audio leads its picture;
  L-cut = audio carries over the next picture. Dialogue split edits 4–12 frames; scene
  sound bridges 1–2 s. Cut when the thought completes (1–2 frames before the blink),
  audio joins in energy valleys (never mid-word); keep 0.10–0.15 s of breath before a
  word and 0.05–0.08 s of decay after it. Cover jump cuts with B-roll ±0.5–1 s, a second
  angle, or a ≥1.2× punch-in. A dialogue scene of only straight cuts is the "Dragnet"
  tell. Depth: `skills/teach/references/editing/picture-editing.md`.
- **QC is a checklist, not a vibe**: flash frames (single-frame anomalies at cuts), safe
  zones (title/action margins per platform), glyph coverage (captions fit + readable),
  loudness (−14 LUFS). filmcraft helps: `sequence.duplicateFrames`, `sequence.throughEdits`,
  `markers` + `markers.exportCsv`, and our probe.mjs on the export.

## Command playbook (verified against filmcraft command surface)

### Ingest
`media_import {paths}` (MP4/MOV, WAV/MP3/FLAC, PNG/JPEG, image sequences) ·
`sequence.transcribe {track, language, diarize}` or `transcript.set {item, words[]}` (our
whisper output maps straight in) · `captions.import {path}` (SRT/VTT/TTML/SCC) ·
`lut.import {path}` · `script.importText`.

### Rough cut
`file.newSequence {fromItems:[ids]}` (spine from ordered assets, linked audio) ·
`clip.automateToSequence {ordering, method: insert|overwrite}` (batch storyboarding from
bins/markers) · `source.overwrite {matchSequence}` (3-point editing from sourceItem) ·
`sequence.addEdit {time}` (razor at playhead) · `clip.createMulticam` (multicam source
sequences; `method: audio` syncs by waveform).

### Trimming (the craft layer)
`timeline.trim {clip, edge: in|out, mode: regular|ripple, deltaFrames}` — the workhorse ·
`trim.selectEditPoint {kind: trim|ripple|roll}` then `trim.nudge {frames}` (frame-by-frame
slipping) · `trim.ripplePrevious/Next` (Q/W: trim to playhead, ripple) ·
`trim.extendToPlayhead` (E) · `trim.backward/forward[Many]` (Alt+arrows) ·
dynamic trim: `trim.shuttle {direction, clock}` + `trim.shuttleStop` (roll while playing).
Rules: ripple changes downstream timing (re-check boundaries after every ripple);
regular trim leaves gaps — close them (`sequence.closeGap`) or plan the overlap.

### Transitions
Hard cuts are the default (~95% of professional cuts). Effects only at hero/energy/CTA
moments: `sequence.applyVideoTransition {effect, frames, align}` /
`applyAudioTransition {effect: constant_power}` / `trim.applyDefaultTransition {clips}`.
Minimum 0.3s; re-time after any ripple (`transition.time = boundary − duration/2`).

### Audio
Per-clip gain/pan effects land on A-clips (`sequence_inspect` shows effect params) ·
`sequence.normalizeMixTrack {db}` · `essentialSound.savePreset` for reusable mixes ·
music ducking: keyframed volume on the music clip under VO (or do the mix in
`synth-music.py`/`mix-audio.py` and keep the NLE mix simple). Masters: `mix-audio.py`
two-pass −14 LUFS.

### Color → Finishing (the order never changes)
Correct first, match second, look last — on the footage, never on captions/graphics.
1. **Working space**: `sequence.colorSettings {workingSpace: rec709|rec2100-pq|...}`.
   Our delivery contract is BT.709 in, BT.709 out — probe.mjs asserts the tag on exports.
   There is no engine-side colour management and none is needed: the NLE is the colour
   surface.
2. **Correct per clip** (exposure/WB via Lumetri params; `sequence_inspect` shows effect
   values), then **match shots** to a hero clip, comparing stills from `render_preview`.
3. **Look**: adopt a look from the library (`astalene look list|build|adopt` — the .cube
   lands inside the project with a pinned hash), apply with `lut.import {path}` on the
   clips it should tint. Intensity is baked at build time (`astalene look build
   --intensity`), not dialed in the NLE, so the look stays reproducible. Genre starting
   points: corporate/interview 0.4–0.6 intensity, social/brand 0.7–0.85, music video up
   to 1.0. `lumetri.exportCube` round-trips a hand-tuned grade back out.
4. **Verify the grade like every other change**: grab before/after stills at the same
   timestamps, probe the export (BT.709 tag + loudness), and take the look through the
   gate — a grade change after the look gate means re-render, re-sheet, re-approve.

### QC + review (the loop)
After every structural edit: `sequence_inspect` (durations/overlaps/gaps) →
`render_preview` at each cut boundary ±1 frame (both sides correct) → markers for review
notes (`markers.exportCsv` for handoff) → final: probe the export.

### Delivery
`file.exportMedia {format, preset, loudnessLufs: -14, burnCaptions, captionSidecar}` ·
export queue for batches (`export.queue.*`) · interchange for round-trip with other NLEs
(`file.exportInterchange format=edl|fcpxml|otio|aaf|omf`) · captions sidecar
(`captions.export` srt|vtt|scc|mcc|stl|ttml|dfxp).

## Pipeline fit

```
footage in → ingest + transcribe → edit plan (spreadsheet) → GATE board →
rough cut (fromItems/automate) → trim pass (ripple discipline) → transitions (sparing) →
audio mix (normalize + two-pass master) → color (LUT) → captions →
QC (boundaries + probe) → export (loudness-targeted) → GATE final
```

For programmatic assembly of already-rendered scenes, prefer the `assembly` backend concat
path (deterministic, faster). Use filmcraft editing when the cut needs human-scale
judgment: trims to gesture, audio rides, multicam, or the human wants to finish by hand.
