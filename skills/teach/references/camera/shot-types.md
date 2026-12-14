# Shot types — the grammar of framing

> **Source:** adapted from "agent-video-toolkit" (`.claude/skills/blender/SKILL.md`, "Shots" table),
> MIT License, Copyright (c) 2024 Digital Samba. Adapted for astalene: the solver-specific spec
> fields removed; the shot grammar and camera-parameter vocabulary kept.

The shot type is a storytelling decision before it is a framing one: each type has a job.
In astalene these choices surface in the board (intent/refs columns), the scene composition,
and generated footage direction (`skills/backends/comfyui` prompts for clips).

## The shot table

| type | framing | use for |
|---|---|---|
| wide | subject 3/4 front in the environment | establishing: who, where |
| front wide | subject straight on | endings, titles above the head |
| medium | waist up | gesture: hands, shrugs, explanation |
| close-up | the face | the reaction; emotion lives here |
| side | profile | effort, leaning in, working |
| over-the-shoulder | past the subject toward what they see | what they see: the alert lands |
| insert | a detail isolated (a gauge, a number changing) | the detail the story needs |
| screen-fill | a screen edge to edge, square on | UI/product demo: the interface is the shot |
| pull-out | screen-fill holds, then travels back round the shoulder | arriving at a human after the interface |
| push-in | the reverse: ends on the screen | leaving the human for the interface |
| full | head to toe | body language; can travel with a walk |
| feet | a low travelling insert on the feet | an entrance before the face |
| tilt-up | starts on the feet, holds, tilts to the face | an entrance that ends on identity |
| product | a three-quarter view of a prop, pushing in a little | the object as hero |
| orbit | the camera travels around the prop | showing form and depth |
| reveal | starts edge-to-edge on a screen/card, pulls back to the product view | unveiling a device or card |
| ident | a logo square on, with a known entry and exit | the brand stamp |

Sequencing craft (`skills/create/filmcraft-editing`, `skills/backends/filmcraft`): alternate shot
sizes so consecutive shots differ in scale; a reaction close-up changes the meaning of what came
before it (Kuleshov); a `feet` insert is an entrance before the face — order is a story decision.

## Camera-parameter vocabulary (per shot)

- **dof** — an f-stop: the subject sharp, the room behind soft.
- **lens** — millimetres: ~20 mm wide depth, ~30 mm single subject, ~85 mm compressed and tight.
- **az** — degrees around the subject (0 = straight in front, + = the subject's left).
- **h** — camera height above the target.
- **push** — the fraction of the distance closed during the shot.
- **shake** — handheld drift; ~0.012 m reads as urgency.
- **hold** — seconds the frame stays still before the move (default ~0.4).

Motion rules the parameters live inside: one continuous move beats two cuts inside one set;
camera keys sit ≥ 5-8 frames apart; a bend needs a curved path, not a third key; motivated
handheld has reasons (push, pause, pass, settle). Depth: `references/camera-and-lighting.md`.
