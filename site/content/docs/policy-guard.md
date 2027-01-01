# Only the guard

Runs [the guard](guard) as a workflow, with nothing else.

```yaml
jobs:
  guard:
    uses: Helms-AI/ferro-workflows/.github/workflows/ferro-policy-guard.yml@v1.6.0
    with:
      workflows-ref: v1.6.0
```

Every other workflow here runs the guard first, so you need this only for a repository with no Ferro code.

## Inputs

| Input | Default | What it does |
| --- | --- | --- |
| `repo-profile` | `caller` | Expected Ferro workflow profile (compiler, lib, plugin, desktop, marketplace, hub) |
| `central-repo` | `false` | Set true only when validating Helms-AI/ferro-workflows itself |
| `workflows-ref` | `v1` | Ref of Helms-AI/ferro-workflows to run the guard from |
