# A Rulebook hub

Checks the repository that holds the shared rules for agents.

```yaml
name: ferro
on:
  push: { branches: [main, develop] }
  pull_request: { branches: [main, develop] }
permissions:
  contents: read
jobs:
  ferro:
    uses: Helms-AI/ferro-workflows/.github/workflows/ferro-ci-rulebook-hub.yml@v1.6.0
    with:
      workflows-ref: v1.6.0
```

## What it checks

- `rulebook-hub.json` can be read, and has what it needs.
- Each pack, rule and policy that it names is there.

## Inputs

| Input | Default | What it does |
| --- | --- | --- |
| `workflows-ref` | `v1` | Ref of Helms-AI/ferro-workflows for policy guard |
