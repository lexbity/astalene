# skills/teach — gate primers (the human-facing layer)

What this namespace is: one markdown primer per gate stage
(`gates/<stage>.md`), included by `gates request` in the review packet
(`plan/packets/<stage>-NNN/primer.md`, hash-verified like every artifact)
and printed inside the "Forward to the human" block. It teaches the human
what they are deciding and decodes the jargon the checklist will use —
at the decision that uses it.

Conventions (differ from SKILL.md doctrine on purpose):

- **Plain markdown, no frontmatter.** This is packet/console text for
  humans, not agent doctrine; the engine reads it as a read-only input,
  exactly like pack `EVALS.md` rubrics. The engine never writes here.
- **One file per stage, named after the stage** (`brief`, `concept`,
  `board`, `look`, `final`). Absent file = no primer, silently (fail
  soft, like rubrics).
- **Short.** The primer prints inside the gate block: keep it under
  ~35 lines. Decode, survey options, link out — never lecture.
- **No CLI syntax.** The packet already prints the approve command;
  the primer explains the decision, not the mechanics.
- **Never judge.** Teaching is option presentation. Taste is the
  human's; the agent-judge protocol was removed in v5 and primers
  must not become a covert verdict. `PROCESS.md` "explicit absences".

Craft doctrine stays canonical in `skills/create/*` and
`skills/backends/*`; primers decode and link (single source, no drift).
The option space survey lives in `docs/CRAFT.md`, jargon decoding in
`docs/GLOSSARY.md` — primers point at them instead of repeating them.
