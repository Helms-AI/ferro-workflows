# The guard

A small script that reads your workflow folder and says whether it follows the rules.

```sh
git clone -q --depth 1 https://github.com/Helms-AI/ferro-workflows.git /tmp/ferro-workflows && node /tmp/ferro-workflows/scripts/workflow-policy-guard.mjs
```

It looks in `.github/workflows` of the folder you are in. It only reads, and it needs nothing but Node.js.

## Options

| Option | What it does |
| --- | --- |
| `--dir` | Looks in another folder |
| `--profile` | Puts a name such as `plugin` in the report. It doesn’t change the rules |
| `--central-repo` | Uses the rules for `ferro-workflows` itself |
| `--json` | Prints a report that a program can read |

## The report

```json
{
  "schema_version": 1,
  "ok": false,
  "repo_profile": "plugin",
  "files": ["extra.yml", "ferro.yml"],
  "violations": [
    {
      "code": "EXTRA_WORKFLOW_FILE",
      "file": "extra.yml",
      "message": "Bespoke workflow file \"extra.yml\" is forbidden. Only ferro.yml (thin caller to Helms-AI/ferro-workflows) is allowed."
    }
  ]
}
```

The exit code is 0 when everything is fine, and 1 when something isn’t.

## In your browser

The home page of this site runs the same check on the text that you type. Nothing leaves your browser.
