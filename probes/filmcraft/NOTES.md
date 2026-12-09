# Filmcraft assembler probe (Phase 0)

Verified live against the local filmcraft app on 2026-12-08, using
`examples/fixture/filmcraft-media/` (shotA.mp4, shotB.mp4, the fixture render, probe.srt).

## Result: the IR → filmcraft path works end-to-end

| Step | Command | Notes |
|---|---|---|
| Import media | `media_import {paths}` | MP4/MOV, WAV/MP3/FLAC/AIFF/Ogg, PNG/JPEG, image sequences |
| Build sequence | `file.newSequence {fromItems:[ids]}` | Concatenates in order onto V1 with **linked audio** on A1; settings: 1920x1080@30, Rec.709 working space, ProRes 422 preview codec |
| Captions | `captions.import {path}` | SRT/VTT/TTML/DFXP/SCC; creates a caption track attached to the sequence |
| Save | `file.saveAs {path}` | Writes the filmcraft project file (probe: 10 KB) |
| Verify | `render_preview {seconds}` | Correct frame at t=4s (shotB) with caption rendered |

## Other confirmed capabilities (from command_list)

- `transcript.set`: word-level transcript onto an item (our whisper output maps directly)
- `script.importText`, `lut.import`, `file.importAaf` (AAF ingest)
- `sequence.addEdit`, `sequence.applyVideoTransition` (cross dissolve etc.), `sequence.setWorkArea`
- Export interchange: `file.exportInterchange format=edl|xml|fcpxml|otio|aaf|omf`
  (commands enable once a sequence exists)
- Export media: `file.exportMedia` — h264/hevc/prores/dnxhr/exr..., `loudnessLufs` target,
  caption burn-in or sidecar srt/vtt, alpha, export queue
- Motion graphics templates: `graphics.template.export` (AE-style .mogrt equivalent)

## Assembler design (engine/filmcraft-assemble.mjs, next phase)

1. IR `outputs[]` entry `{"kind":"filmcraft","path":"out/project.fcproj"}`
2. Per-scene intermediates rendered by seek-render (mp4, or ProRes 4444 for alpha layers)
3. `media_import` all intermediates + mix + captions
4. `newSequence fromItems` for the spine; captions.import; markers from gate ledger
5. `file.saveAs` → the filmcraft project artifact
6. (optional) `exportInterchange otio` for a round-trip check against the IR

## Caveats found

- `file.newSequence fromItems` places whole items; trimming/reframing needs the
  clip-level commands (probe scope was end-to-end assembly only)
- Sequence default sample rate is 44100 (set 48000 explicitly for our audio doctrine)
- Caption track preview renders burned-in in `render_preview`; export-side burn-in is
  controlled by `exportMedia burnCaptions`
