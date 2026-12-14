# The final gate — what you are deciding

You are accepting the DELIVERED FILE — encode, loudness, captions, assembly —
not the intent. The look was already approved; this gate is delivery quality.

Words the checklist may use:

- **probe report** — the measured facts of the master: codec, resolution,
  fps, duration, loudness, faststart. Astalene never ships an un-probed render.
- **LUFS** — how loud the film is perceived overall. Masters target −14
  (platforms normalize to it; a quiet master is turned down, never up),
  verified ±1. **TP (true peak)** — the ceiling that stops encoder clipping,
  at −1.5.
- **faststart** — file metadata at the front so web playback starts
  immediately ("moov atom before mdat").
- **BT.709** — the delivery color space; the master and the filmcraft project
  are both tagged to it.
- **assemble check** — proof that the master was built exactly as planned:
  every step executed, measured values within board-derived tolerances,
  artifact hashes matching. A red item here is for you to disposition.
- **review matrix** — rendered frames at every cut boundary ±1 frame: both
  sides of each cut show what they should.

Craft worth knowing: machine instruments speak first — probe, motion QC,
sync/cut measurements — and their findings ride this packet as checklist
items. They are measurements, not verdicts; the judgment, and the approval,
are yours. Depth on delivery specs: `docs/GLOSSARY.md` "Sound engineering
& delivery".
