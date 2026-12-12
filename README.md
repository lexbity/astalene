# astalene

![License: Apache-2.0](https://img.shields.io/badge/license-Apache--2.0-blue)
![Node: >=22](https://img.shields.io/badge/node-%3E%3D22-green)

**Audience:** anyone evaluating or using astalene.
**Purpose:** what astalene is, what it gives you, and how to start.
**Prerequisites:** none to read; Node.js ≥22, ffmpeg, Chromium, and Python 3 for the quick start.

astalene is a local-first video creation platform: a coding agent authors and renders video on your workstation, and you approve every stage that matters.

You bring the brief and the taste; astalene brings the pipeline.
That pipeline is gated pre-production, a deterministic HTML renderer, ffmpeg QC, and a handoff to the filmcraft editor.
Everything runs on your machine, and every approval is recorded in an append-only ledger.

## What you get

- **You stay the author.** Five human gates (brief, concept, board, look, final) record what you approved.
  Hashes bind the exact artifacts you reviewed, so later edits cannot slip past you.
- **Agents fill the gaps.** One command emits an agent-ready workspace with skills, instructions, and MCP wiring for zcode, Claude Code, OpenCode, Codex CLI, and Mistral Vibe.
- **Proof before delivery.** Determinism checks, contact sheets, probe expectations, motion analysis, and cue verification come before the final gate as machine findings, not verdicts.
  Judgment stays with you.
- **Optional local generation.** ComfyUI supplies images, clips, and audio once a brief exists to drive it.
  Nothing is sent to a cloud service.
- **Reusable brands.** A brand library keeps palette, type, and motion language in one place; adopt one into a project and the style linter flags drift.
- **Two outputs.** A rendered `mp4` and a filmcraft `.fcproj` for finishing.

## Quick start

1. Clone and install.

   ```bash
   git clone https://github.com/lexbity/astalene.git
   cd astalene
   npm i
   ```

2. Check your environment.

   ```bash
   node config/env-doctor.mjs
   ```

3. Fix the automatic layer.

   ```bash
   node bin/astalene.mjs setup
   ```

4. Create an agent-ready workspace with a first project.

   ```bash
   node bin/astalene.mjs workspace ~/videos/my-ws --project promo
   ```

5. Open `~/videos/my-ws` in your coding agent and say: "Read AGENTS.md and skills/core/SKILL.md, then start stage 0 (brief) for projects/promo."

The agent follows [`PROCESS.md`](PROCESS.md): brief → concept → board → author → produce → deliver, stopping at each gate for you.
Prefer to drive it yourself?
Every step is a CLI command; see [`docs/CLI.md`](docs/CLI.md).

## Prerequisites

| Tool | Needed for | Notes |
|---|---|---|
| Node.js ≥22 | CLI, engine, manager build | declared in `package.json` `engines` |
| ffmpeg + ffprobe | render, mux, probe, QC | any recent build |
| Chromium | frame capture | system Chromium or the Playwright-managed build |
| Python ≥3.9 + numpy | music synthesis, onset detection | only for audio stages |
| ComfyUI | optional local media generation | post-look-gate only |
| filmcraft, soundcraft, gridcraft | optional NLE assembly, mixing, board editing | MCP servers wired by `workspace` |
| Rust + Tauri v2 deps | desktop manager development | not needed for the CLI |

`node config/env-doctor.mjs` prints the dependency graph with per-distro fix commands.
`setup` may fix the Node and Python layer automatically; system packages stay advisory and are left for you to install.
Packaged installs (deb, rpm, Arch, AppImage, AUR) are covered in [`docs/GETTING_STARTED.md`](docs/GETTING_STARTED.md).

## Usage examples

```bash
node bin/astalene.mjs new demo                  # scaffold projects/demo
node bin/astalene.mjs gates demo status         # where the project stands
node bin/astalene.mjs draft demo                # draft render + motion sheet
node bin/astalene.mjs probe demo                # check the rendered media
node bin/astalene.mjs master demo               # gated master render
node bin/astalene.mjs status demo --json        # gates + findings as one envelope
```

## Documentation

- [`docs/README.md`](docs/README.md) — the full index, with a reading path per audience.
- [`docs/GETTING_STARTED.md`](docs/GETTING_STARTED.md) — install, setup, environment variables, first project.
- [`docs/GATES.md`](docs/GATES.md) — how review and approval work.
- [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) — how the system is put together.
- [`docs/CONTRIBUTING.md`](docs/CONTRIBUTING.md) and [`docs/TESTING.md`](docs/TESTING.md) — working on the code.

## License

Apache-2.0. See [`LICENSE`](LICENSE).
