# Mixing practice and loudness — the delivery-spec corpus

> **Source:** adapted from "creator-generalist" (`design-sound/skills/design-sound/references/mix.md`),
> MIT License, Copyright (c) 2026 CodePawl. Adapted for astalene: that toolkit's mix-script
> configuration removed, the mixing practice, measured evidence, and citation list kept.
> Markers in the sources list: [V] = verified at the owning source, [R] = reported by a
> secondary source or an abstract.

In astalene: masters run `engine/mix-audio.py` two-pass loudnorm to −14 LUFS / TP −1.5 / LRA 11
and `probe` verifies ±1 LU. The mix order below is the craft behind that floor;
`skills/backends/soundcraft` carries the session doctrine (DX/MX/FX, passes, rides).

## Mixing practice

The order a re-recording mixer works in:

1. **Voice first.** Set it, then everything else is placed against it. Dialogue EQ is subtractive
   (high-pass about 80 Hz, cut mud, no boost); noise reduction no more than 3 to 5 dB.
2. **Music under voice:** about 10 LU or more below the voice while it speaks (12 LU for a general
   audience); carve 1-4 kHz a few dB when the voice is on rather than ducking the whole track further.
3. **Effects per cue:** each event its own sound, 2 to 3 layers at most, bused. A long loud effect
   (engine, crowd, rain) fades up to make its point and is ducked back under speech.
4. **Beds and ambience:** 15 LU under the voice, sparse and peaky rather than a flat wall of noise.
   With no voice or music, one bed leads (the sea, the street) and the others sit 6 LU or more under it.
   A hiss bed such as steady wind goes in as gusts, not a constant layer.
5. **Master:** −14 LUFS integrated, −1.5 dBTP, short-term within +5 LU, bass under 100 Hz mono.
   Do not compress the master harder for loudness: micro-dynamics correlate with listener preference,
   and YouTube's Stable Volume evens playback anyway.
6. **Check on a phone speaker's terms:** anything that only lives under 200 Hz is gone there.

## Whole-mix checks

- Short-term (3 s) maximum more than 5 LU over integrated: one moment will jump out
  (EBU R128 s1 short-form limit).
- Voice under 10 LU over music plus beds during the half seconds the voice speaks: lower the music or
  duck deeper. Measured, never assumed: the ducking depth only meets it when the music already sits a
  few LU under the voice.
- Mono fold-down more than 3 dB quieter than stereo: wide or out-of-phase content that a phone or a
  mono speaker loses.
- Per cue, weak on phone when under 30% of its energy in the first 0.4 s sits above 200 Hz: add
  harmonics (soft-clipped, band-passed 150-600 Hz, −6 dB) so a thump still reads on a phone speaker
  that plays nothing under about 200 Hz.

## Ducking (numbers by consensus)

10 ms detector, 30 ms early start, hold a choice (no source has a number), release 300-600 ms
(150-300 for fast short-form). Depth is not fixed: guides say 6-12 dB (Premiere's auto-ducking
defaults to −8 dB, 500 ms fades); the goal is the 10 LU voice-over-music rule, the dip is only a means.
Astalene doctrine: duck with fader rides drawn at word boundaries, not static chops
(`skills/backends/soundcraft`).

## Lossy headroom (measured)

Four clips mastered at −14 LUFS with ceilings −1, −1.5 and −2 dBTP, through ffmpeg AAC 128k/96k,
Opus 128k/64k, MP3 128k: decoded true peak rose **0.5 to 3.2 dB** over the master's. No fixed ceiling
is safe for every clip — hence TP −1.5 as astalene's master target (and a final encode check if you
have the tools to do it).

## Platform reality (measured on downloads, 2026-11)

- Spotify normalizes to **−14 LUFS**, true peak under −1 dBTP (−2 for masters louder than −14) for
  lossy transcodes.
- YouTube's reference level is **−14 LUFS**; Stable Volume narrows loud and quiet parts on playback
  (off for official music). TikTok, Reels and X publish no numbers (vendors say about −14, −1 dBTP).
- Platform files, measured on downloads (2026-11-04): TikTok (6 videos) median −15.6 LUFS, range
  −23.4 to −11.7; YouTube Shorts (6) median −13.3, range −16.5 to −9.1, true peak up to +1.0 dBTP;
  X (4 viral videos) median −17.8. No platform levels files on upload, so −14 stays: on target for
  YouTube, in the louder half of TikTok and X feeds.

## De-essing (measured)

Sibilance energy at 5-10 kHz over 125-4000 Hz, per voiced frame: approved narrations measured p99.9
+23.1 to +24.6 dB. Rule: no frame over about +25 dB; the 5-10 kHz band lowers by the excess, at most
4 dB ([R] tutorials: 2-4 dB usual; [V] FabFilter: s-sounds about 8-10 kHz; [V] Apple: sibilance 5-8 kHz
female, 3-6 kHz male).

## Voice chain and panning

- Voice: high-pass 80 Hz (consensus 80-100 Hz; above 120 Hz thins). No compressor and no presence
  boost by default.
- Panning: voice centre; effects follow the picture up to 75%, an impact's body and tail at half its
  pan so the weight stays central, bass under 100 Hz mono. Off-screen effects 50-75%, extremes only
  for dramatic moments, mono check on every export.
- SFX against music: no published numbers for trailers/explainers ([R] NHK: preferred dialogue over
  background 0-13 LU, mean 7). House rule: every cue +6 dB(A) over the ducked music. Trailers get
  impact from contrast (a dip or silence before the hit), not raw level.

## Values only ears can set

Duck hold, cue margin over music, unmask depth: measured blind A/B against the house value, and the
**owner picks**. A mix that cannot demonstrate the value sends nothing. Nobody has listened to the
mix unless someone has — instruments measure, humans decide (astalene: the gates).

## Sources

- [V] EBU R128 s1 (2020), short-form up to about 2 min: −23 LUFS broadcast, short-term max target + 5 LU,
  −1 dBTP, no LRA limit. https://tech.ebu.ch/docs/r/r128s1.pdf. EBU R128 s2 (2023): smartphones may get
  −20 to −16 LUFS.
- [V] Spotify: −14 LUFS, true peak under −1 dBTP (−2 for masters louder than −14) for lossy transcodes.
  https://support.spotify.com/us/artists/article/loudness-normalization/
- [V] YouTube Stable volume: https://support.google.com/youtube/answer/16619284. [R] YouTube reference
  level −14 LUFS; TikTok, Reels and X publish none.
- [R] Torcoli et al., JAES 67(12) 2019, background ducking: at least 10 LU commentary over music, 15 LU
  over ambience; non-experts prefer about 4 LU more. Geary, Torcoli et al., JAES 68(11) 2020: voice over
  voice at least 20 LU.
- [V] De Man et al., AES 138 (2015), 98 mixes: preference rose with micro-dynamics (+0.26) and fell with
  4 kHz octave energy (−0.21) and side-to-mid ratio (−0.32).
  https://joshreiss.github.io/documents/2015/DeMan%20Reiss%20-%20AES138.pdf
- [R] Re-recording mixer and editor tutorials: dialogue first, subtractive EQ, music 10 to 20 dB under
  dialogue, effects set per cue, fade long effects up then duck them.
- [R] Phone speakers roll off between about 100 and 250 Hz; harmonics let the ear infer the missing
  fundamental.

## Limits

No dialogue-gated loudness target here and no LRA target (EBU calls LRA not useful under 2 minutes;
astalene masters carry LRA 11 as a consistency floor, verified by probe).
