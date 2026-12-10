---
name: astalene-gridcraft
description: >
  Gridcraft backend doctrine: the local spreadsheet surface driven over MCP
  (open/read/search/view board.xlsx). Use for the board stage - preparing
  sections/sound-sheet rows the human reviews, and reading the approved board
  back - WITHOUT ever bypassing board-import or the human gate. Read with
  skills/core.
---

# astalene × gridcraft (the spreadsheet surface)

gridcraft is the programmatic surface for the platform's planning artifact:
`board.xlsx` - THE human planning sheet. It is wired per workspace by
`astalene workspace` (server name `gridcraft`; discovery
`AST_GRIDCRAFT_CMD`). The human owns GATE 2; gridcraft changes what the
human reviews, never what the pipeline consumes.

## The one rule (never bypass the loop)

```
gridcraft edit proposal → HUMAN reviews the sheet (gridcraft viewer or Excel)
  → human approves/rejects at GATE 2 → board-import validates doctrine
  → board.json generated → pins hash board.xlsx
```

An agent may PROPOSE board edits through gridcraft; the HUMAN approves them in
the sheet. `board-import.mjs` re-reads the xlsx file from disk, so unapproved
in-app edits that never reach the file are invisible to the pipeline - which
is the point. `gates require board` re-verifies `board.json ≡ board.xlsx` by
hash; stale proposals die there.

## Doctrine

- **Sections obey the doctrine the import enforces**: no overlaps (error),
  gaps/reading budgets/5s ceiling are warnings with named intents, text
  columns complete. Getting this right in the sheet beats reading warnings.
- **The sound sheet is part of the board.** Cue rows (t, kind, event, spec,
  sync_to, anchor fields) follow the same rule: propose, human reviews, import.
- **Reading is always safe.** Reading/searching the approved board (open,
  read, search, view) to answer "what did the human approve" is encouraged -
  citations beat memory.
- **Round-trips are hash-checked.** After any edit proposal is accepted into
  the file, re-run `astalene board <dir>` (regenerates board.json + cues.json
  intent) and expect re-gating.

## Pipeline placement

```
GATE 2 is the human act - gridcraft makes the REVIEW better, not optional:
  concept GATE 1 ✓ → agent drafts sections (gridcraft proposal or file edit)
  → human reviews the sheet → approve → board-import → board.json + cues.json
  → author (compile → scene work) → look GATE 3 → produce
```
