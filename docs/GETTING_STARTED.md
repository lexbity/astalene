# Getting started

**Audience:** new users installing astalene.
**Purpose:** get a working install, a first project, and a fix for common environment problems.
**Prerequisites:** a Linux machine (packaged installs) or a checkout with Node.js ≥22.

## Prerequisites

| Tool | Version | Needed for | Notes |
|---|---|---|---|
| Node.js | ≥22 | CLI, engine, manager build | declared in `package.json` `engines` |
| ffmpeg + ffprobe | any recent build | render, mux, probe, QC | must be on `PATH` |
| Chromium | any recent build | HTML frame capture | system Chromium, the Playwright build, or `AST_CHROME` |
| Python | ≥3.9 | music synthesis, onset detection | plus numpy |
| numpy | importable by Python | audio stages | `astalene setup` can install it |
| ComfyUI | optional | local image, video, and audio generation | only after the look gate |
| filmcraft, soundcraft, gridcraft | optional | NLE assembly, mixing, board editing | MCP servers wired by `workspace` |
| Rust + Tauri v2 deps | optional | desktop manager development | not needed for the CLI |

## Install

### From a source checkout

```bash
git clone https://github.com/lexbity/astalene.git
cd astalene
npm i
```

### From a package

The release pipeline produces a `.deb`, an `.rpm`, an Arch package, an AppImage, an AUR recipe, and a qualified tarball.
Packaged installs are built for Linux x86_64.
The exact artifact names come from the release page; the commands below use placeholders.

```bash
# Debian / Ubuntu
sudo apt install ./astalene_<version>_linux_amd64.deb

# Fedora / RHEL
sudo dnf install ./astalene-<version>.x86_64.rpm

# Arch Linux
sudo pacman -U astalene-<version>-1-x86_64.pkg.tar.zst

# AppImage
chmod +x astalene-<version>-x86_64.AppImage
./astalene-<version>-x86_64.AppImage

# Tarball
tar xzf astalene-<version>-linux-x86_64.tar.gz
./astalene-<version>-linux-x86_64/bin/astalene
```

[TODO: confirm the published artifact names and the AUR package name on the release page]

## Environment setup

### 1. Check the environment

```bash
node config/env-doctor.mjs
```

The doctor is the dependency graph.
Each check has an id, a status, and a per-distro fix command:

| Status | Meaning |
|---|---|
| `ok` | present and usable |
| `warn` | optional tool absent |
| `miss` | required tool absent |
| `fail` | present but wrong (for example Node.js < 22) |
| `skip` | not applicable here |

`--json` prints the same graph as a machine contract; the CLI, CI, setup, and the desktop manager consume it.

### 2. Fix the automatic layer

```bash
node bin/astalene.mjs setup
```

`setup` may run `npm ci`, install the Playwright-managed Chromium, and `pip install --user numpy`.
Use `--dry-run` to see the commands first, or `--only npm,chromium,numpy` to limit the work.

System packages stay advisory: the doctor prints the command, and you run it yourself.
`setup` never uses `sudo`.

### 3. Install system packages if the doctor asks

The doctor prints the command for your distribution, for example:

```bash
# Debian / Ubuntu
sudo apt-get install -y ffmpeg chromium fonts-dejavu-core fonts-noto-cjk python3 python3-numpy
```

The exact line depends on your distribution and is printed by the doctor.

## Environment variables

All variables are optional overrides.

