# Keys and permissions

Most of it works with what GitHub gives every run. Sending a plugin to the marketplace needs a key.

| Workflow | Needs |
| --- | --- |
| Library, compiler, Rulebook hub, guard | Read access |
| Marketplace | `contents` and `pull-requests`, write |
| Back to develop | `contents` and `pull-requests`, write |
| Release the compiler | `contents`, write |
| Plugin, desktop | Read access, and a key for the marketplace |

## The key for the marketplace

Give one of these to the repository or the organization:

| Secret | What it is |
| --- | --- |
| `HELMS_MARKETPLACE_APP_PRIVATE_KEY` | The private key of the GitHub App. `secrets: inherit` passes it on |
| `app-private-key` | The same key, under a name you pass yourself |
| `marketplace-token` | A token that can write to the marketplace |

With the App, each run gets a token that works only for the marketplace, and only for a short time.

## Where the key is used

Only in the job that sends the plugin, only on `main`, and never for a pull request.

That job also runs your build again, before it opens the pull request. So the code on your `main` can matter to the marketplace: review what you merge.
