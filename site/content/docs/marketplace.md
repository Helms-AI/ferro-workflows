# A marketplace

Checks a plugin marketplace, and turns merged plugins into one release.

```yaml
name: ferro
on:
  push: { branches: [main, develop] }
  pull_request: { branches: [main, develop] }
permissions:
  contents: write
  pull-requests: write
jobs:
  ferro:
    uses: Helms-AI/ferro-workflows/.github/workflows/ferro-ci-marketplace.yml@v1.5.1
    with:
      workflows-ref: v1.5.1
```

## What it checks

- The marketplace’s own tests.
- The catalog lists exactly the plugins that are there.
- Nobody changed a plugin by hand.
- Every plugin passes `claude plugin validate --strict`.
- No secrets in the Git history.

## How a release happens

1. You merge a plugin.
2. The job opens a release pull request with the new version and the changelog. If one is open, it updates that.
3. Select **Approve workflows to run** on that pull request. GitHub asks for this because a bot opened it.
4. Merge it. The job then tags the version.

The job owns the branch `release/marketplace-next` and replaces it each time. Don’t edit it by hand.

## Inputs

| Input | Default | What it does |
| --- | --- | --- |
| `claude-code-version` | `2.1.339` | Claude Code CLI version used for strict validation |
| `workflows-ref` | `v1` | Ref of Helms-AI/ferro-workflows for policy guard |

Your repository needs `scripts/bump.mjs`. It must make the commit, and leave the tag and the push to the job.
