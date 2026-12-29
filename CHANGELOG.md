# Changelog

All notable changes to `Helms-AI/ferro-workflows` follow [Semantic Versioning](https://semver.org) and [Conventional Commits](https://www.conventionalcommits.org).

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
