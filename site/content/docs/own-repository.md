# Outside Helms AI

You can call these workflows from any account, because the repository is public. They were made for the Ferro family, so some parts won’t fit.

| Part | For you |
| --- | --- |
| Checking and testing a library | Works |
| Checking a plugin | Works, with `vendor-on-main: false` |
| Sending to a marketplace | Only to `Helms-AI/ferro-marketplace` |
| The guard | Accepts only workflows from `Helms-AI/ferro-workflows` |
| Back to `develop` | Works |

## Costs

GitHub counts the minutes on your account. The library and plugin jobs run on macOS. For a private repository, macOS minutes cost more than Linux ones.

## Make your own

The idea is easy to copy: one repository with shared workflows, and a guard that refuses anything else. In a copy, change the owner’s name in `scripts/workflow-policy-guard.mjs` and in each workflow.

There is no licence file yet, so [ask](https://github.com/Helms-AI/ferro-workflows/issues) before you copy the code.
