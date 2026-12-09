# astalene

Video creation a finger tap away.
astalene is a video creation platform that leverages 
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

## Usage

```bash
npm i && node config/env-doctor.mjs        # the dependency graph (--json for machines)
node bin/astalene.mjs setup            # auto-fix the node/python layer (system tools stay advisory)
node bin/astalene.mjs agents           # coding-agent support matrix (zcode, claude-code, opencode)
node bin/astalene.mjs workspace ~/videos/my-ws --project promo   # agent-ready workspace
node engine/check.mjs examples/fixture/index.html          # determinism gate
node engine/seek-render.mjs examples/fixture/index.html examples/fixture/out/video.mp4 --subframes 4
node engine/probe.mjs examples/fixture/out/video.mp4 --expect width:1920,height:1080,fps:30,dur:6,faststart:yes
node engine/contact-sheet.mjs examples/fixture/out/video.mp4 --frames 12   # look at it
```

`--alpha` renders a ProRes 4444 .mov with transparency; `--fast` drafts with JPEG capture;
`--range 2-5` renders a subset; `--audio track.wav` muxes with loudnorm.

## Releases

`docs/RELEASING.md` — tag → qualified archive (`scripts/release`: lint+tests+doctor, vendored
runtime `node_modules`, packaged-tree smoke) → deb / rpm / archlinux (goreleaser repackage)
→ AppImage (pinned appimagetool) → AUR render → draft GitHub release. npm is the source for
`npx astalene`; system packages declare their deps so installing satisfies most doctor rows.

## Desktop manager

`manager/` — Tauri v2 shell over the CLI (one codebase: every command runs
`node <platform>/bin/astalene.mjs`). Environment (doctor table + fixes),
Setup (automatic layer only), Projects (agent-ready workspace emission).
Dev: `cd manager && cargo build --manifest-path src-tauri/Cargo.toml`, then run
`src-tauri/target/debug/astalene-manager`. It resolves the platform from
`AST_PLATFORM`, the adopted config (`~/.config/astalene-manager/platform.json`),
or the repo itself. On Wayland sessions launch with
`WEBKIT_DISABLE_DMABUF_RENDERER=1` when WebKit logs GBM buffer allocation
failures (GPU-state dependent; the flag forces safe software webview rendering).



