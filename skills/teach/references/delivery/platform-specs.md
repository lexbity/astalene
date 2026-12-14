# Platform specs, subtitles, chapters, hand-off

> **Source:** adapted from "claude-video-editing-skills" (`video-studio-core/references/delivery.md`),
> MIT License, Copyright (c) 2026 Viprasol. Adapted for astalene: that toolkit's encode-script
> wiring removed; the spec table, caption rules, chapter rules, and NLE hand-off kept.

In astalene: the master renders once (H.264, BT.709, faststart, −14 LUFS) and the filmcraft
project is the finishing surface — platform variants are a finishing decision, informed by
this table. Loudness is verified by `probe`; caption craft lives in `skills/create/captions`.

## Platform table

Figures marked * are third-party / contested; tell the client when a limit matters.

| preset | frame | max length | size limit | loudness | video | safe zone (keep text out of) |
|---|---|---|---|---|---|---|
| youtube | 1920x1080 | 12 h | 256 GB | -14 LUFS / -1 dBTP | H.264 High 8 Mb/s (12 at 48-60 fps), closed GOP fps/2, 2 B-frames, BT.709, faststart, AAC 384k 48k | 5% title-safe |
| youtube-4k | 3840x2160 | 12 h | 256 GB | -14 / -1 | 40 Mb/s (60 HFR); 4K gets VP9/AV1 on YouTube | 5% |
| shorts | 1080x1920 | 3 min | | -14 / -1 | 10 Mb/s | top 13%, bottom 22%, right 14% |
| reels | 1080x1920 | 3 min recommended (20 min*) | 4 GB* | -14 / -1 | 10 Mb/s | top 12%, bottom 18%, right 6% |
| tiktok | 1080x1920 | 10 min API (60 min upload) | 4 GB web | -14 / -1 | 10 Mb/s | top 6%, bottom 25%, right 14% |
| linkedin | 1080x1350 (4:5) | 10 min* | 5 GB* | -14 / -1 | 8 Mb/s | 5% |
| x | 1280x720 | 140 s free tier | 512 MB | -14 / -1 | 6 Mb/s | 5% |
| facebook | 1080x1350 | 240 min | 10 GB | -14 / -1 | 8 Mb/s | 5% |
| snapchat | 1080x1920 | 60 s* | | -14 / -1 | 8 Mb/s | top 10%, bottom 20% |
| pinterest | 1080x1920 | 60 s per page* | | -14 / -1 | 8 Mb/s | top 10%, bottom 25%, right 10% |
| whatsapp-status | 720x1280 | 60 s* | 16 MB* | -14 / -1 | bitrate auto-lowered to the size budget | as shorts |
| podcast-video | 1920x1080 | | | -16 / -1 | 6 Mb/s | 5% |
| web-h265 / web-av1 | source | | | -14 / -1 | x265 CRF 24 hvc1 / SVT-AV1 CRF 32 | |
| prores-422hq / prores-4444 | source | | | untouched mix | prores_ks HQ 10-bit / 4444 + alpha, PCM 24-bit | |
| dnxhr-hq | source | | | untouched | DNxHR HQ 8-bit 4:2:2, PCM 24-bit | |
| broadcast-xdcam | 1920x1080 25i TFF | | | EBU R128 -23 / -1 | MPEG-2 4:2:2 50 Mb/s MXF OP1a, 2x mono PCM 24-bit ("XDCAM-like": not AS-11/RDD9 conformance-checked) | 5% graphics-safe |

Other loudness targets: Netflix -27 LKFS dialogue-gated ±2, -2 dBTP; ATSC A/85 -24 LKFS; Spotify -14.

## Reframing across aspects (craft)

- Face-centred crop when a face track exists: the camera holds inside a dead zone and eases after
  the face, instead of jittering with it.
- Without a track: centre crop for mild ratio changes (0.8-1.25x), else blurred fill — the subject
  is never cut off.
- A 9:16 master going to 16:9 becomes a blurred pillarbox; if a true 16:9 cut is wanted, re-render
  at 1920x1080 from the plan instead.

## Two-pass loudness (why astalene measures twice)

Pass 1 measures the input (EBU R128). If plain gain reaches the target without breaking the
true-peak ceiling, exact linear gain is applied. If not, gain goes into a 4x-oversampled true-peak
limiter and an audio-only trial pass corrects the result to within 0.3 LU. Dynamic loudnorm was
measured landing 0.9-1.1 LU low — which is why the linear two-pass is the standard.

## Subtitles (Netflix/BBC practice)

Sidecars: SRT / VTT / TTML (IMSC1 text profile), always written from the word timings.

- Max 42 characters per line, max 2 lines; one line when it fits.
- Max 20 characters per second (17 for children); counted with spaces.
- On screen 5/6 s (0.833) minimum, 7 s maximum; 2-frame gap between cues.
- A new cue at sentence ends and pauses > 0.7 s; long cues split at commas or before conjunctions.
- Line breaks after punctuation, before conjunctions/prepositions; never after an article or
  possessive (keep "the team" together), never between first and last name, pronoun and verb,
  auxiliary and verb; no orphan stubs; bottom-heavy when balanced.
- ASR split tokens (`$10` `,000.`) are re-joined.
- SCC (CEA-608) needs a dedicated encoder; say so if a broadcaster asks for it.

Burn-in: burn where the platform autoplays muted (vertical/social feeds) and the edit does not
already show styled captions. Vertical burn-ins use 26 chars/line so text stays legible, placed
above the platform's bottom safe zone. Upload sidecars rather than burning for YouTube
(searchable, switchable, translatable).

## Chapters

YouTube rules: first chapter at 00:00, at least 3 chapters, each at least 10 s. Titles come from
the content — never invented claims. Videos under 30 s get no automatic chapters.

## Editor hand-off (NLE interchange)

- **EDL** (CMX3600): the oldest exchange format — one event list, reel = file stem; record starts
  at 01:00:00:00; drop-frame timecode for 29.97/59.94.
- **FCPXML**: XML with asset-clips on the spine, markers, readable by Final Cut and converters.
- **OTIO** (OpenTimelineIO): the interchange JSON; the neutral middle of the three.
- Hand over: the interchange file(s) + source media + graphics with alpha (ProRes 4444 decodes
  as yuva444p12le — that is normal) + captions sidecar + the mix as WAV.

In astalene the filmcraft `.fcproj` ships with the master, and filmcraft exports the same
interchange formats at delivery — the hand-off list above is the "what a receiving editor needs"
checklist.
