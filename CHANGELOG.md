# Changelog

All notable changes to `Helms-AI/ferro-workflows` follow [Semantic Versioning](https://semver.org) and [Conventional Commits](https://www.conventionalcommits.org).

## [2.8.0] - 2027-01-02

### Added
- A private repository can build against a private sibling. A separate job reads it with a short-lived, read-only token and runs no project code.
- Releases are signed without a separate approval. Merging to `main` is the approval, and only `main` and `develop` can use the signing key.
- Programs inside plugins that an app carries are signed, so Apple accepts the app.
- `ferro-automation.yml` runs every hour and does the routine work in every Ferro repository: version updates, and one release pull request that is always up to date. People only commit, open pull requests and merge.

### Fixed
- A release of a repository with a `package.lock` failed, because the build did not fetch the locked packages.

## [2.7.0] - 2027-01-02

### Added
- The compiler uses the same pipeline as every other repository. It builds itself on a Mac, and is then tested on Intel and ARM Linux.
- A repository with a plugin can release other programs as archives, with `archive` in `ferro.product.json`.

### Fixed
- Files in an archive have plain names, such as `ferro`, so install commands that unpack one file by name work on Linux.

## [2.6.0] - 2027-01-02

### Added
- A program's archive can hold supporting files beside it, with `archive_files` in `ferro.product.json`.

## [2.5.0] - 2027-01-01

### Added
- A repository can run its own tests on real Linux and Windows computers, with `platform_tests` in `ferro.product.json`.
- A plugin can hold a C library and files from elsewhere in the repository.
- A library can publish files that its build creates, such as a WebAssembly module, with `built_files`.
- `pure_ferro` lists folders that may hold only Ferro files.
- An app can say where it keeps its data with `data_paths`, so that a develop build starts from a copy.

## [2.4.0] - 2027-01-01

### Changed
- Mac apps are tested and built with Xcode 26.3 instead of the runner's default, 16.4. Before, a program that uses Apple's on-device models was built without them, and nothing said so. macOS 26 and later can draw standard controls of these apps in the new style.

## [2.2.0] - 2027-01-01

### Added
- .NET for repositories with a `.csproj`.
- Signing can add sign-in credentials, such as a Google client ID, to an app that asks for them.
- Every job has a time limit, so a stuck test stops by itself.

## [2.1.0] - 2027-01-01

### Added
- Apps can hold background services. A preview gets its own copies, so it never replaces the normal app's services.
- Resource folders keep their path inside the app.
- A command-line program can read its app's keychain items. Signing now uses the certificate's full name, because the rule for this needs the team.

## [2.0.0] - 2027-01-01

### Added
- `ferro-pipeline.yml`: one pipeline that tests, builds, signs and releases every Ferro repository for macOS, Linux and Windows, from `ferro.product.json`.
- `templates/ferro.yml`: the one `ferro.yml` for every repository. It pins one version, and everything else comes with it.
- Go for repositories with a `go.mod`.

### Changed
- The pipeline merges `main` back into `develop` itself, so callers need no second job.
- The policy guard runs from the same commit as the pipeline, so callers pass no `workflows-ref`.

## [1.6.0] - 2027-01-01

### Added
- `ferro-ci-plugin.yml`: optional `swift-cache-paths` input. Pull requests reuse earlier Swift build output, and file times come from file contents so that Swift rebuilds only what changed. Pushes, including releases, still compile from nothing, and the `vendor` job never uses the cache.
- `ferro-ci-lib.yml`: optional `runs-on` input (default `"macos-15"`) and the Linux Ferro toolchain, so portable projects can check pull requests on Linux. `atomic-guard` still needs macOS.
- `test/ferro-ci-speed.test.mjs`.

### Changed
- `ferro-ci-lib.yml` and `ferro-ci-plugin.yml`: a new commit cancels the older run of the same pull request. Pushes are never cancelled.

## [1.5.1] - 2026-12-31

### Fixed
- `ferro-ci-marketplace.yml` (`release` job): no longer starts a separate check run, because GitHub does not count it towards the pull request. The pull request now says to select **Approve workflows to run**. Callers no longer need `actions: write`.

## [1.5.0] - 2026-12-31

### Changed
- `ferro-ci-marketplace.yml` (`release` job): opens or updates one release pull request from `release/marketplace-next` and starts its checks, instead of pushing to protected `main`. It tags the version after that pull request merges.
- Callers must grant `contents`, `pull-requests` and `actions` write, and `scripts/bump.mjs` must only commit (no tag, no push).
- `ferro-ci-marketplace.yml` (`verify` job): runs every `test/*.test.mjs`, not only `vendor.test.mjs`.

## [1.4.0] - 2026-12-31

### Added
- `ferro-backmerge-develop.yml`: reusable GitFlow back-merge workflow (`main` → `develop` on push after successful build) with fail-closed input validation, safe no-op when target branch is absent, idempotent ancestor check, direct-push fast path for unprotected `develop`, and PR create/merge fallback (reusing existing open PRs, never passing `--delete-branch`, failing closed on merge conflicts or missing PR permissions, and deferring if the source branch moved ahead). Supports optional `backmerge-token` / `BACKMERGE_TOKEN` secret override alongside `github.token`.
- `test/ferro-backmerge-develop.test.mjs`: isolated local git + mock `gh` coverage across input validation, missing target branch, ancestor idempotency, direct fast-forward & 3-way merge push, protected target PR create/merge & reuse, merge conflict fail-closed, stale `SOURCE_SHA` deferral, and missing PR permission diagnostics.
- `test/workflow-policy-guard.test.mjs`: coverage for thin-caller `backmerge` jobs pinned to `@v1.4.0`, inline-step rejection on `backmerge`, and central repo allowance of `ferro-backmerge-develop.yml`.

### Changed
- `ferro-ci-lib.yml` and `ferro-ci-plugin.yml`: bump default `ferro-version` from `0.3.0` to `0.5.0`.

## [1.3.1] - 2026-12-31

### Fixed
- `ferro-release-compiler.yml` (`build-macos-arm64`, `build-linux-x86_64`, `build-linux-aarch64`): compile `compiler/pkg` (or legacy `ferro/compiler/pkg`) into `/tmp/ferro-pkg` with matching `--target` triple when `main.ferro` exists, smoke-check `--version`, `chmod +x`, clean stale `/tmp/ferro-pkg` and `/tmp/dist-stage` when absent, and package `ferro-pkg` directly beside `ferro` in every platform release tarball.
- `test/ferro-release-compiler.test.mjs`: executable sandbox coverage for all three architecture `ferro-pkg` build and packaging steps (root layout, legacy `ferro/` layout, absent `compiler/pkg` + stale cleanup, fail-closed build/smoke errors, tarball member ordering, and `+x` permissions).

## [1.3.0] - 2026-12-31

### Added
- `ferro-ci-lib.yml` and `ferro-ci-plugin.yml` (`verify` and `vendor` jobs): extract sibling `ferro-pkg` alongside `ferro` when present in `ferro-v<ver>-<os>-<arch>.tar.gz` (`chmod +x /tmp/ferro-pkg`, cleaning any stale `/tmp/ferro-pkg` when absent so older releases stay 100% compatible).
- `ferro-ci-lib.yml` and `ferro-ci-plugin.yml` (`verify` and `vendor` jobs): run `"$FERRO_BIN" pkg fetch --frozen` with `GH_TOKEN: ${{ github.token }}` before prebuild/check/test when `package.lock` exists at repo root and sibling `ferro-pkg` is executable.
- `test/ferro-pkg-ci.test.mjs`: isolated TDD coverage for sibling `ferro-pkg` extraction, stale helper cleanup, conditional `pkg fetch --frozen`, `GH_TOKEN` propagation, fail-closed fetch errors, step ordering, and `@v1.3.0` thin-caller policy compliance.

## [1.2.0] - 2026-12-30

### Added
- `ferro-ci-lib.yml` and `ferro-ci-plugin.yml`: optional `deps` input (space-separated pinned sibling repos `owner/repo@ref`, validated fail-closed with zero org hardcoding and cloned cleanly into `../<repo>`).
- `ferro-ci-lib.yml` and `ferro-ci-plugin.yml`: optional `atomic-guard` (`default: false`) and `architect-version` (`default: "0.5.0"`) inputs that download the pinned pure-Ferro `ferro-architect` release tarball + `SHA256SUMS.txt`, verify SHA-256 fail-closed (`shasum -a 256 -c`), and run `ferro-architect audit-atomic --json .`.
- `test/ferro-ci-lib-atomic.test.mjs`: live TDD test coverage for default `ferro-version`, multi-org `deps` cloning & adversarial rejection, fail-closed SHA-256 + `audit-atomic` execution, and zero ad-hoc scripts under `scripts/`.

### Changed
- `ferro-ci-lib.yml` and `ferro-ci-plugin.yml`: bump default `ferro-version` from `0.2.0` to `0.3.0`.

## [1.1.0] - 2026-12-30

### Added
- `ferro-release-compiler.yml`: reusable multi-arch compiler release workflow (`preflight`, `build-macos-arm64`, `build-linux-x86_64`, `build-linux-aarch64`, `publish`) with idempotent tag checks, 0-byte 3-stage self-hosting fixed point on all 3 architectures, native Linux tests, `SHA256SUMS.txt` verification, `CHANGELOG.md` notes extraction, and automated GitHub Release creation.
- Unit & executable shell test coverage in `test/ferro-release-compiler.test.mjs` and `test/workflow-policy-guard.test.mjs` (verifying caller `release` job with `permissions: contents: write`, clean root layout, legacy `ferro/` fallback, idempotency, and fail-closed hygiene checks).

### Changed
- `ferro-ci-compiler.yml`: auto-detect root `compiler/drive` and `./target/release/ferro` (with fallback to legacy `ferro/compiler/drive` and `./ferro/target/release/ferro`) and enforce zero `.blood` files when `blood/` is absent while preserving `HEAD:blood == origin/upstream-blood^{tree}` checks when `blood/` is present.
- `scripts/workflow-policy-guard.mjs`: also detect list-item inline `- run:` directives inside nested job blocks.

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
