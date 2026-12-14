# Changelog

**Audience:** anyone tracking what changed between versions.
**Purpose:** the version history, newest first.
**Prerequisites:** none.

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- Documentation set under `docs/`: getting started, CLI, gates, architecture, contributing, testing, and deployment.
- Teaching layer: `docs/CRAFT.md` (the option space), `docs/GLOSSARY.md` (craft jargon decoded), gate primers riding review packets (`skills/teach/gates/`), and vendored craft references with per-file attribution (`skills/teach/references/`).
- Desktop manager: per-project review inbox (inline reading and feedback editing, flags, search, bulk gen-pick, light/dark themes) deciding only through the CLI.
- `gates approve|reject|pick --via manager`: the manager decision channel, recording origin `manager` (session-token gated, same evidence class as tty).

### Changed

- eslint ignores the gitignored `devdocs/` working tree; the manager UI build adds esbuild + CodeMirror 6 (bundled into `manager/ui/vendor/`).
- Sound-craft doctrine numbers refreshed from the vendored corpus (filmcraft split edits, sound-design density, soundcraft loudness floor, animation spring ratios).

### Fixed

- Manager UI crash that blanked the original interface (classic-script global collision); stale doc references to the removed legacy v2 assemble shim (`engine/assemble-plan.mjs`).

## [0.2.0]

The current version declared in `package.json`.

[TODO: add the release date and backfill the entries for this and earlier versions from git history]

<!--
Entry format:
### Added | Changed | Deprecated | Removed | Fixed | Security
- One line per user-visible change.
-->
