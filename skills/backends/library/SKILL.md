---
name: astalene-library
description: >
  Asset library + ingest doctrine: raw footage/audio tracks are INGESTED (cuts
  detected, receipt generated), registered in the workspace library, and
  referenced from boards/scenes as lib:<item>#cutNN. Cuts are DISCOVERED from
  material, never authored in pre-production; the sheet is a receipt. A-roll
  (spine) vs B-roll (context/transitions) is a per-use role. Read with skills/core.
---

# astalene × library (owned material: footage, audio, motion)

Not everything is generated on the spot. The workspace library
(`<ws>/library/{footage,audio,motion}/<item>/`) is the human's pre-made side;
generation (ComfyUI) is the made-to-order side; both meet as the same thing
the assembler consumes — an item reference.

## The principle: cuts are discovered, not authored

A recording contains its cuts. `astalene library add` runs ingest (scene
boundaries for footage, silence segmentation + onsets for audio) and emits the
receipt (`cuts.json`) — a RECEIPT for what the material contains, sha-pinned
to the source. Humans annotate the receipt (`overlay.json`: labels, selects,
notes — re-ingest never touches it); they never author boundaries blind.

- **`"use": "cut"` (default)** — the item is raw; references cite `lib:<item>#cutNN`
  or `lib:<item>@label`.
- **`"use": "raw"`** — DESIGNATED whole-use (an already-edited clip, a finished
  music bed): references cite `lib:<item>`; cut citations are errors.

## A-roll vs B-roll — a per-use role

`role: "a"` (spine: core storytelling, owns the timing, cuts on meaning) vs
`role: "b"` (context/transitions: sits over continuing audio — the voice never
pauses). The role lives on the REFERENCE; the same clip is A-roll in one film
and B-roll in another. Items carry a `role_hint` from registration as the
default. Board doctrine: B-roll rows must sit over an A-roll/audio span.

## Usage

```bash
astalene library add <ws> track.mp4 --kind footage --role-hint a --tags flavite,pour
astalene library add <ws> vo-raw.wav --kind audio --tags vo        # ingest splits takes
astalene library add <ws> lower-third/ --kind motion               # code-gen: hash pin + git tag
astalene library list <ws> --json
astalene library resolve <ws> "lib:<id>#cut02"
```

Projects resolve `lib:` refs via `library.root` in timeline.json (or the
nearest workspace marker). At plan time the item's source materializes into
`assets/lib/` (idempotent by sha) and the filmcraft plan trims via boundaries —
the human still finishes in filmcraft.

## Motion items: hash pin + git tag

A motion item is a code-generated composition folder. Registration records the
content hash AND a git tag (`lib/<id>-<sha8>`) when the item lives in a repo —
both, because a composition is code (tag = the commit lineage) and an asset
(hash = the bytes that rendered).

## Pipeline placement

Footage can arrive at ANY point — ingest makes it legible whenever it lands,
then pre-production plans over what's real:

```
library add (ingest → receipt) → board rows cite lib:<item>#cutNN (role a|b)
  → GATE 2 approves the plan over real, named material
  → scenes[]/edit sheet resolve → assembly → filmcraft → human finish
```

The old "edit genre" framing is retired: cutting tracks is infrastructure
(ingest), footage scenes are available to EVERY film, and genre packs keep
owning craft (pacing, retention, structure).
