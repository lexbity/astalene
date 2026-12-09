# Releasing astalene

Parley pattern: one qualified producer, everything else repackages or renders
from its archive. The archive is the release unit — packages, the AppImage and
the AUR render all consume it, so every artifact ships the same vetted tree.

## The flow (tag → draft release)

1. Set `package.json` to the release version, commit, tag: `git tag v0.2.0 && git push --tags`.
   A tagged build requires `vX.Y.Z` == `package.json` version and a **clean checkout at HEAD**.
2. CI (`.github/workflows/release.yml`) runs `scripts/release --tag`:
   - lint + tests + `doctor` must be green
   - stages an explicit allowlist (bin, engine, config, schemas, skills, assets,
     examples [pruned of out/stills/frames], probes, docs, LICENSE, lockfile)
   - vendors runtime `node_modules` (`npm ci --omit=dev`) into the tree
   - packs a reproducible tarball (sorted, `mtime` = commit epoch, root 0:0, `gzip -n`)
   - smoke-tests the EXTRACTED tree through the launcher (`doctor --json` ok,
     `new`, `gates status`)
3. goreleaser repackages (never builds) into `.deb` / `.rpm` / archlinux `.pkg.tar.zst`
   with system deps declared per format (ffmpeg, nodejs, python+numpy; chromium
   recommended). Installing the package satisfies most doctor rows.
4. `scripts/package-appimage` builds the AppImage (appimagetool 1.9.1, digest-pinned,
   extracted-run so CI needs no FUSE).
5. `scripts/package-aur` renders the AUR-ready `astalene-bin` repository.
6. All artifacts land on a **draft** GitHub release behind one regenerated
   `SHA256SUMS`. Review the draft, then publish manually.

## Manual channels

- **npm** — publish is gated behind the `NPM_PUBLISH` repository variable
  (`vars.NPM_PUBLISH == 'true'`) and the `NPM_TOKEN` secret. Confirm the package
  name is free first; `npm pack --dry-run` shows the whitelisted contents.
- **AUR** — from a machine whose SSH key is registered for `astalene-bin`:
  ```
  scripts/package-aur --archive dist/release/astalene-<ver>-linux-x86_64.tar.gz --output dist/aur
  git -C dist/aur init && git -C dist/aur add . && git -C dist/aur commit -m "Update to v<ver>"
  git -C dist/aur push ssh://aur@aur.archlinux.org/astalene-bin.git master
  ```

## Local verification (no tag, no CI)

```
scripts/release                                    # artifacts/releases/<prefix>/, local-dirty naming
AST_QUALIFIED_ARCHIVE=artifacts/releases/<prefix>/<prefix>.tar.gz \
AST_QUALIFIED_DIR=artifacts/releases/<prefix> \
  goreleaser release --snapshot --clean --skip=validate   # snapshot packages without a tag
scripts/package-appimage --archive <the archive>
scripts/package-aur --archive <the archive>
```

NB: the qualified archive lives under `artifacts/` on purpose — goreleaser
`--clean` wipes `dist/` (its package output) before the hooks run, and the
archive must survive that.

## Layout

```
scripts/release          qualified producer (the ONLY archive builder)
scripts/goreleaser-prepare  goreleaser hook: archive -> dist/pkgroot
scripts/package-appimage    archive -> AppImage (pinned appimagetool)
scripts/package-aur         archive -> AUR repository render
packaging/launcher/astalene  the shipped launcher (FHS + AppDir uniform)
packaging/aur/PKGBUILD   the AUR template (rendered by package-aur)
.goreleaser.yaml         repackage-only config (builds: skip, release: disable)
```

## Assumptions to revisit

- GitHub owner `lexbity` (from the flavite config) — adjust `homepage`/`url` in
  `.goreleaser.yaml`, `packaging/aur/PKGBUILD`, and `release.yml` if different.
- maintainer strings say "astalene maintainers" — put a real name/email before
  the first public release.
- x86_64 only; aarch64 arrives with the Tauri manager phase (webkit linking makes
  cross-builds non-trivial).
- The desktop manager (`manager/`, Tauri v2) currently resolves its platform via
  `AST_PLATFORM`, the adopted config (`~/.config/astalene-manager/platform.json`),
  or the in-repo dev fallback. Manager releases (goreleaser packaging + platform
  shipped as Tauri resources so app ↔ engine stay in lockstep) are the next
  packaging step; the Tauri bundler or this same qualified-archive flow covers it.
