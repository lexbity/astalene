# Getting started

**Audience:** video creators and operators installing astalene
**Purpose:** take a fresh machine to a working first project, then tell you where to go next
**Prerequisites:** a terminal, a workstation (Linux is the packaged platform), and about 10 minutes

## 1. Prerequisites

| Tool | Version | Needed for |
|---|---|---|
| Node.js | ≥22 | the CLI and the engine (declared in `package.json` `engines`) |
| npm | ships with Node | dependencies |
| ffmpeg + ffprobe | any recent build with x264, libass, zoompan, xfade, loudnorm, tmix, tile, ebur128, prores_ks | render, mux, probe, QC |
| Chromium | any recent build, or the Playwright-managed one | frame capture |
| Python 3 | ≥3.9 | audio synthesis, onset detection |
| numpy | any recent version | Python audio scripts |
| ComfyUI | optional | local image, video and audio generation after the look gate |
| filmcraft, soundcraft, gridcraft | optional | NLE assembly, mixing, spreadsheet editing through your agent |
| Rust + Tauri v2 dependencies | optional | building the desktop manager |

`[ASSUMED]` Linux is the packaged target. The environment doctor also carries macOS and Windows fix hints, but those paths are not release-tested.

## 2. Install

### From source (always available)

```bash
git clone https://github.com/lexbity/astalene.git
cd astalene
npm i
```

You now have the CLI at `bin/astalene.mjs`. Run it as `node bin/astalene.mjs <command>` or install a convenience link:

```bash
npm link
astalene doctor
```

### Packaged installs

The release pipeline builds deb, rpm, Arch, AppImage and AUR artifacts; install the one for your system from the GitHub releases page. The npm package is a separate channel `[TODO: confirm whether the npm package is published]`. [`RELEASING.md`](RELEASING.md) documents how each artifact is produced.

### Desktop manager (optional)

```bash
cd manager
cargo build --manifest-path src-tauri/Cargo.toml
./src-tauri/target/debug/astalene-manager
```

On Wayland, if WebKit logs GBM buffer allocation failures, launch with `WEBKIT_DISABLE_DMABUF_RENDERER=1`.

## 3. Check the environment, then set it up

```bash
node config/env-doctor.mjs        # human table with per-distro fix commands
node bin/astalene.mjs setup       # fixes the Node/Python layer automatically
node bin/astalene.mjs doctor --json
```

The doctor is the dependency graph, and its JSON shape is a machine contract (additive changes only). Each row has an id and one status:

| Status | Meaning | What you do |
|---|---|---|
| `ok` | present and usable | nothing |
| `warn` | optional tool absent | nothing, unless you need that stage |
| `miss` | required tool absent | run the printed fix command |
| `fail` | present but wrong (for example old Node, missing ffmpeg codecs) | run the printed fix command |
| `skip` | not applicable here | nothing |

System-layer fixes are advisory: the doctor prints them and you run them. `setup` may touch only the Node and Python layer (npm dependencies, Chromium, numpy). It never runs sudo.

Required check ids: `node`, `npm`, `ffmpeg`, `ffmpeg-features`, `ffprobe`, `chromium`, `playwright-core`, `hyperframes`, `fonts`, `python`, `numpy`. Optional ids: `comfy`, `freevideo`, `filmcraft`, `soundcraft`, `gridcraft`.

## 4. Environment variables

All are optional; defaults work on a normal install.

| Name | Default | Used by | Description |
|---|---|---|---|
| `AST_CHROME` | system Chromium paths, then the Playwright cache | capture | path to a Chromium binary |
| `COMFY_URL` | `http://127.0.0.1:8188` | ComfyUI stage | endpoint for local generation |
| `COMFY_REFETCH` | unset | ComfyUI fetch | re-fetch outputs that were already fetched |
| `AST_NO_NET` | unset | `check`, renders | `1` permits replay only, with zero outbound sockets |
| `AST_STEP_LOG` | unset | plan execution, scene build | path for the JSONL step log |
| `AST_FILMCRAFT_URL` | unset | doctor | probe a filmcraft MCP URL instead of a stdio command |
| `AST_<SERVER>_CMD` / `AST_<SERVER>_URL` | discovered from agent configs | workspace, agents | wire filmcraft, soundcraft or gridcraft explicitly |
| `AST_SESSION_ID` | `OPENCODE_SESSION_ID`, else the process id | gate provenance | identity recorded on approvals |
| `AST_PLATFORM` | adopted config, then the repo | desktop manager | platform directory the manager drives |
| `AST_BASELINE_RECORD` | unset | baseline test | write the current environment fingerprint to a file |
| `CI_SLOW` | unset | tests | `1` waives wall-time assertions on slow machines |

