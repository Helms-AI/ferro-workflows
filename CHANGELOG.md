# Changelog

All notable changes to `Helms-AI/ferro-workflows` follow [Semantic Versioning](https://semver.org) and [Conventional Commits](https://www.conventionalcommits.org).

## [1.0.3] - 2026-12-29

### Fixed
- `ferro-ci-plugin.yml` and `ferro-ci-desktop.yml`: accept inherited org secret `HELMS_MARKETPLACE_APP_PRIVATE_KEY` alongside explicit `app-private-key` so thin callers using `secrets: inherit` automatically authenticate to `Helms-AI/ferro-marketplace`.

## [1.0.2] - 2026-12-29

### Added
- `ferro-ci-plugin.yml`: separate `install-ferro` input (default `true`) from `run-ferro-tests` so hybrid apps (like `ferro-capture`) always get `FERRO_BIN` installed during `verify` and `vendor` jobs.

## [1.0.1] - 2026-12-29

### Fixed
- `ferro-ci-compiler.yml`: fall back to downloading the pinned `seed-version` release binary (default `0.2.0`) when `./ferro/target/release/ferro` is absent (since `target/` is gitignored).
- `ferro-ci-plugin.yml`: run `inputs.prebuild` after installing the Ferro toolchain and before `ferro check`/`ferro test` so test suites depending on compiled CLI binaries pass cleanly.

## [1.0.0] - 2026-12-29

### Added
- Thin-caller-only workflow policy guard (`scripts/workflow-policy-guard.mjs`) with full `node:test` coverage.
- Centralized reusable GitHub Actions workflows for every Ferro repository archetype:
  - `ferro-policy-guard.yml`
  - `ferro-ci-lib.yml`
  - `ferro-ci-compiler.yml`
  - `ferro-ci-plugin.yml` (includes automated vendoring PRs to `Helms-AI/ferro-marketplace`)
  - `ferro-ci-desktop.yml` (macOS ARM64 + Linux ARM64 + Windows x86_64 + vendoring)
  - `ferro-ci-marketplace.yml`
  - `ferro-ci-rulebook-hub.yml`
- Organization enforcement blueprint (`docs/org-enforcement.md`) for GitHub Team.
