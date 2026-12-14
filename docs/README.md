# astalene documentation

**Audience:** anyone using or contributing to astalene.
**Purpose:** find the right document for your task.
**Prerequisites:** none.

## Index

| Document | What it covers | Audience |
|---|---|---|
| [GETTING_STARTED.md](GETTING_STARTED.md) | Install, environment variables, first project, troubleshooting | New users |
| [CLI.md](CLI.md) | Command surface, flags, exit codes, JSON output | Users and agents |
| [GATES.md](GATES.md) | Gate stages, ledger, packets, pins, attestation | Creators and agents |
| [CRAFT.md](CRAFT.md) | The option space: genres, backends, looks, audio, captions, delivery | New users and creators |
| [GLOSSARY.md](GLOSSARY.md) | Craft jargon decoded: what terms mean, why they matter, where astalene surfaces them | Everyone |
| [ARCHITECTURE.md](ARCHITECTURE.md) | Components, data model, integrations, decisions | Developers |
| [CONTRIBUTING.md](CONTRIBUTING.md) | Dev setup, style, commit and PR conventions | Contributors |
| [TESTING.md](TESTING.md) | Test suites, fixtures, structural gates | Contributors |
| [DEPLOYMENT.md](DEPLOYMENT.md) | Release pipeline, packaging targets, rollback | Maintainers |
| [../PROCESS.md](../PROCESS.md) | End-to-end production process | Everyone |
| [../AGENTS.md](../AGENTS.md) | Contributor notes for coding agents | Agents |
| [../CHANGELOG.md](../CHANGELOG.md) | Version history | Everyone |
| [../CODE_OF_CONDUCT.md](../CODE_OF_CONDUCT.md) | Community standards | Everyone |

## Reading paths

- **New user:** [GETTING_STARTED.md](GETTING_STARTED.md) → [CLI.md](CLI.md) → [GATES.md](GATES.md) → [PROCESS.md](../PROCESS.md).
- **Craft learner:** [CRAFT.md](CRAFT.md) → [GLOSSARY.md](GLOSSARY.md) → [PROCESS.md](../PROCESS.md) → the genre packs under [`skills/create/`](../skills/create).
- **Agent operator:** [PROCESS.md](../PROCESS.md) → [`skills/core/SKILL.md`](../skills/core/SKILL.md) → [GATES.md](GATES.md).
- **Contributor:** [ARCHITECTURE.md](ARCHITECTURE.md) → [CONTRIBUTING.md](CONTRIBUTING.md) → [TESTING.md](TESTING.md).
- **Release maintainer:** [DEPLOYMENT.md](DEPLOYMENT.md) → [CHANGELOG.md](../CHANGELOG.md).

## Conventions

- Every document is Markdown, lives in this repository, and links with relative paths.
- A `[TODO: ...]` marker means the fact is not known yet; it is never a guess.
- A `[ASSUMED]` marker means a convention was assumed, not verified from the code.
