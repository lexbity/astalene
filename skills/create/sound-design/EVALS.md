# Eval — astalene-sound-design

## Routes here

- "add sound design to this film" / "put SFX and ambience under my scenes"
- "the cuts feel silent/dead — fill the sound out"
- "what sound should this motion get?" / "pick SFX for the cue sheet"

## Routes elsewhere

- Music composition/key/tempo choices → `skills/create/music-direction` (this pack
  covers SFX/ambience/silence; scoring lives there)
- DAW mechanics (sessions, bounces, buses) → `skills/backends/soundcraft`
- Loudness mastering → engine (`mix-audio.py`, `probe.mjs`) — not a skill decision

## rubric (sound-design)

- [ ] every audible event traces to a cue row in board.xlsx#sound with a measured sync target
- [ ] SFX choices justified by on-screen physicality (size/material/easing), named in the cue spec
- [ ] at least one semiotic (culturally familiar) choice made deliberately where a famous action exists
- [ ] no true digital-silence holes in the master (`sync.silence` clean) — room tone/ambience/reverb tails fill
- [ ] ambience beds run continuously under their scenes, not as one-shots
- [ ] levels hold: ambience −18..−24 LUFS, SFX ≤ −8 dBTP, master −14 ±1 via probe
- [ ] all cue assets license-cleared (`cues check` passes)
