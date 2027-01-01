# FerroDesktop

Made for one repository: [FerroDesktop](https://github.com/Helms-AI/ferro-desktop). It tests on macOS, Linux and Windows, and then sends the plugin to the marketplace.

```yaml
name: ferro
on:
  push: { branches: [main, develop] }
  pull_request: { branches: [main, develop] }
permissions:
  contents: read
jobs:
  ferro:
    uses: Helms-AI/ferro-workflows/.github/workflows/ferro-ci-desktop.yml@v1.5.1
    with:
      workflows-ref: v1.5.1
    secrets: inherit
  backmerge:
    needs: [ferro]
    if: github.event_name == 'push' && github.ref == 'refs/heads/main'
    permissions:
      contents: write
      pull-requests: write
    uses: Helms-AI/ferro-workflows/.github/workflows/ferro-backmerge-develop.yml@v1.5.1
    secrets: inherit
```

## What it does

- **Windows:** compiles the Ferro part, and runs the Windows tests.
- **Linux:** tests the packaged program, and uses Firefox with no network.
- **macOS:** compares the command help with the tools, and tries the connection without screen permissions.
- **After a merge:** opens a pull request in the marketplace with the programs that were tested.

It expects FerroDesktop’s own files, such as `ci/test_linux.py`. For your own app, [the plugin workflow](plugin) is a better start.

## Inputs

| Input | Default | What it does |
| --- | --- | --- |
| `marketplace` | `Helms-AI/ferro-marketplace` | Target Ferro marketplace repository |
| `plugin-path` | `plugin` | Path to plugin directory inside ferro-desktop |
| `app-client-id` | `Iv23liEkKfttVocqufEl` | GitHub App client ID for Helms-AI/ferro-marketplace publisher |
| `claude-code-version` | `2.1.339` | Claude Code CLI version used for strict validation |
| `workflows-ref` | `v1` | Ref of Helms-AI/ferro-workflows for policy guard |
