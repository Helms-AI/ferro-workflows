# A plugin

Builds and tests a plugin. After a merge to `main`, it sends the new version to the marketplace as a pull request.

```yaml
name: ferro
on:
  push: { branches: [main, develop] }
  pull_request: { branches: [main, develop] }
permissions:
  contents: read
  packages: read
jobs:
  ferro:
    uses: Helms-AI/ferro-workflows/.github/workflows/ferro-ci-plugin.yml@v1.6.0
    with:
      workflows-ref: v1.6.0
      ferro-version: "0.5.2"
      plugin-path: plugin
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

## What it does

1. Runs [the guard](guard).
2. Does the same checks as for [a library](library#what-it-does). The check for pure Ferro folders runs only if you name them.
3. Runs your `prebuild` command, then `ferro check` and `ferro test`.
4. Runs the `build` and `test` commands from `plugin/vendor.json`.
5. Checks the plugin with `claude plugin validate --strict`.
6. On `main`: if the version is new, opens a pull request in the marketplace.

## The file it needs

`plugin/vendor.json` names two commands. Either can be empty.

```json
{ "build": "sh build.sh", "test": "sh test.sh" }
```

## Inputs

| Input | Default | What it does |
| --- | --- | --- |
| `ferro-version` | `0.5.0` | Pinned Helms-AI/ferro release version (without leading v) |
| `deps` | empty | Space-separated pinned sibling repos (owner/repo@ref, e.g. Helms-AI/ferro-theme@v0.1.0) |
| `atomic-guard` | `false` | Run ferro-architect audit-atomic --json . during verify |
| `swift-cache-paths` | empty | Space-separated Swift build directories to reuse in pull requests (e.g. hosts/macos-swiftui/.build). Pushes always compile from nothing. |
| `architect-version` | `0.5.0` | Pinned Helms-AI/ferro-plugger ferro-architect release version (without leading v) |
| `plugin-path` | `plugin` | Directory containing .claude-plugin/plugin.json and vendor.json |
| `marketplace` | `Helms-AI/ferro-marketplace` | Target marketplace repository |
| `prebuild` | empty | Optional shell command run at repo root before vendor build |
| `pure-ferro-dirs` | empty | Optional space-separated directories restricted strictly to *.ferro files |
| `version-file` | empty | Optional .ferro source file that must declare VERSION string |
| `install-ferro` | `true` | Install pinned Helms-AI/ferro toolchain and export FERRO_BIN |
| `run-ferro-tests` | `true` | Run ferro check --json . and ferro test . |
| `vendor-on-main` | `true` | Automatically open a vendoring PR on push to main |
| `runs-on` | `"macos-15"` | Runner JSON expression for build/verify/vendor jobs |
| `app-client-id` | `Iv23liEkKfttVocqufEl` | GitHub App client ID for Helms-AI/ferro-marketplace publisher |
| `claude-code-version` | `2.1.339` | Claude Code CLI version used for strict validation |
| `workflows-ref` | `v1` | Ref of Helms-AI/ferro-workflows for policy guard |

## Send a new version

Change the version in the plugin, and merge to `main`. The pull request is called `vendor/<name>-<version>`. If that branch is there already, nothing happens.

It can only send to `Helms-AI/ferro-marketplace`, and it needs [a key](secrets). Somewhere else? Set `vendor-on-main: false`.
