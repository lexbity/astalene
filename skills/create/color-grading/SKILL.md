---
name: astalene-color-grading
description: >
  Color-grading craft doctrine: grade as emphasis in service of the story,
  correct → match → look discipline, look-library adoption, intensity by genre,
  skin protection, log-footage handling, verification through the look gate.
  Distilled from public colorist craft breakdowns (MKBHD art-director method).
  Read with skills/core and skills/backends/filmcraft; the mechanics live there.
---

# astalene color grading

Grading is emphasis and de-emphasis on parts of the image to tell the story. It is a
board-stage decision (the board's `look` key names the look + intensity before anything
renders), applied in filmcraft, and verified like every other change.

## 1. Capture owns 80% of the image

You cannot fix bad lighting in post, and you cannot stylize what is not stylized.
The grade polishes an image; it does not invent one. For footage projects this is a
capture note (light it and expose it on set); for astalene compositions it means the
LOOK is chosen in style + board (`look` key), not improvised on the timeline. **Test**:
if the grade is fighting the footage, the fix is upstream — name it in the packet.

## 2. Correct → match → look (the order never changes)

1. **Correct**: exposure and white balance per clip until the image is neutral and
   clean. Deliberate casts count as intent — name them, don't neutralize them.
2. **Match**: shots cut together must agree — pick a hero clip and bring the others
   to it (compare stills from `render_preview`, same timestamps).
3. **Look**: the creative layer, LAST, from the library. A look applied to uncorrected
   footage bakes the errors in.

## 3. The look library (adopted looks, pinned)

`astalene look list|build|adopt` — adoption lands the .cube in
`assets/looks/<name>.cube` and pins IR `color.look` (name, path, sha256, intensity).
Filmcraft applies it via `lut.import`. Rules:

- **Skin protection**: faces on screen → use a skin-protected look (the library's
  `protect` factor) or protect in the grade; skin that shifts hue reads as illness.
- **Intensity by genre**: corporate/interview 0.4–0.6 · social/brand 0.7–0.85 ·
  music video up to 1.0. Intensity is baked at build time (`--intensity`), so the
  approved look is reproducible byte-for-byte.
- **Genre intent**: corporate → restrained (`cool-corporate`, `clean-commercial`);
  documentary → natural (`warm-documentary`); brand/social → `teal-orange-pro` energy
  (`teal-orange`); weddings → pastel; food/property → bright and saturated; night →
  `night-cool`. The board's `look` key records the choice; the look gate reviews pixels.

## 4. Log footage (the Edit genre's reality)

Camera log (S-Log3, C-Log3, V-Log, Apple Log, F-Log) must be CONVERTED before any
look: prefer the manufacturer's official conversion LUT via `lut.import` — camera
vendors all implement log differently, and generic curves get per-camera color wrong.
The astalene look library currently ships creative display-referred looks only — it
does NOT convert log. Until a `--log` path exists in the library, the honest order for
log footage is: official camera LUT → correct → match → creative look.

## 5. Verification (grade like every other change)

Before/after stills at the same timestamps → contact sheet pass → probe on the export
asserts the BT.709 delivery tag (+ loudness for the mix) → the look gate reviews the
graded sheet. One master grade: finish the 16:9 master and derive verticals from it —
never grade the vertical cut separately. A grade change after the look gate means
re-render, re-sheet, re-approve (pin discipline).

## 6. Judge on evidence, not on the monitor

Stills and sheets are the platform's proven review surface; use the NLE's scopes if
its surface offers them, but the gate artifacts are stills. Squint test: emphasis
should survive a squint — if the de-emphasized areas still compete, the grade isn't
done.
