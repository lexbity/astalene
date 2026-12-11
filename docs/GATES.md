# Review gates

**Audience:** creators approving work, and agents requesting it
**Purpose:** explain the human-gate protocol, the ledger, and the exact commands
**Prerequisites:** a project with a `plan/timeline.json` ([`GETTING_STARTED.md`](GETTING_STARTED.md))

## What a gate is

A **gate** is a checkpoint that must pass before the next production stage. A **human gate** needs a person's approval, recorded in the ledger. Automated pass/fail checks are **structural checks** (`lint`, `check`, `scripts/gates.sh`), not gates in this sense.

The five stages, in order: `brief`, `concept`, `board`, `look`, `final`.

A gate is an event, not a state. Nothing is overwritten: requests, rejections, re-approvals and generation picks all stay in the ledger, and current state is derived from the latest event per stage.

The judge is the human. The platform's job is to make evidence cheap — packets carry machine findings (probe, motion QC, cue verification, assembly check) and doctrine prompts, never a machine verdict. The agent-judge protocol was removed in v5: a judge sketched by the same author as the work judges inside its own framing.

## The ledger

`plan/gates.log.jsonl` holds one JSON event per line. Appends are `write → fsync → close`, and the CLI answers only after the file is closed, so the record survives a crash or `kill -9` right after a command returns.

| Event | Written by | Meaning |
|---|---|---|
| `request` | `gates request <stage>` | A packet was staged for review. |
| `approve` | `gates approve <stage>` | The human approved a packet; its artifacts are pinned. |
| `reject` | `gates reject <stage>` | The human sent it back with a note. |
| `gen-pick` | `gates pick` | The human chose among generated candidates. |

Events carry `stage`, `at`, `by`, `origin`, `packet`, `pins`, `note`. Ledgers written before v4 may contain `verdict` events and `verdict_override` notes; those still parse (they color nothing) but no command writes them.

A corrupt JSON line fails loudly as `ledger.corrupt-line` with its line number; repair it by hand, never skip it. Unknown but valid event kinds are ignored by the derived state.

## Packets

`gates request <stage>` builds `plan/packets/<stage>-NNN/`:

- a contact sheet or stills of what is being reviewed,
- a diff against the previous review,
- the probe report (final),
- a checklist of what the human must check, mixing derived findings with doctrine prompts,
- `packet.json`, which hashes everything the packet names.

Approving binds the packet. If a staged artifact or the packet changes afterwards, approval is refused.

## Pins

An approval binds **pins**: the exact artifact set for that stage, by sha256.

| Stage | Pins |
|---|---|
| `brief` | `plan/brief.md` |
| `concept` | `plan/concepts.md` |
| `board` | `plan/board.xlsx`, `plan/board.json` |
| `look` | `finish/draft.mp4`, `index.html`, `plan/board.json` |
| `final` | the IR-declared master (default `finish/video.mp4`) |

`gates require <stage>` walks the whole upstream chain and re-verifies every pin. It also re-checks that `board.json` still matches `board.xlsx`. Editing the composition after look approval re-gates it, by design.

## Approving

```mermaid
stateDiagram-v2
  [*] --> Pending
  Pending --> Requested: gates request
  Requested --> Rejected: gates reject
  Rejected --> Requested: revise, then request again
  Requested --> Approved: gates approve
  Approved --> [*]
```

The packet prints a checklist — machine findings and doctrine prompts. Play the draft or master, glance the sheet, then approve in your own terminal. Reject with a note when it is wrong: the note is the feedback the next packet answers.

## Provenance

Interactive acts run in the human's terminal and record `origin: tty`. Agents run non-interactively, so an agent may only **attest** what the human said:

```bash
gates <dir> approve <stage> --packet <name> --attest "what the human said"
```

That records `origin: agent-attested`, second-hand and visible in `status`. Non-interactive approval without `--attest` is refused. `--by` or `AST_SESSION_ID` (falling back to `OPENCODE_SESSION_ID`, then the process id) names the actor.

`tty` is evidence, not cryptography: it raises the cost of lying past the honest path.

## Concurrency and durability

All mutating gate operations (`request`, `approve`, `reject`, `pick`, `migrate`) hold `.astalene-lock/` in the project directory.

- The lock is a `mkdir` atomic; `holder.json` records `{pid, cmd, at}`.
- Waiters poll every 100 ms, up to `--lock-timeout` (default 120 s), then fail with `lock.busy` naming the holder.
- A lock whose holder pid is dead and which is older than 60 s is stolen with a printed warning.
- An orphaned lock directory with no holder record is stolen after 60 s.
- Locks are advisory and local-filesystem only. There is no multi-host locking.

## Commands

| Command | Flags | Purpose |
|---|---|---|
| `gates <dir> status` | | Derived state per stage, provenance, pick. |
| `gates <dir> request <stage>` | | Stage a packet and print its checklist. |
| `gates <dir> approve <stage>` | `--packet <name>`, `--pick <slug>`, `--note`, `--attest`, `--by` | The human act; pins the packet. |
| `gates <dir> reject <stage>` | `--note "why"`, `--packet <name>`, `--attest` | Send it back with feedback. |
| `gates <dir> require <stage>` | | Verify the upstream chain and every pin. |
| `gates <dir> pick` | `--batch <id>`, `--picked <id1,id2>`, `--note` | Record the human's choice among generated candidates. |
| `gates <dir> migrate` | | Convert a v1 `timeline.json` `gates[]` ledger, one shot. |

`concept` approval also requires `--pick <slug>`.

## Reading status

```text
status: <project> — ledger plan/gates.log.jsonl
  ✓ brief    approve  2026-01-01T00:00:00Z  you·tty
  ▸ concept  staged concept-001 - awaiting human
  · board    pending
```

`astalene status <dir>` adds cues, style, assembly, net, pack and adoption sections. `--json` returns the same data as findings.

## Related

- [`CLI.md`](CLI.md) — the rest of the command surface.
- [`../PROCESS.md`](../PROCESS.md) — where gates sit in the production spine.
- [`../skills/core/SKILL.md`](../skills/core/SKILL.md) — the agent-side doctrine for gates.
