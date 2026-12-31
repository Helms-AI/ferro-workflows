# Helms-AI / ferro-workflows

Centralized reusable GitHub Actions workflows and thin-caller policy enforcement for every repository in the **Ferro** family.

## Thin-Caller-Only Contract

Every Ferro repository may contain **only one** workflow file: `.github/workflows/ferro.yml`.
No inline `steps:`, no inline `run:`, and no second bespoke workflow files are permitted.

```yaml
name: ferro
on:
  push: { branches: [main, develop] }
  pull_request: { branches: [main, develop] }
  workflow_dispatch:
permissions:
  contents: read
  packages: read
jobs:
  ferro:
    uses: Helms-AI/ferro-workflows/.github/workflows/ferro-ci-plugin.yml@v1.3.1
    with:
      ferro-version: "0.3.0"
      plugin-path: plugin
      marketplace: Helms-AI/ferro-marketplace
    secrets: inherit
```

## Available Reusable Workflows (`@v1.3.1` — Immutable SemVer Pins)

Callers pin immutable SemVer tags (`@v1.3.1`, never force-moved floating tags) for reproducible CI, supply-chain safety, and compliance with `ferro-git-safety`.

| Workflow | Profile | Purpose |
| :--- | :--- | :--- |
| `ferro-policy-guard.yml` | `caller` | Standalone thin-caller enforcer (`workflow-policy-guard`) |
| `ferro-ci-lib.yml` | `lib` | SemVer parity, Pure-Ferro check, optional sibling `deps`, `atomic-guard` (`ferro-architect`), `ferro-pkg` fetch, `ferro check`/`test` (`0.3.0`), Rulebook drift |
| `ferro-ci-compiler.yml` | `compiler` | Root/legacy layout auto-detection, `blood/` oracle or zero-`.blood` hygiene check, 3-stage 0-byte fixed point, ratchet checks |
| `ferro-release-compiler.yml` | `compiler` | Idempotent 3-arch (`macos-arm64`, `linux-x86_64`, `linux-aarch64`) native 3-stage fixed-point release pipeline (bundles sibling `ferro-pkg` when `compiler/pkg/main.ferro` exists) with `SHA256SUMS.txt` & GitHub Release publish |
| `ferro-ci-plugin.yml` | `plugin` | Optional sibling `deps`, `atomic-guard` (`ferro-architect`), `ferro-pkg` fetch, build/test/strict-validate plugin (`0.3.0`) + automated vendor PR to `Helms-AI/ferro-marketplace` |
| `ferro-ci-desktop.yml` | `desktop` | Multi-OS build/test (macOS ARM64, Linux ARM64, Windows x86_64) + vendor PR |
| `ferro-ci-marketplace.yml` | `marketplace` | Unit tests, catalog parity, gitleaks, vendored-edit guard, `git-cliff` release |
| `ferro-ci-rulebook-hub.yml` | `hub` | Validates `rulebook-hub.json`, packs, rules, and locked policies |

## Local Verification

```sh
node --test test/*.test.mjs
node scripts/workflow-policy-guard.mjs --dir .github/workflows --central-repo --json
node scripts/workflow-policy-guard.mjs --dir ../ferro-acp/.github/workflows --profile plugin --json
```

See [docs/org-enforcement.md](docs/org-enforcement.md) for the GitHub Team org-level enforcement setup (Custom Property + Org Ruleset + App grants).
