---
name: astalene-vertical
description: >
  9:16 vertical shorts (reels/TikTok/Shorts): safe zones, face-safe framing, editorial
  layout patterns, reframe recipes. Ported from vertical-video-editing-skills (MIT) and
  ffmpeg-mcp (MIT) reframe patterns. Read with skills/core.
---

# astalene vertical shorts (9:16)

Pack status: draft (`STATUS.json`). The gate-checklist rubric (hook in the top
35%, face-safe cuts, ≤17 cps captions, motion windows) lives in `EVALS.md`.

## Safe zones (per platform, design within them)

From the top: platform UI (~140px at 1080w) covers captions/username; bottom ~220px
covers the action bar/CTA. **Design grid**: titles and key text between 15% and 75% of
frame height; the hook text sits in the top 35% (thumb-stop zone). Faces: keep eyes in
the upper-third band; never crop faces at cuts — face-safe framing beats every other
composition rule.

## Layout patterns (from vertical-video-editing-skills, MIT)

1. Hook card → talking point (text lands before speech settles)
2. B-roll cutaway over continuing audio (voice never pauses)
3. Punch-in alternation (wide ↔ close, consecutive shots differ in scale)
4. Text-on-pattern (kinetic caption blocks over the visual, ≤17 cps)
5. Split reveal (before/after, wipe on beat)
6. List build (numbered items, one per beat)
7. Progress spine (subtle bar showing % watched)
8. Reply/comment card (screenshot framed as object)
9. Zoom-settle (start zoomed on detail, pull to context)
10. End card CTA (hold ≥1.5s, one action only)

## Reframe recipes (16:9 source → 9:16, ffmpeg-mcp patterns, MIT)

- `crop=ih*9/16:ih` — center crop (only when the subject is dead-center)
- blur-fill: `split[1][v]scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,boxblur=20[bg];[1]scale=1080:-2[fg];[bg][fg]overlay=(W-w)/2:(H-h)/2` — for wide shots
- face-track reframe: shot-change keyed crops around the speaker (mediapipe-free: fixed
  offsets per scene from board notes)
- letterbox→fill: scale + crop the pillarboxed master

## Pipeline fit

`astalene new <slug> --aspect 9:16` → the standard gated loop; captions get the
top-35% hook block + mid-frame body; QC adds a safe-zone overlay check on stills
(draw the platform UI bands on the sheet before review). Audio: same −14 LUFS floor.
Punch-ins are `scale`+`crop` transforms in the composition (hyperframes: transform on
the scene content; seek: world scale keys).
