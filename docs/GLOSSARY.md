# astalene glossary

**Audience:** anyone reading astalene's checklists, finding codes, or gate packets who wants the craft jargon decoded.
**Purpose:** one entry per term: what it means, why it matters, and where astalene surfaces it.
**Prerequisites:** none.

Entries are decoders, not doctrine — the owning skill is canonical and linked.
Findings and commands appear in `code` marks; skills link by path.

## Contents

1. [Editing & the cut](#editing--the-cut)
2. [Sound engineering & delivery](#sound-engineering--delivery)
3. [Cinematography & framing](#cinematography--framing)
4. [Motion & animation](#motion--animation)
5. [Music](#music)
6. [The astalene machine](#the-astalene-machine)

## Editing & the cut

**ASL (average shot length)** — mean duration of a shot in a sequence. The viewer's brain learns a film's rhythm from it; wildly uneven ASL without intent reads as amateur. *Surfaces:* `board.asl` / `board.pacing-flat` findings at board import; ASL bands by register in `skills/create/attention-pacing`.

**A-roll / B-roll** — A-roll is the spine (core storytelling, owns the timing); B-roll is context laid over continuing audio so the voice never pauses. The same clip can be either — the role belongs to the use, not the file. *Surfaces:* `library add --role-hint a|b`; `skills/backends/library`.

**Hard cut** — an instantaneous switch to the next shot, no transition effect. The default of professional editing (~95% of cuts); transitions need a cause. *Surfaces:* `skills/backends/filmcraft`; transition generation is a deliberate platform absence.

**J-cut / L-cut** — split edits where audio and picture cut at different points: a J-cut brings the next shot's sound in before its picture; an L-cut lets the old shot's sound run under the new picture. Keeps dialogue scenes flowing; a scene that starts on picture *and* sound feels chunky. *Surfaces:* filmcraft editing (`sequence.addEdit` audio/video separately); defined in `skills/backends/library` doctrine.

**Match cut** — a cut that connects two shots through a shared shape, motion, or idea. Cutting a third of the way into a movement so the eye carries across the edit is "matching on action". *Surfaces:* `skills/create/filmcraft-editing` (shot sequences, match-on-action).

**Jump cut** — two shots of the same subject from nearly the same framing, so the subject visibly "jumps". Once an error, now a deliberate pace device in talking-head shorts — but it must be styled (punch-in, effect) or it reads as a mistake. *Surfaces:* cut-type doctrine in `skills/create/filmcraft-editing`.

**Cutaway** — a shot of something else in the scene (hands, listener, detail) used to hide a jump, compress time, or breathe. The cheapest fix for a rough interview moment. *Surfaces:* editorial doctrine in `skills/create/filmcraft-editing`.

**Punch-in** — a cut to a tighter framing of the *same* shot (≥ ~1.2× tighter), used to jump-cut without the jump or to add emphasis. *Surfaces:* editorial doctrine in `skills/create/filmcraft-editing`.

**Montage** — a sequence of short shots compressing time or building an idea; the pacing lives in the cut rhythm, not in any single shot. UI-demo scenes hold one framing 7–10 s; montages cut every few frames. *Surfaces:* board intent column states the intent; `skills/create/attention-pacing`.

**Ripple / roll / slip (trims)** — the three ways to move a cut in an NLE: **ripple** changes a cut and pulls everything after it earlier or later (re-check scene boundaries after every ripple); **roll** moves the cut point between two neighbors without changing total duration; **slip** changes what part of a clip plays without moving it. *Surfaces:* `skills/backends/filmcraft` (trim playbook; the backend warns when a ripple invalidates boundaries).

**Picture lock** — the point after which the edit timing is frozen and only finishing (grade, mix, captions) continues; re-cutting after lock invalidates every downstream review. *Surfaces:* the board gate binds timings — board changes re-gate.

**Kuleshov effect** — meaning created *between* shots: the same face reads differently next to different images. The reason a cut's neighbor shot is a storytelling decision, not a filler one. *Surfaces:* `skills/create/filmcraft-editing`.

**Radio edit** — the assembly of an interview that already works with eyes closed: story carried by sound alone, then picture found to cover it. *Surfaces:* interview workflow doctrine, `skills/create/filmcraft-editing`.

**Room tone** — the "silence" of a real location, recorded and used to patch gaps. True digital silence reads as broken; real rooms never stop sounding. *Surfaces:* `skills/create/sound-design` (designed silence); `sync.silence` findings flag silent holes.

## Sound engineering & delivery

**LUFS** — loudness units, full scale: how loud a programme is *perceived* overall (integrated loudness). Platforms normalize playback to it, so a quiet master is turned down to match, never up — loudness is measured, not negotiated. Astalene masters to −14 LUFS. *Surfaces:* `probe --expect lufs:-14` (verified ±1 LU); the two-pass norm in `engine/mix-audio.py`.

**True peak (dBTP)** — the maximum level after digital-to-analog reconstruction, higher than sample peaks. Masters cap it (astalene: TP −1.5) so lossy encoders don't clip on the overshoot. *Surfaces:* probe loudness floors.

**LRA (loudness range)** — the spread between quiet and loud passages. Too small reads flat; too large makes viewers ride their volume knob. *Surfaces:* master target LRA 11 (probe verifies).

**EBU R128** — the European broadcast loudness standard that defined LUFS measurement; "R128" in a checklist means the loudness regime, not a setting you choose. *Surfaces:* the loudness floor chain in `skills/backends/soundcraft`.

**Two-pass loudnorm** — measure the mix, then apply the gain linearly in a second pass, instead of one adaptive pass that pumps. Deterministic and verifiable. *Surfaces:* `engine/mix-audio.py` runs it on the master path automatically.

**Ducking** — automatically lowering music under speech, then restoring it. Done with fader rides drawn at word boundaries, not static volume chops. *Surfaces:* `skills/backends/soundcraft` (MX rides doctrine).

**DX / MX / FX** — the three stem groups of a mix: **DX** dialogue/VO, **MX** music beds, **FX** sound effects and ambience. Sessions are laid out and mixed in passes in that order. *Surfaces:* `skills/backends/soundcraft`.

**Dialogue-forward** — mixing so words always win: the integrated LUFS number can pass while music swamps the words, which is why the mix order and rides matter more than the target. *Surfaces:* `skills/backends/soundcraft` ("why dialogue-forward matters").

**High-pass filter (HPF)** — removes low rumble below a cutoff (≈80–110 Hz on dialogue). Standard first move on recorded voice. *Surfaces:* VO recording floors in `skills/create/explainer` (low-cut on).

**Onset** — a measured moment in audio (a beat, a hit, a word). Effects land at measured onsets, not guesses. *Surfaces:* `engine/onsets.py`; `--sfx "1.2:pop"` in `engine/synth-music.py`.

**Beat grid** — the frame positions of musical beats: `frames = t · BPM / 60`. Cuts, pulses, and SFX align to it. *Surfaces:* `cues.json`; sync substrate default `beat` in `config/genre-defaults.json`.

**Cue** — a declared intent for sound/picture to land together (word anchor, beat anchor), resolved to integer frames and verified against the master. *Surfaces:* `astalene cues resolve|verify|check`; `cues.*` findings.

**Bed** — a music layer that sits under picture without driving it. A bed ends on a resolved bar, never mid-phrase. **Segue** — music that carries a transition then gets out of the way. *Surfaces:* `skills/create/music-direction` (usage doctrine).

**Diegetic / non-diegetic** — sound that exists inside the film's world (a radio on screen) vs score only the audience hears. Choosing is a music-direction decision. *Surfaces:* `skills/create/music-direction`.

**H.264 / AAC** — the workhorse video codec and audio codec of delivery mp4s. *Surfaces:* master export (filmcraft H.264 BT.709); probe codec checks.

**CRF** — constant rate factor, the quality knob of H.264/HEVC encoding (lower = better). Drafts render crf23, masters crf18. *Surfaces:* `skills/core` QA order (concat gate qualities).

**faststart (moov atom)** — MP4 metadata placed at the file's front so playback starts before the whole file arrives; "moov after mdat" means the player must download everything first. *Surfaces:* `probe --expect faststart:yes`; `probe.faststart` findings.

**BT.709 (Rec.709)** — the standard high-definition color space. Everything astalene renders, probes, and hands to filmcraft is tagged 709; untagged color (JPEG drafts) must never feed a master. *Surfaces:* probe pix_fmt/709 checks; filmcraft Rec.709 working space.

**pix_fmt / yuv420p** — the pixel format codecs expect; the wrong one produces files some players can't read even though they play locally. *Surfaces:* `probe.*` findings.

**Interchange formats (EDL / OTIO / FCPXML / AAF)** — text/project formats that carry an edit timeline between tools. Filmcraft exports them at delivery. *Surfaces:* filmcraft handoff verified capabilities; `skills/backends/filmcraft`.

**Burn-in vs sidecar captions** — captions painted into the picture (burn) vs shipped as a separate file the player renders (sidecar, e.g. SRT/VTT). Burn is guaranteed styling; sidecar is switchable and accessible. *Surfaces:* `skills/create/captions`; caption import/export in filmcraft.

**cps / graphemes** — caption reading speed in characters per second, counted in graphemes (user-perceived characters), not code points — scripts like Devanagari overcount by code point. *Surfaces:* `skills/create/captions` (the floors table).

**SDH (subtitles for the deaf and hard of hearing)** — captions that add speaker labels and non-speech annotations `[sound]`, `[music]`. *Surfaces:* `skills/create/captions`.

**Safe zones** — the screen areas platform UI (progress bars, buttons, search fields) covers; content that matters must stay inside the safe area. *Surfaces:* `skills/create/vertical` (9:16 pixel figures).

## Cinematography & framing

**Shot sizes** — the vocabulary of framing distance: extreme wide → wide → medium → close-up → extreme close, plus **insert** (a detail shot) and **screen-fill**. Each size has a job: close-ups are where emotion lives; wides establish where we are. Alternating sizes at cuts keeps consecutive shots from reading as identical. *Surfaces:* shot composition rules in `skills/create/animation-fundamentals`; retention craft ("alternate shot sizes") in `skills/backends/filmcraft`.

**Rule of thirds** — placing subject and eyelines on third-lines of the frame instead of dead center; the default composition grid. *Surfaces:* staging doctrine in `skills/create/animation-fundamentals`.

**Headroom / lead room** — space above a subject's head (too much floats them, too little crops) and space in the direction they look or move (lead), so the frame breathes forward. *Surfaces:* framing rules in `skills/create/animation-fundamentals`; face-safe framing in `skills/create/vertical`.

**180-degree line** — keep the camera on one side of an imaginary line between two subjects, or screen direction flips and disorients. *Surfaces:* continuity doctrine in editing references; `skills/create/filmcraft-editing`.

**30-degree rule** — two shots of the same subject should differ by ≥30° of angle or ≥1.2× size, or the cut reads as a jump cut. *Surfaces:* punch-in convention above; `skills/create/filmcraft-editing`.

**Screen direction** — the consistent left/right direction of movement and gaze across cuts; left-to-right reads as forward and powerful. *Surfaces:* staging rules in `skills/create/animation-fundamentals`.

**Push-in / dolly** — moving the camera toward the subject for emphasis or reveal; a **whip pan** is an ultra-fast pan used as a transition; a **dolly zoom** changes distance while warping perspective for unease. *Surfaces:* camera-move vocabulary in motion packs; `skills/create/animation-fundamentals`.

**Rack focus** — shifting focus between foreground and background in one shot to redirect attention without a cut. *Surfaces:* camera vocabulary; pairs with `M.track` depth cues.

**Depth of field (f-stop)** — how much of the frame is in focus; wide apertures (small f-numbers) blur backgrounds and isolate subjects. *Surfaces:* shot overrides vocabulary in motion/backend doctrine.

**180-degree shutter** — the convention of exposing each frame for half its duration (shutter angle 180°), giving the "cinematic" amount of motion blur. Astalene reproduces it with `--subframes 4` masters. *Surfaces:* `engine/seek-render.mjs --subframes`.

**Parallax** — nearer layers moving faster than far ones; the depth cue that makes 2D scenes read as 3D. *Surfaces:* layered `#stage` compositions; motion packs.

**Contre-jour** — shooting into the light source so subjects silhouette; a lighting decision that a grade cannot fake. *Surfaces:* lighting vocabulary; color-grading's "capture owns the image" doctrine.

## Motion & animation

**Easing** — the speed curve of a movement. Entrances ease out (fast then settle); linear is for holds, not entrances — it reads mechanical. *Surfaces:* `style.enter-linear` (error), `style.easing-families` (≤2 families per film); the easing vocabulary table in `skills/create/animation-fundamentals`.

**Spring / damping ratio (ζ)** — a physical model of motion: ζ 1.0 never overshoots, 0.7–0.85 is "premium", below ~0.3 is cartoon. Astalene's tone cells set a `damping_min`. *Surfaces:* `config/tone-cells.json`; motion-kit spring presets (`M.MORPH FAST SLOW SOFT CAM SNAP`).

**Tone cell** — a named bundle of motion parameters (base unit, easing family, stagger rhythm, overshoot budget, damping) that defines a film's motion feel: playful, premium, corporate, energetic, or custom. *Surfaces:* `style/MOTION.json` `tone`; `style.tone-unknown-key`; `config/tone-cells.json`.

**Overshoot** — how far a movement travels past its target before settling. Budgeted per tone cell (premium ≈ 0.02, energetic ≈ 0.12). *Surfaces:* `overshoot_budget` in tone cells; `style.*` lint.

**Stagger** — sequencing repeated elements (list rows, letters) with small delays instead of moving them as one block. *Surfaces:* `M.stagger`; `stagger_rhythm_ms` in tone cells.

**Anticipation** — a small move opposite to the action right before the action (wind up before throw). Without it, motion reads mechanical. One of the twelve principles. *Surfaces:* `skills/create/animation-fundamentals` (each principle carries a test).

**Follow-through / overlapping action** — parts of a subject settle at different rates after the main action stops; if everything eases out simultaneously the scene reads as a slideshow. *Surfaces:* `skills/create/animation-fundamentals`.

**Squash & stretch** — deforming a shape with speed/impact to sell mass; at 1080p "realistic" deformation reads small, so it is exaggerated. *Surfaces:* `skills/create/animation-fundamentals`.

**Hold / freeze** — a stretch of screen time with nothing changing. Short-form doctrine freezes nothing over ~1 s; the board warns past 5 s per section without declared hold intent. *Surfaces:* `board.pacing-flat`; `style.hold-budget`; `hold_discipline` in tone cells.

**Ken Burns** — the slow pan/zoom over a still image; the standard way stills participate in a film without becoming wallpaper. *Surfaces:* holds catalog in `skills/create/motion-graphics`.

**Motion on twos** — animating at half the frame rate (a new drawing every 2 frames) for a hand-made feel; legitimate only as a declared choice. *Surfaces:* `skills/create/motion-graphics`.

**Kinetic type** — text animated as motion (letter entrances, word-level emphasis) rather than displayed. *Surfaces:* block starter set (`bottom-up-letters`, `caption-editorial-emphasis` in `assets/blocks/STARTER.md`).

**Reading-time budget** — how long text must hold to be read: roughly 2–3 s for 1–3 words, hard ceiling 5 s per section without declared hold intent. *Surfaces:* board import warnings; `skills/backends/hyperframes`.

## Music

**BPM** — beats per minute; sets the beat grid and the pace ceiling of a composition. *Surfaces:* `engine/synth-music.py --bpm`; `config/genre-defaults.json`.

**Key / mode** — the pitch set a piece uses. Mode changes character at the same key (minor-with-strong-dominant reads "determined"; pure minor reads "sad"). *Surfaces:* `--key Am` in synth-music; `skills/create/music-direction/references` (modal harmony, modes cheatsheet).

**Conveyance rule** — music must carry something the picture does not already say; a cue that duplicates the on-screen mood is noise with a melody. *Surfaces:* `skills/create/music-direction` (usage doctrine).

**Seed (generation)** — the integer that makes local generation reproducible: same workflow + seed + prompt = same asset. *Surfaces:* ComfyUI generation ledger in `skills/backends/comfyui`; `assets/gen/`.

## The astalene machine

**Gate** — a named human decision (brief, concept, board, look, final). An event recorded in the ledger, not a status. Production never runs past a missing gate. *Surfaces:* `astalene gates request|approve|reject|require`; `docs/GATES.md`.

**Packet** — the review bundle a gate request stages: contact sheet, diff vs the previous review, machine findings, checklist. Approving binds the packet. *Surfaces:* `plan/packets/<stage>-NNN/`.

**Pin** — the hash-bound artifact set an approval commits to; `gates require` re-verifies the whole upstream chain against its pins, so drift re-gates. *Surfaces:* `docs/GATES.md`.

**Ledger** — `plan/json/gates.log.jsonl`, append-only. Requests, approvals, rejects, and the attest trail are the authorship record; nothing is overwritten. *Surfaces:* `ledger.*` findings; `gates status`.

**Provenance** — how an approval happened: `tty` (typed by the human in their terminal) or `agent-attested` (the agent recording what the human said — second-hand, visible in status). *Surfaces:* `gates approve --attest`; status output.

**Finding (envelope)** — the machine-instrument output shape: `{code, severity, message, fix, at?, evidence?}`; exit 1 iff an `error`. Instruments emit findings; they never issue verdicts — the human judges. *Surfaces:* every `--json` flag; namespaces `probe.* board.* sync.* style.* …`.

**IR (timeline.json)** — the intermediate representation every backend compiles from and every instrument reads; additive schema changes only. *Surfaces:* `schemas/timeline.schema.json`; `plan/json/timeline.json`.

**board.xlsx / board.json** — the human plans in the spreadsheet; the machine reads the generated JSON. Hand-editing board.json is futile — the next `astalene board` import overwrites it. *Surfaces:* `astalene board <dir>`; `board.*` findings.

**Backend** — the swappable authoring engine behind one IR: `hyperframes` (HTML+GSAP blocks), `seek` (deterministic code-drawn pages), `assembly` (cutting existing footage). *Surfaces:* `timeline.json` `backend` field; `skills/backends/*`.

**Scene** — one section of a film: its own folder, page, audio, and render, compiled from the board and authored under the scene contract. *Surfaces:* `scenes/<id>/`; `astalene compile`; `skills/core/SCENE-CONTRACT.md`.

**Contact sheet** — a grid of frames from a still set or render. The agent cannot watch video; the sheet is its eyes — read before every claim of done. *Surfaces:* `astalene sheet`; the QA order in `skills/core`.

**Draft vs master** — cheap iteration render (JPEG frames, `--fast`, crf23) vs delivery render (PNG→BT.709 chain, subframes 4, crf18, loudness-verified). Blur quality is never judged on a draft. *Surfaces:* `astalene draft|master`; the QA order.

**seek(t) purity** — the rule that a frame is a pure function of time `t`: no randomness, no clock, no state across seeks. It is what makes determinism checks and cheap stills possible. *Surfaces:* `astalene check`; `skills/core` page contract.

**Sync substrate** — what a film declares its cuts sync to: `beat`, `word`, or `speech`. Review measures sync against the declared substrate. *Surfaces:* `audio.sync` in the IR; `config/genre-defaults.json`; `review-video` / `sync.*` findings.

**Subframes** — rendering intermediate frames between output frames to reproduce shutter-accurate motion blur on masters. *Surfaces:* `--subframes 4`; gotcha ledger #5 in `skills/core`.

## Sources

Entries decode terms used across `PROCESS.md`, `skills/core`, `skills/backends/*`, and `skills/create/*` — the linked skill is canonical for each term.
Vendored depth per domain (each file carries its source, license, and adaptation note) lives in `skills/teach/references/`:

- editing: `picture-editing.md`, `cut-craft.md` (adapted, MIT — claude-video-editing-skills, creator-generalist)
- delivery: `mix-and-loudness.md`, `delivery-qc.md`, `platform-specs.md` (adapted, MIT — creator-generalist, claude-video-editing-skills)
- camera: `camera-and-lighting.md`, `shot-types.md` (adapted, MIT — creator-generalist, agent-video-toolkit)
- motion: `motion-craft.md` (adapted, MIT — agent-video-toolkit; itself crediting HyperFrames, Apache-2.0)

Music composition depth: `skills/create/music-direction/references/` (CC BY 4.0, vendored with attribution).
