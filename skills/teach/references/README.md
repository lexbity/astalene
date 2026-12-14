# skills/teach/references — the borrowed depth layer

What this tree is: vendored craft references, one domain per directory, harvested from
MIT-licensed public skill repos (reviewed locally under gitignored `devdocs/` during the
harvest; origins are identified by name + license in each file's header). Each file
carries a `> **Source:**` header naming the origin repo, license, copyright, and exactly what
was adapted. That is the attribution discipline — same pattern as
`skills/create/music-direction/references/` (CC BY 4.0).

Harvest rules (see `devdocs/` sweeps):

- **No license, no borrow.** MIT/CC-BY only; the `remotion-official/` subtree (upstream Remotion
  license unverified) is excluded.
- **Excise on borrow:** TTS narration legs, cloud-generation pipelines, agent-judge/critic loops
  (keep their look-for checklists, never their verdicts), tool command blocks.
- **Craft stays, tools go.** Numbers marked *(convention)* in the sources are working practice,
  not measured law.
- Authored astalene material stays in skills/ and docs/ — this tree holds borrowed depth only.

## Router (consult when)

| File | Domain | Consult when |
|---|---|---|
| [`editing/picture-editing.md`](editing/picture-editing.md) | editing & edit theory | choosing cuts (Rule of Six), pacing/ASL bands, interview/doc workflow, picture lock, notes rounds, edit ethics |
| [`editing/cut-craft.md`](editing/cut-craft.md) | editing & pacing | hook/pacing rules, smooth joins (the measured explainer-Short study), beat sync, vertical framing, export settings |
| [`delivery/mix-and-loudness.md`](delivery/mix-and-loudness.md) | sound & delivery | the mixer's order, EBU R128/Spotify/YouTube loudness, ducking numbers, lossy headroom, de-essing, panning |
| [`delivery/delivery-qc.md`](delivery/delivery-qc.md) | delivery | the finishing QC checklist (what probe covers vs what eyes cover), known automation limits |
| [`delivery/platform-specs.md`](delivery/platform-specs.md) | delivery | per-platform frames/limits/loudness/safe zones, subtitle grammar, chapter rules, NLE interchange |
| [`camera/camera-and-lighting.md`](camera/camera-and-lighting.md) | cinematography | camera moves with numbers (cut rate, parallax, lens), contre-jour/lighting checks, DoF + 180°-shutter finish |
| [`camera/shot-types.md`](camera/shot-types.md) | cinematography | the shot-type grammar (which shot for which job) + camera-parameter vocabulary |
| [`motion/motion-craft.md`](motion/motion-craft.md) | motion & animation | move/ease/stagger numbers, spring damping ratios, read times, transitions with a cause, the "looks generated" blacklist |

## Astalene bridges (authored glue — where borrowed numbers meet the platform)

- **Board ↔ ASL:** `board.xlsx` rows imply the rhythm; `board.asl` / `board.pacing-flat` warn;
  the genre ASL table in `editing/picture-editing.md` is the reference the warnings encode.
- **Probe floors ↔ loudness:** master −14 LUFS / TP −1.5 / LRA 11 is the YouTube/social row of
  the delivery tables; `probe` verifies ±1 LU. See `delivery/mix-and-loudness.md`.
- **Tone cells ↔ springs:** `damping_min` / `overshoot_budget` in `config/tone-cells.json` are
  the ζ vocabulary of `motion/motion-craft.md` under house names.
- **Beat grid ↔ cues:** `frames = t · BPM / 60` is the cue contract; the round-once drift rule
  applies to `cues resolve`.
- **Subframes ↔ 180° shutter:** `--subframes 4` masters implement the shutter-accurate finish.
- **House rules ↔ "looks generated":** `config/house-rules.json` bans the structural subset;
  the full aesthetic blacklist rides the look gate as judgment, not lint.

Depth for music composition already lives in `skills/create/music-direction/references/`.
