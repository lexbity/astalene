---
name: astalene-attention-pacing
description: >
  Attention and pacing doctrine: the board is the pacing instrument (section
  durations are the rhythm), neural adaptation, directed attention, edit-as-
  genre-signal, rhythm variance, platform attention economics. Distilled from
  public editing-craft breakdowns and claude-video-editing-skills (MIT).
  Read with skills/core; applies to EVERY film — cutting tracks is
  infrastructure, not a genre.
---

# astalene attention pacing

The viewer's brain tunes out what stops changing (neural adaptation) and disengages
when it has to hunt for where to look. Pacing is therefore a *planning* decision made
in the storyboard, not a rescue performed in review.

## 1. Pacing is a board decision

board.xlsx sections carry `in`/`out` — their durations ARE the film's rhythm, decided
before anything renders. Write the rhythm: vary section lengths deliberately, plan what
changes on screen in each (a new element, a zoom, a scene change), and let the
instruments check it (`board.asl`, `board.pacing-flat` warnings at board-import; compile
holds boundary arithmetic). **Test**: the board, read as a column of durations, has a
shape — not one repeated number.

## 2. Neural adaptation — something changes or the viewer leaves

A static frame stops registering within seconds. Every 1.5–3s (short-form) or 4–8s
(long-form) SOMETHING must change: cut, punch-in, new element, camera move, scene
change. In motion-graphics this is `M.vis` sequencing; in footage it is the cut.
Instruments: `motion.low-window` finds near-static windows at QC; the board should
never contain a section whose visuals don't change across its span. **Test**: name the
change for each section; if you can't, the section needs one or a shorter out.

## 3. Directed attention — never make the viewer search

Every cut answers "where do I look now" instantly. One focal point per frame
(animation-fundamentals staging); alternate shot scales so consecutive frames differ;
when speech names a thing, show the thing at the moment it is named (word-anchored
trims exist for exactly this — `edit resolve`). **Test**: at each boundary, the eye
lands on the subject within one frame — the squint test on the contact sheet.

## 4. The edit signals the genre — mismatch reads as untrustworthy

The edit style is a proxy for quality and trust. Educational = cleaner, restrained,
slower; entertainment = faster, denser, louder. A mismatch (memes in an explainer,
slow slides in a hype reel) creates friction the viewer feels but can't name. The
brief's audience + the style tone cells set the register; the ASL band below enforces
it. **Test**: cover the visuals and judge the pacing alone — does it sound like the
genre the brief promised?

## 5. Rhythm — predictable base, varied accents

Viewers learn the film's rhythm; once learned, small variations feel exciting and
constant repetition goes numb. Hold a shot until its moment has delivered its value —
not earlier, not later — then move. Uniform durations read mechanical even when the
length itself is fine. Instruments: `board.pacing-flat` warns low duration-variance;
`sync.cut-onset` checks cuts against the declared beat/word grid. **Test**: no run of
≥6 sections within ±10% of the same duration.

## 6. Platform attention economics

The same scene gets different decisions per platform: fragile-attention feeds (social,
YouTube) spend their budget early and cut slow opens; immersion contexts let long
shots breathe when they serve the story. The brief names the platform — write the
board for THAT platform, and keep a different board per delivery when platforms
materially differ. **Test**: the first 30 seconds contain no shot the platform's
skip-risk would punish.

## ASL bands (average section/shot length by register)

| register | ASL band | change cadence |
|---|---|---|
| reel / promo / vertical | 1.5–3 s | interrupt every 1.5–3 s |
| explainer / course | 4–8 s | visual change every 4–8 s |
| wedding / music / travel | 3–6 s | cuts on musical phrases |
| longform YouTube | 4–8 s | re-engagement beat each minute |
| footage edit (filmcraft) | per genre, declared in the board | — |

Bands are doctrine defaults, not law: the board may declare its own via the IR
`pacing` block (`asl_min`, `asl_max`) — declared bands are what the instruments check.

## Instruments map (who checks what)

- **board-import** — `board.asl` (mean section length outside band), `board.pacing-flat`
  (mechanical rhythm) — planning time.
- **compile** — boundary arithmetic (overlap/gap) — structural time.
- **qc-motion** — `motion.low-window`, `motion.slideshow` — rendered time.
- **review-video** — `sync.cut` (measured ASL, info), `sync.cut-onset` (grid alignment).

The human judges at gates; instruments make the rhythm visible early enough to fix
cheaply.
