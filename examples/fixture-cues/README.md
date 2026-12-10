# fixture-cues (S3)

2-scene seek film (`index.html`, 0–2 hook / 2–4 light), v0.4 IR with a declared
`audio.sync.grid: beat` (120 bpm, ±2 frames) and `audio.cues_ref: cues.json`.
`board.xlsx` carries the `board` sheet (2 sections) and the `sound` sheet with four
cue rows exercising all four anchors:

| id | kind | anchor | expected resolution |
|---|---|---|---|
| c1 | music | `absolute` | literal t = 0 (manual verification) |
| c2 | sfx | `beat` | nearest 120 bpm beat: t = 1 → frame 30 (30 fps → `% 15 == 0`) |
| c3 | sfx | `onset` (`audio.bed`, near 1.0, ±250 ms) | strongest measured onset in the window |
| c4 | vo | `word` (`^light$`) | `audio/s2.words.json` word start |

Test setup (`engine/test/cues.test.mjs`) copies this fixture into a temp dir,
synthesizes `audio/bed.wav` with `synth-music.py --bpm 120 --sfx "1.0:pop"`,
measures `audio/bed.onsets.json` with `onsets.py --json`, writes
`audio/s2.words.json`, generates `cues.json` intent via `astalene board`, and
builds a deterministic master (`black video + bed.wav`) for `cues verify`.
No binary artifacts are committed: the fixture is text + one xlsx.

S9 extends the same workbook with an edit sheet (two word-anchored rows) and
ships `audio/s2.words.json` (transcript fixture: `light` at 1.2 s,
`everything` at 2.1 s). `astalene edit <dir> resolve` writes `edit-resolved.json`
(`light+2f` → frame 38; `everything-4f` → frame 59) and records the transcript
sha256. The cues tests overwrite this transcript in their own temp copies, so
both slices stay independent.
