---
name: astalene-animation-fundamentals
description: >
  Animation fundamentals as engineering rules: the twelve principles mapped to code,
  easing vocabulary, timing laws, shot composition and art direction. Distilled from
  public animation craft (Disney's twelve principles), motion-design-skills /
  motion-skills-master (both MIT) and motion-video-kit (MIT). Read with skills/core.
---

# astalene animation fundamentals

The twelve principles, as enforceable rules for seek(t)/GSAP compositions. Each maps to
a mechanism we already have.

## 1. Squash & stretch — volume is constant
Scale X and Y inversely on impacts/landings: `scaleY: 1+s, scaleX: 1-s`. Ball landings,
character hops, UI presses (button scale 0.94 with inverse width). **Test**: does the
bounding box stay roughly constant in area during the deform?

## 2. Anticipation — wind up before action
A 2–4 frame move opposite to the action before the action (pull back before launch,
crouch before jump, button dips before panel springs). In GSAP: a tiny reverse tween at
`t_action − 0.1`. No anticipation = mechanical.

## 3. Staging — one idea per frame
The eye must land where you want: highest contrast + motion on the subject, everything
else dimmed/still. `M.vis` sequences: nothing else moves during a hero reveal. **Test**:
screenshot squint test — is the subject obvious?

## 4. Straight-ahead vs pose-to-pose
Code animation is pose-to-pose: define key poses (spring targets / track keys), let the
solver interpolate. For organic paths use `M.path` keyframes densely enough that arcs read.

## 5. Follow-through & overlapping action — nothing stops at once
Appendage and secondary elements settle AFTER the primary (stack stagger 40–80ms,
tail-end overshoot via spring `M.SNAP`). If everything eases out at the same time it
reads as a slideshow. **Test**: in the sheet, the last frame of a motion cluster should
show at least one element still settling.

## 6. Slow in / slow out — ease everything
Never linear for organic motion (linear = mechanical or camera). Springs cover most;
`power2/3/4.out` for UI, `expo.out` for snappy, `sine.inOut` for ambient loops. Falls,
withdrawals ease IN. Our default presets embody this — deviating needs a reason.

Spring feel is named by its damping ratio ζ = damping / (2·√(stiffness·mass)) — the
physics behind tone cells' `damping_min`: ζ 1.0 never bounces · 0.7–0.85 premium/settled
· 0.4–0.6 playful · <0.3 cartoon. Position and size may bounce; **opacity and colour
never do** (clamp them). Exits run 40–50% shorter than their entrances; the next
element starts when the previous one is 30–50% done (full sequential reads robotic,
all-at-once reads cheap). Depth: `skills/teach/references/motion/motion-craft.md`.

## 7. Arc — motion curves, never straight lines through life
Limbs, heads, cursor paths travel on arcs (`M.path` human-arc helper). Linear cross-fade
of position reads robotic except for machines/UI slides.

## 8. Secondary action — support, don't compete
A counter's context line fades in AFTER the number settles; a logo's tagline follows the
wordmark. Secondary motion ≤ 40% of the primary's amplitude.

## 9. Timing — frames are meaning
Weight: heavy = slower ease + more frames; snappy = 2-4 frames. Reads: give text its
reading budget (core doctrine). Rhythm: cuts/impacts land on the beat grid
(`t * bpm/60`), never between beats.

## 10. Exaggeration — push past natural for readability
At 1080p, "realistic" reads small: exaggerate deform/overshoot 20–50% beyond physical,
then let springs settle it. Exaggerate the silhouettes, keep the physics plausible.

## 11. Solid drawing — silhouette + form
Every element readable as a silhouette in one glance; consistent perspective/lighting
direction across scenes (pick the light angle in MOTION.md and keep it).

## 12. Appeal — design things you want to watch
Character/logo/panel proportions deliberate; nothing default-styled. This is why brand
intake and the banned-defaults list exist.

## Easing vocabulary (the shared language)

| feel | ease / preset | use |
|---|---|---|
| smooth | power2.out / MORPH | entrances, fades |
| snappy | power4.out / FAST | UI responses, cuts support |
| bouncy | back.out(1.4–1.6) / SNAP | cards, badges, confirmations (sparingly) |
| dramatic | expo.out | hero reveals, big numbers |
| dreamy | sine.inOut / SOFT | ambient loops, breathing |
| mechanical | steps(n) | terminal type-ons, pixel styling |
| camera | CAM spring | world pans/pushes (longer tau) |

## Shot composition (for scene design)

Size alternation (wide/medium/close) between consecutive shots; safe margins
(titles ≥5% from edges, action ≥3.5%); headroom + lead room; horizon level unless
motivated; one focal point per frame. Cut rules: cut on motion, cut on beat, hold the
last readable element ≥ its budget before cutting.

## Art direction in 5 checks (per project, into MOTION.md)

1. light angle chosen + consistent 2. palette roles assigned (bg/ink/accent/muted)
3. texture stance (grain/scanlines or clean) 4. type pair locked with weight contrast
5. motion vocabulary chosen (springs + durations + transition policy)
