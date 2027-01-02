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
    uses: Helms-AI/ferro-workflows/.github/workflows/ferro-ci-plugin.yml@v1.6.0
    with:
      ferro-version: "0.5.0"
      plugin-path: plugin
      marketplace: Helms-AI/ferro-marketplace
    secrets: inherit
  backmerge:
    needs: [ferro]
    if: github.event_name == 'push' && github.ref == 'refs/heads/main'
    permissions:
      contents: write
      pull-requests: write
    uses: Helms-AI/ferro-workflows/.github/workflows/ferro-backmerge-develop.yml@v1.6.0
    secrets: inherit
```

## Available Reusable Workflows (`@v1.6.0` — Immutable SemVer Pins)

Callers pin immutable SemVer tags (`@v1.6.0`, never force-moved floating tags) for reproducible CI, supply-chain safety, and compliance with `ferro-git-safety`.

| Workflow | Profile | Purpose |
| :--- | :--- | :--- |
| `ferro-policy-guard.yml` | `caller` | Standalone thin-caller enforcer (`workflow-policy-guard`) |
| `ferro-ci-lib.yml` | `lib` | SemVer parity, Pure-Ferro check, optional sibling `deps`, `atomic-guard` (`ferro-architect`), `ferro-pkg` fetch, `ferro check`/`test` (`0.5.0`), Rulebook drift |
| `ferro-ci-compiler.yml` | `compiler` | Root/legacy layout auto-detection, `blood/` oracle or zero-`.blood` hygiene check, 3-stage 0-byte fixed point, ratchet checks |
| `ferro-release-compiler.yml` | `compiler` | Idempotent 3-arch (`macos-arm64`, `linux-x86_64`, `linux-aarch64`) native 3-stage fixed-point release pipeline (bundles sibling `ferro-pkg` when `compiler/pkg/main.ferro` exists) with `SHA256SUMS.txt` & GitHub Release publish |
| `ferro-backmerge-develop.yml` | `all` | Automated GitFlow `main` → `develop` back-merge on push after green build (direct push fast path, protected-branch PR create/merge fallback, safe no-op without `develop`) |
| `ferro-ci-plugin.yml` | `plugin` | Optional sibling `deps`, `atomic-guard` (`ferro-architect`), `ferro-pkg` fetch, build/test/strict-validate plugin (`0.5.0`) + automated vendor PR to `Helms-AI/ferro-marketplace` |
| `ferro-ci-desktop.yml` | `desktop` | Multi-OS build/test (macOS ARM64, Linux ARM64, Windows x86_64) + vendor PR |
| `ferro-ci-marketplace.yml` | `marketplace` | Unit tests, catalog parity, gitleaks, vendored-edit guard, release pull request (`git-cliff`) and release tag |
| `ferro-ci-rulebook-hub.yml` | `hub` | Validates `rulebook-hub.json`, packs, rules, and locked policies |

## What runs by itself (`ferro-automation.yml`)

Every hour, this repository runs `ferro-ctl fleet automate` for the whole family. It opens and merges version updates, and keeps one release pull request up to date in each repository. Merging that pull request is the release.

- It signs in as the GitHub App `helms-ai-ferro-automation`. The key is in the environment `automation`, which accepts only `main`.
- It is off while the variable `FERRO_AUTOMATION_CLIENT_ID` is empty. Empty it to stop the automation.
- Its log is public, so it shows counts and no repository names. `ferro-ctl fleet automate` on your computer shows the details.

## One pipeline for every repository (`ferro-pipeline.yml`, from v2)

Each repository describes itself in `ferro.product.json`, so this `ferro.yml` is the same file everywhere. It holds the only version that a repository pins: the compiler, `ferro-kit`, Xcode, Zig and Go come with it. `templates/ferro.yml` holds the copy for each version, and `ferro-ctl update` puts it in a repository.

```yaml
# The same file in every Ferro repository. Do not edit it: ferro-ctl update changes the version.
name: ferro

on:
  push:
    branches: [main, develop]
  pull_request:
    branches: [main, develop]
  workflow_dispatch:
    inputs:
      preview:
        description: Name of a preview to sign and share, such as "Designer Scan"
        type: string
      branch:
        description: Branch to build the preview from
        type: string

permissions:
  contents: write
  pull-requests: write

jobs:
  ferro:
    uses: Helms-AI/ferro-workflows/.github/workflows/ferro-pipeline.yml@v2.8.0
    secrets: inherit
```

| Event | What runs |
| --- | --- |
| Pull request, or push to `develop` | `test`: check versions, test, build and package a preview. `try`: start the Linux and Windows programs on those systems. `verify`: pass only if both did |
| Push to `main` with a new `VERSION` | The same, then build, sign, inspect, publish and open the marketplace pull request |
| Manual run with a preview name | The same as a release, as a prerelease and without the marketplace |

`ferro.product.json` also lists the platforms, so each repository releases its own mix of macOS, Linux and Windows:

```json
"platforms": { "macos-arm64": "ready", "linux-x86_64": "ready", "windows-x86_64": "in-progress" }
```

`ready` platforms must pass, and are released. `in-progress` ones are built and tried, but never block a pull request and are never released.

Every program starts once on its own kind of computer. Longer tests for Linux and Windows go in `platform_tests`, and run there too.

Only the `sign` job sees the signing key. It uses the `release` environment of the calling repository, and never starts a built program. **Set required reviewers on that environment before you add the secrets.** Without them, signing does not wait for approval.

| Secret in the `release` environment | Value |
| --- | --- |
| `FERRO_SIGNING_CERTIFICATE` | Developer ID Application certificate with its key, as a base64 `.p12` file |
| `FERRO_SIGNING_PASSWORD` | Password of that `.p12` file |
| `FERRO_NOTARY_KEY` | Contents of the App Store Connect API key (`.p8`) |
| `FERRO_NOTARY_KEY_ID` | ID of that key |
| `FERRO_NOTARY_ISSUER` | Issuer ID of that key |

A repository can build against a private sibling. Give the marketplace GitHub App access to that sibling, and give the calling repository the organization secret `HELMS_MARKETPLACE_APP_PRIVATE_KEY`. A separate job then reads the sibling with a short-lived, read-only token. It runs no project code, and the other jobs get only the files. This works in private repositories only. Name the sibling with a version tag in `ferro.product.json`. Anyone who can push to the calling repository can read every repository that the app can, so give the app as few as possible.

GitHub offers required reviewers for private repositories only on its Enterprise plan. In a private repository on another plan, let only `main` use the `release` environment. Merging to `main` is then the approval.

An app that signs in to other services can also have `FERRO_OAUTH_<SERVICE>_CLIENT_ID` and `FERRO_OAUTH_<SERVICE>_CLIENT_SECRET`, for `GOOGLE`, `ONEDRIVE`, `DROPBOX` and `BOX`. Signing puts the ones that `ferro.product.json` names into the app. Without them, the app is released without those credentials.

## Local Verification

```sh
node --test test/*.test.mjs
node scripts/workflow-policy-guard.mjs --dir .github/workflows --central-repo --json
node scripts/workflow-policy-guard.mjs --dir ../ferro-acp/.github/workflows --profile plugin --json
```

See [docs/org-enforcement.md](docs/org-enforcement.md) for the GitHub Team org-level enforcement setup (Custom Property + Org Ruleset + App grants).
