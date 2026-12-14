# astalene

![License: Apache-2.0](https://img.shields.io/badge/license-Apache--2.0-blue)
![Node: >=22](https://img.shields.io/badge/node-%3E%3D22-green)

Imagination is not a dice roll

Why does every video tool want your taste
reduced to a regenerate button?

astalene — a local-first video harness, human-gated, agent-operated. It turns a spreadsheet plan into a finished, verified video on your machine. brief → board → film.
You keep authorship; the agent does the tricky parts; ship the video on your thumbs up.

- **Plan your expression.** The film's plan is a spreadsheet you edit — imagination
  first, render second, avoid a prompt lottery. Timing, gaps, and pacing are checked when
  you import it.
- **Learn the multimedia craft as you go.** At every paused gate, astalene presents the options — genres, looks, sound, delivery — and decodes the jargon where
  it's used: what −14 LUFS means, why faststart matters. It teaches by presenting,
  never by judging taste, so your vocabulary — and with it your awareness — grows with every video made.
- **Work like code review.** The agent drafts and renders you approve, or reject with a note for the next revision
- **Change late without starting over.** every piece
  is pinned and reproducible: your hits stay hits.
- **Keep a brand, reuse it.** The brand library holds palette, type, and motion
  language in one place; adopt it into a project and the style linter flags drift.
- **All made on your machine.** Footage, generation, scoring, the edit, the master —
  nothing is uploaded. Generation is seed-pinned, so any shot can be regenerated
  exactly.
  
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
