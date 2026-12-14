# Gates

**Audience:** creators approving work and agents preparing reviews.
**Purpose:** how review, approval, and the append-only ledger work.
**Prerequisites:** a project with `plan/json/timeline.json` (see [GETTING_STARTED.md](GETTING_STARTED.md)).

## The five stages

| Stage | What the human judges | Pins recorded at approval |
|---|---|---|
| `brief` | Goal, audience, CTA | `plan/brief.md` |
| `concept` | One mechanism, chosen from the drafted options | `plan/concepts.md` plus the structured pick |
| `board` | The planning spreadsheet | `plan/board.xlsx` and `plan/json/board.json` |
| `look` | The draft render and the composition that produced it | `bin/draft.mp4`, `scenes/index.html`, `plan/json/board.json` |
| `final` | The delivered master | `finish/video.mp4` |

A gate is an event, not a state.
The request, reject, and re-approve trail is the authorship record, and derived state comes from replaying the ledger.

## The ledger

The ledger is `plan/json/gates.log.jsonl`, one JSON event per line, appended with fsync durability.
Nothing is ever overwritten.

Event fields:

| Field | Meaning |
|---|---|
| `event` | `request`, `approve`, `reject`, `gen-pick`, or `verdict` (legacy annotation) |
| `stage` | The gate stage, for stage events |
| `at` | Timestamp |
| `by` | Actor name |
| `origin` | `tty`, `agent-attested`, `migrated`, or another recorded provenance |
| `packet`, `packet_hash` | The reviewed packet and its hash |
| `pins` | Artifact roles, paths, and sha256 hashes bound by the approval |
| `pick` | The concept slug chosen at the concept gate |
| `batch`, `picked` | ComfyUI candidate batch and picked ids |
| `note` | Human feedback or attestation text |

Unknown valid events are ignored.
A corrupt JSON line fails loud with `ledger.corrupt-line`; it is never skipped silently.

## Review packets

`astalene gates <dir> request <stage>` builds a packet at `plan/packets/<stage>-NNN/`.
A packet carries:

- the review sheet,
- a diff against the previous review,
- the probe report,
- a checklist of what the human must check,
- a teach primer (`primer.md`, copied from `skills/teach/gates/<stage>.md`): what this gate decides and what the checklist's craft terms mean.

The checklist combines derived machine findings with doctrine prompts.
The primer teaches the decision; it presents options and decodes jargon, never judges taste.
The genre pack's rubric (if any) joins as checklist items.
It is evidence and reminders, never a machine verdict.

Approval binds the packet.
Tampering with staged artifacts or the packet refuses approval.

## Provenance

| Origin | How it is recorded |
|---|---|
| `tty` | The human runs `approve` or `reject` in their own terminal; a confirm prompt is shown |
| `manager` | The human clicks approve/reject in the desktop manager, which spawns the CLI with `--via manager` and a launch-time session token (`AST_MANAGER_TOKEN` matched against a 0600 file in the manager config dir) |
| `agent-attested` | An agent runs `--attest "what the human said"`; recorded second-hand and visible in status |
| `migrated` | Imported from a legacy `timeline.json gates[]` ledger |

An agent may only attest.
A non-interactive approval without `--attest` or a valid manager session is refused, so the dishonest path does not exist.
Interactive tty evidence raises the cost of lying; it is not cryptography.
The manager channel is the same evidence class: a same-user desktop session pressing an explicit confirm dialog that echoes the pins and checklist, exactly as the tty prompt does.

## Commands

| Command | Who runs it | What it does |
|---|---|---|
| `gates <dir> status` | Anyone | Prints derived state and provenance |
| `gates <dir> request <stage>` | Agent | Builds the packet and stages the request |
| `gates <dir> approve <stage> [--packet <name>] [--pick <slug>] [--note "..."]` | Human | Records the approval; the concept gate requires `--pick` |
| `gates <dir> reject <stage> --note "why" [--packet <name>]` | Human | Records feedback that drives the revision |
| `gates <dir> require <stage>` | Agent or human | Walks the upstream chain and re-verifies pins |
| `gates <dir> pick --batch <id> --picked <id1,id2> [--note "..."]` | Human | Records ComfyUI candidate picks |
| `gates <dir> migrate` | Anyone | Imports a legacy `timeline.json gates[]` ledger |

Common flags:

| Flag | Meaning |
|---|---|
| `--packet <name>` | Target a specific staged packet |
| `--pick <slug>` | The chosen concept (required for concept approval) |
| `--note "..."` | Human feedback, stored on the event |
| `--attest "..."` | The agent's record of what the human said |
| `--via manager` | The desktop manager's decision channel; requires `AST_MANAGER_TOKEN` to match the manager session |
| `--by <name>` | Actor name |
| `--lock-timeout <ms>` | Project lock wait, default 120000 |

## `require` and the chain

`astalene gates require <stage>` does three things:

1. Walks the whole upstream chain and refuses if an earlier stage is not approved.
2. Re-verifies every pin: a changed artifact is drift and blocks.
3. Re-checks that `board.json` matches `board.xlsx`.

Board changes must re-run `astalene board` and re-gate.
The look gate binds the composition as well as the draft, so composition drift re-gates the look.

## Locking

All mutating gate commands hold the coarse project lock in `.astalene-lock/`.

- A busy lock reports `lock.busy`.
- `--lock-timeout <ms>` sets the wait; the default is 120000.
- A stale lock is stolen after the timeout.

## Legacy projects

Older projects kept gates in `timeline.json`.
`astalene gates <dir> migrate` imports them into the event log and upgrades the timeline.
The migration is one-shot; once `gates.log.jsonl` exists, the legacy array must be removed.
