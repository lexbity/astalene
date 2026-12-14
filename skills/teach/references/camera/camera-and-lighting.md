# Camera and lighting — cinematic finish with numbers

> **Source:** adapted from "creator-generalist" (`3d-generalist/skills/3d-generalist/references/camera-and-lighting.md`),
> MIT License, Copyright (c) 2026 CodePawl. Adapted for astalene: Blender/Three.js constraint names,
> engine settings, and tool pointers removed; the camera and lighting craft kept (measured on
> shipped shorts by the original authors).

In astalene: motion blur comes from `--subframes` masters (the 180°-shutter finish), scene pages
compose in HTML/GSAP, and the same "one continuous camera" logic governs when to cut a scene vs
move inside it. The look gate reviews pixels.

## Camera rules for shorts and explainers

- **One set, one continuous camera:** keep under **1 hard cut per 10 seconds** (0-0.4 cuts/10 s) on
  cutaway builds. Frequent location cuts (1.9-2.6 cuts/10 s) confuse viewers and cause swipe-aways.
  - *Hard cut rule:* when the subject must go somewhere the set cannot show, walk them past the
    frame edge, place both cut keys inside a single frame interval, and walk them in.
- **Inside one set, change the angle with a move, not a cut:** a smooth dolly or arc of 0.6-1.2 s
  keeps the viewer oriented. Never cut to a reverse angle (more than 90° around the subject).
  Check the camera path frame by frame: a jump over **0.3 m or 15°** in one frame that is not a
  planned cut is a fault.
- **No stiff camera:** camera moves interpolate on a smooth spline, never linear or linear-mixed-
  with-ease, and each channel turns back only at an extreme. A speed jump or zigzag in the camera
  path is a defect.
- **Smooth camera spacing:** never place camera keyframes 2-3 frames apart; space them at least
  **5-8 frames apart** (or use critically damped springs) so the frame never stutters.
- **Frame named parts straight on:** when the voice names a part and its label pops up, point the
  camera at it and yaw slightly so it reads as a solid; hold the framing until the label fades
  (1.5-2 s after the word); never start panning to the next beat while a label is still up.

### Why a camera move works

- **Orbit with a locked target = parallax.** Camera on a curve, aimed at a separate target: the
  subject stays centred while ears, backpack and background slide across it — that is what reads
  as depth.
- **Speed is a choice.** Default ease starts slow and stops slow — use it when the stop is the
  point. For shots cut to music, linear camera gives constant speed so the flow is not broken at
  each cut; ease only the last key if the camera must settle. Match camera and target easing —
  one linear with one eased looks wrong.
- **A bend needs a curve, not a third key.** Three linear keys give a harsh turn at the middle;
  put the camera on a path and keep the distance to the subject steady (no far, close, far).
- **Motivated handheld.** A walking operator gives motion its reasons: eye height, a slow steady
  push in, a pause, a fast pass, a settle. Hand-held drift ~0.012 m reads as urgency.
- **Lens choice.** ~20 mm for walk-through depth and a wide opening reveal; ~30 mm to get close to
  a single subject without leaving it; ~85 mm compresses and crops hard — re-check the framing
  after any lens change.
- **Reveal by cut or by move.** Change shots cleanly; don't pile up half-moves that never land.

## Lighting

- **Bright, clear daylight first.** Never murky dark film lighting for explainer material.
- **Face the sun.** "Sunlight shining in" means contre-jour: the camera looks toward a low sun
  behind the structure, so shafts and shadows come toward the lens. A sun behind the camera gives
  a flat, front-lit frame with no visible light.
- **Check the shadow geometry before promising it.** Stripes through blinds, ties or leaves depend
  on the sun angle and on what else blocks it — render one still at the planned sun angle before
  building the move.
- **Indoors, give the character a fill.** Global light leaves faces in shadow under roofs and in
  interiors: a dedicated soft fill that follows the character keeps face and costume readable on
  every frame.
- **No untextured boxes in frame.** Plain grey fill buildings read as unfinished at any distance.
- **Leave room for the exit.** A passing vehicle must clear the frame before the shot ends if the
  beat is "it recedes". Count it: length / speed in seconds — a 64 m train at 22 m/s fills 70
  frames, so cut it to three cars.
- **Read the sheet from the final render**, not from separate test stills. The encode, grade and
  motion blur change what the frame shows.

## Depth of field and the finish pass

- **Keyframed depth of field:** keyframe focus distance per beat (or bind focus to the active
  subject). A softly blurred background separates the subject from busy surroundings and removes
  the flat "raw viewport" look. Focus on something inside the frame, then lower the f-stop.
- **180°-shutter finish:** render final output with motion blur accumulated across a 180-degree
  shutter (astalene: `--subframes 4` masters), plus a light vignette and fine grain to prevent
  8-bit MP4 banding in gradients.
- **Compare one still before and after the finish pass** — a broken frame after the pass usually
  means broken input (a NaN pixel or missing normals turns black under a blur/grade pass).

## Framing for narrated builds

- **Frame the build large, and the worker beside it, never in front of it.** Ground-level work is
  filmed from slightly above so the body never sits over the mouth of what they work on; hands at
  frame centre push the caption down.
- **A shot that looks away on purpose is listed in the shot table** (the board's intent column);
  otherwise head, hands and feet stay inside the frame.
- **A whip pan slides sideways and never turns** — turning shows the back of the set.
