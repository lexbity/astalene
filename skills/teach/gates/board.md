# The board gate — what you are deciding

You are deciding the film's STRUCTURE and RHYTHM. The board is a spreadsheet,
one row per section: `id`, `in`, `out` (start/end time in seconds), `text`
(what is on screen), `intent` (why the section exists). Optional columns:
`cut` (transition), `motion`, `refs`, `vo`. You edit the spreadsheet; the
import validates it and regenerates `board.json` (never hand-edit that).

Words the checklist may use:

- **overlap / gap** — sections crossing or leaving dead air between them.
  Overlaps are errors; small gaps are warnings worth reading.
- **reading-time budget** — on-screen text needs roughly 2–3 s for 1–3 words;
  sections run past 5 s only with a declared **hold** intent.
- **ASL (average shot length)** — the rhythm your rows imply. Viewers learn
  a film's pace; even, intentional variation reads better than constant
  same-length rows (`board.asl`, `board.pacing-flat` warn about this).
- **beat grid** — where musical beats land in frames; cuts and pulses can
  align to it.

Craft worth knowing: cuts land on motion or on a beat, never mid-gesture;
the intent column is where you say what a section is FOR — the composition
reads it. Pacing doctrine: `skills/create/attention-pacing`; the cut
vocabulary: `docs/GLOSSARY.md` "Editing & the cut".

Approving binds BOTH the spreadsheet and the generated json — any later
spreadsheet edit re-runs the import and re-gates. That is the design: the
plan you approved is the plan the film builds from.
