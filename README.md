# Videocrafter

Video creation a finger tap away.
Videocrafter is a video creation platform that leverages 
opensource and local-first tooling on your workstation using 
coding agents.

Platform follows a process that is Gated via tooling.

Pre-Production 
- brief 
- concept
- boards (script timeline and sound)

Generation
- HTML based motion graphics
- comfyUI for optional video, audio, image generated assets

Assembly
- assemble the final video to a filmcraft (premire) NLE for rendering and export

```
pre-production (human-gated)          production                          outputs
brief → concept → board → look   →    backends (IR-routed):         →    a) out/video.mp4
 GATE 1   GATE 2   GATE 3              hyperframes (blocks+gsap,        b) filmcraft .fcproj
 reviews: sheets + draft.mp4            default) | seek (procedural)
```


## Gates (how humans author)

A gate is an **event, not a state**. `gates.log.jsonl` is append-only — requests,
rejections, re-approvals, and generation picks are never overwritten, so the ledger
reads as the authorship trail. Approvals bind **pins** (per-stage artifact sets: the
look gate binds the draft *and* the composition that produced it), and `require`
re-verifies every pin plus the whole upstream chain.

- **Packets**: `gates request <stage>` builds a review bundle (`packets/<stage>-NNN/`:
  sheet, diff vs the previous review, probe report, machine-generated "what changed")
  and prints a checklist of what the human must check — derived findings plus doctrine
  prompts — before approving.
- **Provenance**: approve interactively in the human's terminal (origin `tty`), or an
  agent may only *attest* (`--attest "what the human said"` → origin `agent-attested`,
  recorded second-hand). Non-interactive approve without attest is refused.
- `gates migrate` converts v1 `timeline.json gates[]` projects (one-shot).
- `gates pick` records ComfyUI candidate picks (the human selection act) in the ledger.
- **Verdicts (v3)**: a fresh critic's judgment is a `verdict` **ledger event**, not a
  mutable packet file. `videocrafter gates <dir> verdict <stage> --packet <name>
  --ship|--rework [--findings f.json] [--attest "…"]` records `{decision, findings,
  evidence_hash, packet_hash, by: "critic:<session-id>", origin}`. The requirement
  binds at **request time**: packets staged now carry `verdict_required: true` for
  `look`/`final`, and `approve` refuses unless the latest verdict for that exact
  packet is `ship`. A duplicate `(packet, decision)` is refused; a different decision
  supersedes. Escape hatch (never silent): `approve --override-verdict --note "…"`
  records `verdict_override`, shows `⚠ override` in status, and the next packet's
  checklist names it.
- **Durability & concurrency**: ledger appends are `write → fsync → close` before the
  CLI answers; all gate mutations hold a `mkdir`-atomic `.vc-lock/` (poll 100 ms,
  `--lock-timeout` default 120 s, stale steal when the holder pid is dead and >60 s
  old). `lock.busy` names the holder. Locks are advisory and local-FS only.
  `gates status` renders `verdict:ship|rework|–` and `⚠ override` per stage.

## Findings standard (`--json`)

Every analysis instrument (`probe`, `check`, `qc-motion`, `review-video`,
`board-import`, `check`, `status`) emits the same findings envelope on `--json`,
validated against `schemas/findings.schema.json`:

```json
{ "tool": "probe", "project": "fixture", "at": "…",
  "findings": [ { "code": "probe.faststart", "severity": "error",
                  "message": "faststart: moov not before mdat",
                  "fix": "re-master with seek-render --subframes 4 (movflags +faststart)",
                  "evidence": { "moov_offset": 2211849 } } ] }
```

Codes are `namespace.metric`; every `warn`/`error` carries an actionable `fix`;
the process exits 1 iff any finding is an `error`. Human output is unchanged apart
from a trailing `[code]` tag on warn/error lines, so existing scripts keep working.
`videocrafter status <dir> [--json]` prints the gates ladder plus machine-collected
findings; `bash scripts/gates.sh` runs the structural grep gates in CI.

## Usage

```bash
npm i && node config/env-doctor.mjs
node engine/check.mjs examples/fixture/index.html          # determinism gate
node engine/seek-render.mjs examples/fixture/index.html examples/fixture/out/video.mp4 --subframes 4
node engine/probe.mjs examples/fixture/out/video.mp4 --expect width:1920,height:1080,fps:30,dur:6,faststart:yes
node engine/contact-sheet.mjs examples/fixture/out/video.mp4 --frames 12   # look at it
node bin/videocrafter.mjs status examples/fixture --json                    # gates + findings
```

`--alpha` renders a ProRes 4444 .mov with transparency; `--fast` drafts with JPEG capture;
`--range 2-5` renders a subset; `--audio track.wav` muxes with loudnorm.


