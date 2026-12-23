# Deployment

**Audience:** maintainers cutting a release.
**Purpose:** how a release is qualified, packaged, published, and rolled back.
**Prerequisites:** write access to the repository and release page; Node.js ≥22; a Linux x86_64 host for local qualification.

astalene is a local-first CLI, not a hosted service.
"Deployment" here means producing and publishing installable artifacts.

## Release model

One qualified archive is the release unit.
`scripts/release` produces it; GoReleaser and the AppImage/AUR scripts only repackage it.
Nothing else ships.

```mermaid
flowchart LR
  tag[git tag vX.Y.Z] --> workflow[release.yml]
  workflow --> qualify["scripts/release<br/>lint + tests + doctor + smoke"]
  qualify --> archive["qualified tar.gz<br/>SHA256SUMS · manifest · notes"]
  archive --> goreleaser["goreleaser<br/>deb · rpm · Arch"]
  archive --> appimage["scripts/package-appimage"]
  archive --> aur["scripts/package-aur"]
  goreleaser --> draft["Draft GitHub release"]
  appimage --> draft
  aur --> draft
  draft --> publish["Publish"]
  workflow -. "NPM_PUBLISH=true" .-> npm["npm publish"]
```

## Versioning

- `package.json` `version` is the source of truth.
- Tags use `vX.Y.Z` and must equal `v<package.json version>`.
- A tagged release requires a clean checkout, and the tag must point at the checked-out commit.
- The release script requires a plain `X.Y.Z` semver string.

Update [CHANGELOG.md](../CHANGELOG.md) in the same commit as the version bump.

## Cut a release

1. Land the changes on `main` with a green CI run.
2. Bump `version` in `package.json` and move the `CHANGELOG.md` entries from `Unreleased` to the new version.
3. Commit the release preparation.
4. Tag and push:

   ```bash
   git tag vX.Y.Z
   git push origin vX.Y.Z
   ```

5. Watch the `release` workflow.
6. Review the draft GitHub release, check `SHA256SUMS`, and publish it.
7. Push the AUR package manually if it changed; the SSH key stays with the maintainer.

## Qualify locally

```bash
scripts/release                                  # qualifies the working tree (may be dirty)
scripts/release --tag vX.Y.Z --output artifacts/release
```

The script:

1. Runs lint, the test suite, and the environment doctor.
2. Stages an explicit allowlist of the platform with vendored runtime dependencies (`npm ci --omit=dev`).
3. Adds the launcher, which resolves the tree relative to itself.
4. Writes the release manifest, notes, and `SHA256SUMS`.
5. Packs a pinned tarball and smoke-tests the extracted tree through the launcher.

The output goes under `artifacts/`, never `dist/`, because GoReleaser wipes `dist/`.
The pipeline qualifies `linux-x86_64` only.

## CI/CD pipeline

`.github/workflows/release.yml` runs on `v*` tags:

| Step | What it does |
|---|---|
| Qualify | Installs fonts and numpy, runs `scripts/release --tag ...` |
| Resolve archive | Finds the qualified tarball and its directory |
| Native packages | Runs GoReleaser for deb, rpm, and Arch packages |
| AppImage | Builds the AppImage with a pinned, digest-verified appimagetool |
| AUR render | Renders `PKGBUILD` and `.SRCINFO`; pushing stays manual |
| Draft release | Uploads all artifacts behind one `SHA256SUMS` |
| npm publish | Runs only when the repository variable `NPM_PUBLISH` is `true` |

## Artifacts

| Artifact | Consumer |
|---|---|
| `astalene-<version>-linux-x86_64.tar.gz` | Tarball users; the base for every package |
| `.deb` | Debian and Ubuntu |
| `.rpm` | Fedora and RHEL |
| `.pkg.tar.zst` | Arch Linux |
| `.AppImage` plus `.sha256` | Any Linux distribution |
| `PKGBUILD`, `.SRCINFO` | AUR (`-bin` package) |
| `SHA256SUMS` | Verification of the whole set |
| `release-manifest.json`, `RELEASE_NOTES.md` | Release metadata |

Install commands are in [GETTING_STARTED.md](GETTING_STARTED.md).

## Environment matrix

| Environment | Purpose | Node |
|---|---|---|
| Developer machine | Source checkout, full test suite | ≥22 |
| CI `lint-test` | Pure checks | 26.15.1 |
| CI `e2e` | Real render and toolchain proof | 26.15.1 |
| Release workflow | Qualify and package | 26.15.1 |

## Secrets

| Secret or variable | Used for | Notes |
|---|---|---|
| `GITHUB_TOKEN` | Draft release upload | Provided by GitHub Actions |
| `NPM_TOKEN` | npm publish | Only read when `NPM_PUBLISH=true` |
| AUR SSH key | AUR push | Lives with the maintainer, never in CI |

npm publishing stays off until the package name is confirmed free.

## Post-deploy smoke test

The release script already smoke-tests the extracted tree through the launcher.
After installing a published artifact, verify:

```bash
astalene doctor
astalene gates examples/fixture status
```

Both must succeed before you announce the release.

## Rollback

- **Draft release:** delete it. Nothing was published.
- **Published GitHub release:** mark it broken in the notes and publish a fixed patch release.
  Users can still download the previous artifacts.
- **AUR:** update or revert the package manually and push.
- **npm:** [TODO: decide the unpublish or deprecate policy before the first npm release].

There is no server to roll back.

## Open items

- [TODO: record release and upgrade notes in `docs/upgrades/` once the first release ships]
- [TODO: confirm the target platform matrix beyond Linux x86_64]
- [TODO: decide the release cadence]
