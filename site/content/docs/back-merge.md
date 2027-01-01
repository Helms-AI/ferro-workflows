# Back to develop

After a release lands on `main`, this brings it back to `develop`.

```yaml
  backmerge:
    needs: [ferro]
    if: github.event_name == 'push' && github.ref == 'refs/heads/main'
    permissions:
      contents: write
      pull-requests: write
    uses: Helms-AI/ferro-workflows/.github/workflows/ferro-backmerge-develop.yml@v1.6.0
    secrets: inherit
```

## What happens

| Situation | Result |
| --- | --- |
| There is no `develop` | Nothing. The job passes |
| `develop` has the commit already | Nothing. The job passes |
| The merge is clean | It pushes to `develop` |
| `develop` is protected | It opens a pull request and merges it |
| The merge has a conflict | It opens a pull request, and the job fails so that you see it |
| `main` has moved on and the push was refused | It leaves the work to the newer run |

## Inputs

| Input | Default | What it does |
| --- | --- | --- |
| `source-branch` | `main` | Source release branch merged into target-branch on push |
| `target-branch` | `develop` | Target integration branch to back-merge into (skipped if absent) |
| `merge-method` | `merge` | Pull request merge method used when direct push is blocked (merge, squash, rebase) |

## If it can’t open a pull request

GitHub may say that Actions is “not permitted to create or approve pull requests”. Turn on **Allow GitHub Actions to create and approve pull requests** in the repository’s Actions settings.
