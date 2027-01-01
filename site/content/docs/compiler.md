# The Ferro compiler

Made for [the Ferro language](https://github.com/Helms-AI/ferro). It builds the compiler with itself three times, and checks that the result stops changing.

```yaml
name: ferro
on:
  push: { branches: [main, develop] }
  pull_request: { branches: [main, develop] }
permissions:
  contents: read
jobs:
  ferro:
    uses: Helms-AI/ferro-workflows/.github/workflows/ferro-ci-compiler.yml@v1.5.1
    with:
      workflows-ref: v1.5.1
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

1. Runs [the guard](guard).
2. Checks that the old reference code hasn’t been touched.
3. Checks the Rulebook files.
4. Builds the compiler with an older release, then with the result, then once more. The last two must be the same, byte for byte.
5. Runs the limits on size and speed.

## Inputs

| Input | Default | What it does |
| --- | --- | --- |
| `seed-version` | `0.2.0` | Pinned Helms-AI/ferro release seed version used when ./target/release/ferro (or ./ferro/target/release/ferro) is absent |
| `check-rulebook` | `true` | Run node .rules/sync.mjs --check when present |
| `workflows-ref` | `v1` | Ref of Helms-AI/ferro-workflows for policy guard |

To publish a compiler, see [Release the compiler](release-compiler).