Release-only variables (`AST_QUALIFIED_ARCHIVE`, `AST_QUALIFIED_DIR`, `NPM_TOKEN`, `NPM_PUBLISH`) belong to [`RELEASING.md`](RELEASING.md).

## 5. First project

The intended workflow is agent-operated. Create a workspace and a first project:

```bash
node bin/astalene.mjs workspace ~/videos/my-ws --project my-first-video
```

That command emits `AGENTS.md` doctrine, per-agent skill links and MCP config, a `.astalene-workspace.json` marker, and `projects/my-first-video/`. Then open `~/videos/my-ws` in your coding agent and send:

> Read AGENTS.md and skills/core/SKILL.md, run doctor && setup, then start stage 0 (brief) for projects/my-first-video.

The agent follows [`../PROCESS.md`](../PROCESS.md): brief → concept → board → author → produce → deliver, stopping at each human gate. You edit `board.xlsx` and approve packets; the agent does the rest.

Prefer to drive it yourself? Create and inspect a project directly:

```bash
node bin/astalene.mjs new my-first-video
node bin/astalene.mjs gates my-first-video status
```

Project files and what each one is: [`CLI.md`](CLI.md#project-directory). Gate commands and the review protocol: [`GATES.md`](GATES.md).

## 6. Verify the install

Run the pure suite first:

```bash
npm test
npm run lint
bash scripts/gates.sh
```

Then a real render smoke test:

```bash
node engine/check.mjs examples/fixture/index.html
node engine/seek-render.mjs examples/fixture/index.html /tmp/smoke.mp4 --fast --fps 30 --duration 6
node engine/probe.mjs /tmp/smoke.mp4 --expect width:1920,height:1080,fps:30,dur:6,faststart:yes
```

A green probe and an `ok` doctor mean the toolchain is assembled.

## 7. Troubleshooting

| Symptom | Likely cause | Fix |
|---|---|---|
| `MISS node` or a Node version error | Node older than 22 | install Node 22+; the doctor prints the distro command |
| `MISS chromium` | no system browser and no Playwright cache | set `AST_CHROME`, or run `npx -y playwright install chromium` |
| `MISS numpy` | pip refused on a distro-managed Python (PEP 668) | install the distro package named by the doctor |
| `FAIL ffmpeg-features` | distro ffmpeg lacks a codec or filter | install a complete ffmpeg build |
| `MISS fonts` | too few fonts, or no CJK face | install DejaVu and Noto CJK via the doctor command |
| `warn comfy` | ComfyUI is not running | start it, or ignore it if you do not generate media |
| `warn filmcraft` / `soundcraft` / `gridcraft` | agent-side MCP not discoverable | verify the `mcp__<server>` tools in your agent session, or pass `--<server>-cmd` to `workspace` |
| hyperframes browser missing | the managed browser was never installed | `node_modules/.bin/hyperframes browser ensure` |
| Draft renders differ between runs | known `--fast` multi-worker capture nondeterminism | use `--workers 1` for byte-stable drafts; see [`upgrades/UPGRADE-hyperframes.md`](upgrades/UPGRADE-hyperframes.md) §6 |
| Manager webview shows GBM errors on Wayland | WebKit GPU buffer allocation | launch with `WEBKIT_DISABLE_DMABUF_RENDERER=1` |
| Gate command reports `lock.busy` | another astalene process holds the project lock | wait, or rerun with a larger `--lock-timeout` |

If a row does not help, include the command, its output, and `node config/env-doctor.mjs --json` in an issue.

## 8. Next steps

- [`../PROCESS.md`](../PROCESS.md) — the full production spine.
- [`GATES.md`](GATES.md) — what you approve and how the ledger records it.
- [`CLI.md`](CLI.md) — every command and flag.
- [`../skills/core/SKILL.md`](../skills/core/SKILL.md) — the doctrine your agent loads first.
