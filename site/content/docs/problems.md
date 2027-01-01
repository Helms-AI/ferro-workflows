# When a check fails

Open the failed job, and look for the first line with `error`.

| What you see | What to do |
| --- | --- |
| A code such as `EXTRA_WORKFLOW_FILE` | [Look it up](rules) |
| `Invalid deps spec` | Write `owner/name@tag` |
| `Non-Ferro files found in pure-Ferro directories` | Move the file, or change `pure-ferro-dirs` |
| `Missing publisher credentials` | Add [a key](secrets), or set `vendor-on-main: false` |
| `Disallowed Ferro marketplace destination` | Only `Helms-AI/ferro-marketplace` is allowed |
| `curl: (22)` while installing Ferro | That `ferro-version` doesn’t exist. Write it without the `v` |
| The version check stops without a message | `VERSION`, `version-file` and `CHANGELOG.md` must hold the same number |
| `Merge conflict back-merging` | Solve it in the pull request that it opened |

## Nothing runs at all

- The file must be `.github/workflows/ferro.yml`, with that exact name.
- `on` must name your branch.
- For a pull request that a bot opened, select **Approve workflows to run**.

## Try it on your own computer

```sh
ferro check --json . && ferro test .
```

These are the same two commands that the library job runs.
