# A Ferro library

Checks and tests a library on a Mac with Apple silicon.

```yaml
name: ferro
on:
  push: { branches: [main, develop] }
  pull_request: { branches: [main, develop] }
permissions:
  contents: read
jobs:
  ferro:
    uses: Helms-AI/ferro-workflows/.github/workflows/ferro-ci-lib.yml@v1.6.0
    with:
      workflows-ref: v1.6.0
      ferro-version: "0.5.2"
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
2. Gets the repositories named in `deps`.
3. Checks that `VERSION`, your version file and the changelog agree.
4. Checks that `src` and `tests` hold only `.ferro` files.
5. Checks the Rulebook files, if you have them.
6. Checks the interface code with `ferro-architect`, if you ask for it.
7. Installs the Ferro version you name, and the packages in `package.lock`.
8. Runs `ferro check`, `ferro test`, and your own commands.

## Inputs

| Input | Default | What it does |
| --- | --- | --- |
| `ferro-version` | `0.5.0` | Pinned Helms-AI/ferro release version (without leading v) |
| `deps` | empty | Space-separated pinned sibling repos (owner/repo@ref, e.g. Helms-AI/ferro-theme@v0.1.0) |
| `atomic-guard` | `false` | Run ferro-architect audit-atomic --json . during verify |
| `runs-on` | `"macos-15"` | Runner JSON expression for the verify job. atomic-guard needs macOS. |
| `architect-version` | `0.5.0` | Pinned Helms-AI/ferro-plugger ferro-architect release version (without leading v) |
| `version-file` | empty | Optional .ferro source file that must declare the VERSION string |
| `pure-ferro-dirs` | `src tests` | Space-separated directories restricted strictly to *.ferro files |
| `build-cmd` | empty | Optional build command run after ferro test |
| `smoke-cmd` | empty | Optional smoke-test command run after build-cmd |
| `check-rulebook` | `true` | Run node .rules/sync.mjs --check when present |
| `workflows-ref` | `v1` | Ref of Helms-AI/ferro-workflows for policy guard |

The default `ferro-version` is older than the newest one, so name the one you use.

## Use another repository beside yours

```yaml
      deps: Helms-AI/ferro-theme@v0.3.1 Helms-AI/ferro-ui@v0.7.2
```

Each one lands next to your own folder, as `../ferro-theme`. Write the owner, the name and a tag or branch.