| Name | Required | Default | Description |
|---|---|---|---|
| `AST_CHROME` | No | auto-detected | Path to a Chromium binary; checked first by renders, stills, and the doctor |
| `COMFY_URL` | No | `http://127.0.0.1:8188` | ComfyUI endpoint for generation and the doctor probe |
| `COMFY_REFETCH` | No | unset | Set to any value to re-fetch generated artifacts even when the output path exists |
| `AST_NO_NET` | No | unset | Set to `1` to refuse network record/off during renders; replay is still allowed |
| `AST_STEP_LOG` | No | unset | Path for the durable step trace written while a plan executes |
| `AST_FILMCRAFT_CMD` | No | discovered | stdio command for the filmcraft MCP server |
| `AST_FILMCRAFT_URL` | No | discovered | URL for the filmcraft MCP server |
| `AST_SOUNDCRAFT_CMD` | No | discovered | stdio command for the soundcraft MCP server |
| `AST_SOUNDCRAFT_URL` | No | discovered | URL for the soundcraft MCP server |
| `AST_GRIDCRAFT_CMD` | No | discovered | stdio command for the gridcraft MCP server |
| `AST_GRIDCRAFT_URL` | No | discovered | URL for the gridcraft MCP server |

The MCP variables follow one pattern: `AST_<ID>_CMD` or `AST_<ID>_URL`, where `<ID>` is the server id.
They override what `workspace` discovers from your existing agent configs.

## Your first project

```bash
node bin/astalene.mjs new demo
```

This scaffolds `projects/demo` with the standard layout.
From there the pipeline is:

1. Write the brief and request the brief gate: `node bin/astalene.mjs gates demo request brief`.
2. Approve it as the human: `node bin/astalene.mjs gates demo approve brief --note "..."`.
3. Edit `projects/demo/plan/board.xlsx`, then import it: `node bin/astalene.mjs board demo`.
4. Request and approve the board gate.
5. Compile the board into scene scaffolds: `node bin/astalene.mjs compile demo`.
6. Author the scenes, then render a draft: `node bin/astalene.mjs draft demo`.
7. Open the look gate with the draft, approve it, then render the master: `node bin/astalene.mjs master demo`.
8. Deliver: request the final gate.

[GATES.md](GATES.md) explains packets, pins, and what each approval records.
[PROCESS.md](../PROCESS.md) is the full production map.

## Agent workspace

One command emits a workspace with skills, instructions, and MCP wiring:

```bash
node bin/astalene.mjs workspace ~/videos/my-ws --project promo
```

Supported coding agents come from the registry in `config/agents.mjs`: zcode, Claude Code, OpenCode, Codex CLI, and Mistral Vibe.
Check what is detected with:

```bash
node bin/astalene.mjs agents
```

Open the workspace in your agent and point it at `AGENTS.md` and `skills/core/SKILL.md`.

## Verify the install

```bash
node config/env-doctor.mjs          # required checks green (warnings are optional tools)
node bin/astalene.mjs gates examples/fixture status   # CLI + gate ledger work
npm test                            # engine test suite
```

## Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| `node: command not found`, or the doctor reports Node.js `fail` | Node.js missing or older than 22 | install Node.js ≥22; on Debian/Ubuntu use the nodesource line the doctor prints |
| Doctor reports `ffmpeg` / `ffprobe` `miss` | ffmpeg not installed | install ffmpeg with your package manager |
| Render fails with no Chromium | Chromium not found | run `astalene setup`, or set `AST_CHROME` to a Chromium binary |
| Doctor reports `fonts` `miss` | fewer than 100 fonts, or no fontconfig | install fontconfig plus DejaVu and Noto CJK fonts |
| `numpy` not importable | numpy missing for the system Python | run `astalene setup`, or install the distro package |
| `comfy` shows `warn` | ComfyUI is not running | optional; start ComfyUI or set `COMFY_URL` |
| `lock.busy` | another astalene process holds the project lock | wait, or pass `--lock-timeout <ms>`; a stale lock is stolen after the timeout |
| `ledger.corrupt-line` | a line in `gates.log.jsonl` is not valid JSON | repair or restore that line; the ledger fails loud by design |
| `board: no spreadsheet at ...` | `plan/board.xlsx` is missing | edit the board in Excel or LibreOffice, or pass a spreadsheet path |
| `check is the seek-backend gate` | ran `check` on a hyperframes project | use `astalene lint <dir>` instead |
| `hyperframes CLI not installed` | npm dependencies are missing | run `npm i` |
| `status: no timeline.json` | the project is not compiled yet | run `astalene board` and `astalene compile` first |
