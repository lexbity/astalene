# Cut craft — keep people watching

> **Source:** adapted from "creator-generalist" (`2d-generalist/skills/edit-video/references/editing-craft.md`),
> MIT License, Copyright (c) 2026 CodePawl. Adapted for astalene: tool references and the
> reading map removed, craft kept. Platform limits change often — check the platform before relying on one.

In astalene: the board's intent column plans the beats; the hard-cut default matches
`skills/backends/filmcraft` doctrine; vertical safe zones carry pixel figures in
`skills/create/vertical`; export floors are verified by `probe`.

## Plan the cut

1. Write the beats first: hook, setup, turns, payoff, end. Give each beat a target length.
2. Lay the voice or the music down first. Cut picture to it, not the other way round.
3. Make a rough cut with every beat in order before any effect.
- Pitfall: effects on a cut that still moves get redone. Finish timing before transitions and grade.

## Hook and pacing

**First seconds**
1. Open on the most interesting moment or the question the video answers. Never a logo or a slow fade in.
2. Put motion in frame 0. A still first frame reads as a frozen video in a feed.
3. Show the payoff or a teaser of it within the first 3 seconds when the piece is a Short.
- Pitfall: viewers decide in the first seconds. A long title card is the most common drop point.

**Pacing**
1. Change something on screen every 1 to 3 seconds in a Short: a cut, a zoom, a new caption, a new angle.
2. Vary shot length. Speed up in the build, hold a beat on the reveal.
3. Cut dead air from speech: breaths and pauses over about 0.3 s, unless the pause is the joke or the tension.
- Pitfall: equal shot lengths feel mechanical even when each shot is good.

## Cuts that feel smooth

**J cut and L cut**
1. J cut: the next shot's audio starts before its picture.
2. L cut: the current shot's audio carries on over the next picture.
- Pitfall: hard cuts on both picture and sound at the same frame feel abrupt in dialogue.

**Match cuts and cutting on action**
1. Cut in the middle of a movement so the motion carries across the cut.
2. Match shape, colour or screen position between the outgoing and incoming shot.
3. Keep the subject in the same screen area across a cut so the eye does not hunt.

**Transitions**
1. Use a hard cut by default. Use a styled transition only when it carries meaning or energy (a whip pan on a beat).
2. Keep one transition family per piece.

**Joins in explainer Shorts (measured)**
Three popular explainer Shorts were measured frame by frame (a 3D render explainer with 17 cuts, a game-dev tutorial
with 38, a stock-footage science Short with 11). None had a crossfade at any cut. What they did instead:
1. Hard cut on an event: a sentence start, a key noun, a click, an impact. In a tutorial every UI step gets its own cut, at the click.
2. Cut while something is already moving (objects falling, a cursor travelling, facets turning). Never cut from a still to a still.
3. Change scale or angle at the cut and keep one anchor fixed on screen: the subject's position, a HUD counter, the cursor. A wide shot cut to a macro of the same pile reads as a punch-in, not a jump.
4. Swap in place: same framing, and the state changes (a menu opens, a render setting flips, a card swaps for the 3D view behind it). About as common as a crop change.
5. At most one special join per beat, used for a reason: one whip with motion blur on a change of subject, a dip to dark or an exposure flash to mark a new scene, a foreground object that wipes the frame. Everything else stays hard.
6. Overlays (outlines, labels, "?" marks, cards) pop in a few frames after the cut lands, never on the cut frame. The old caption leaves on the old shot; the new one arrives on the new shot.
7. A reference card enters blurred or pixelated and sharpens over about 0.7 s while the background defocuses. It holds 2 to 3 s once sharp, then shrinks or slides out over 0.3 to 0.5 s.
8. Keep something moving inside every shot: a slow drift or push, a live counter ticking every 0.25 to 0.5 s, a gizmo that rotates. A visible change every 1 to 3 s.
9. Alternate background type and brightness between neighbouring shots so a hard cut reads as intended.
- Pitfall: crossfades, slides, zooms and spins between shots are the slideshow look viewers call cheap ("PowerPoint").
  The stock-footage Short with text fading on gradient cards looked weakest of the three. Two joins that are really one
  camera move play as one seamless shot, with no transition.
- Check before delivery: list every crossfade or dissolve in the piece — frames that mix the shot before and after
  (dips to black and exposure flashes are allowed). Measured explainer Shorts had none.

## Beat sync

1. Mark the beats (tap along while the music plays, then nudge to the waveform peaks).
2. Snap cuts and effect peaks to the markers. Land big hits on the downbeat.
3. A speed ramp eases in before the beat and peaks on it.
- Pitfall: picture that lands one or two frames late feels off. Check at full frame rate, not a preview.

## Captions and text

1. Fix auto-captions' names and numbers by hand — auto captions mishear them.
2. Keep 1 to 4 words on screen at a time, synced to the spoken word within about 0.1 s.
3. Use a bold sans font with an outline or a shadow, large enough to read on a phone.
4. Place captions inside the safe zone (below).
- Why: most people watch muted at first.

**Titles**
1. One idea per title. Hold it long enough to read twice.
2. Animate in with a short ease out, and out faster than in.

## Framing for vertical

1. Keep faces, text and key action in the middle band of a 1080x1920 frame.
2. Leave roughly the top 10 to 15 percent and the bottom 20 to 25 percent clear: the app puts the account name,
   caption, buttons and progress bar there. The right edge carries the like and share buttons.
3. Export a frame with a safe-zone overlay to check.
- Pitfall: the exact bands differ by app and change with app updates. Check one real upload.

**Reframe landscape footage**
1. Keyframe the crop to follow the subject; fix auto-reframe's misses.
2. For wide shots that lose too much, place the shot over a blurred copy of itself.

## Sound in the edit

1. Voice sits on top. Music drops 8 to 15 dB under voice (duck it or keyframe it).
2. Every visible impact gets a sound. A loud moment lands harder after a short silence.
3. Measure the final loudness and aim near -14 LUFS integrated with peaks under -1 dBTP for streaming.

## Platform export

1. H.264 in MP4, yuv420p, AAC 48 kHz, the source frame rate, high bitrate (or CRF 18).
2. 1080x1920 for vertical Shorts, Reels and TikTok. 1920x1080 or 3840x2160 for landscape YouTube.
3. Check the current maximum length and file size of each platform before upload. They change often.
- Pitfall: 10-bit or HDR exports can upload with washed-out colour. Export SDR Rec.709 unless the platform and the
  viewer both support HDR.
