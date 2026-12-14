---
name: astalene-filmcraft-editing
description: >
  Editorial-selection doctrine for footage projects: what to keep, what to
  cut, and why — intentionality, show-don't-tell, shot sequences, utilization.
  The judgment layer above skills/backends/filmcraft (the mechanics playbook).
  Distilled from public editing-craft breakdowns (MKBHD editing-team method)
  and claude-video-editing-skills (MIT). Read with skills/core.
---

# astalene filmcraft editing (editorial selection)

The backend skill owns *how* to cut in filmcraft. This pack owns *what survives the
cut*. Editing is decision-making: a pile of small calls that either serve the story or
spend the audience's attention on nothing.

## 1. Show, don't tell (the worst thing an edit can do)

Never let the audience be told what they could watch. Passage of time = a sequence of
parallel shots whose content transforms (same framing, worsening state). Progress =
a recurring motif that visibly builds (a counter climbing, a pyramid assembling).
Use the audience's subconscious sense of accumulation: motifs give them a mountain to
climb. In astalene terms: motif beats are board sections with a `motion[]` intent that
recurs; transformations are same-length sections with changing content. **Test**: find
the one line of VO that states what a sequence could show — cut the line or add the
sequence.

## 2. Too much vs too little footage (the two problems)

- **Too much** → subtraction is the craft: sync/selects first (library cuts.json is the
  receipt of what the material contains), keep drafts of everything (the ledger pins
  them — nothing is lost by cutting), and apply the audience-value test: does the
  audience care about this, or does it lead them away from the point?
- **Too little** → supplement honestly: archive footage (LABELLED as archive — set the
  expectation, never pretend), generated inserts (ComfyUI, brief-gated), or motion
  graphics carrying the explanation (the platform's home turf). Never lie in the edit:
  if the visual isn't from the claimed moment, the film says so.

## 3. Shot sequences and match cuts (the montage grammar)

A shot sequence is 3–5 clips of one action, equal length, each starting mid-motion so
the motion flows across the cuts — it moves the story forward AND works as a hook.
Match on action cuts a third into the move so the eye carries over. Match cuts on
shape/colour/movement are chosen by eye on the contact sheet (no auto match-cut search
exists — that is a human/agent judgment at the board). Compile holds the boundary
arithmetic; the board decides the rhythm. **Test**: scrub the sequence — does motion
carry across every cut without a visual stall?

## 4. Utilization awareness (what the footage is doing)

Track what got used: the library's cuts.json receipts + board `refs[]` make over/under-
use visible. One asset carrying five sections is a monotony smell (and a rights smell if
it's licensed); a strong unused cut is either a missed opportunity or correctly killed —
decide which, on purpose. Roles help: A-roll = spine, B-roll = context/transitions; if
context outweighs spine, the film is stalling. **Test**: list each asset and its section
count; explain any asset with ≥3 sections and any fully-unused strong select.

## 5. Hand-offs stay honest

When the edit passes stages (cut → color → sound), each stage's findings and changes are
evidence, not verdicts: packets carry sheets, probe results and doctrine prompts; the
human approves. A colorist/mixer note that arrives as "just trust me" is out of process.

## The editor's position

The editor is at the end of the pipeline: upstream problems surface here. Name them
upward — a bad-capture problem is a capture note, not an edit hack ("you can't edit
your way around poor planning"). Fresh eyes are the cheapest fix: hand the packet to
someone who didn't build it before the final gate.

Depth (borrowed corpus, sourced + adapted): `skills/teach/references/editing/picture-editing.md`
(Rule of Six, ASL bands, interview/doc workflow, multi-take selection, notes rounds, ethics)
and `skills/teach/references/editing/cut-craft.md` (hook/pacing, measured joins, beat sync).
