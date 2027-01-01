# The rules

One file, and no steps of your own. These are all the answers the guard can give.

| Code | What happened | What to do |
| --- | --- | --- |
| `MISSING_WORKFLOWS_DIR` | There is no `.github/workflows` folder | [Get the file](start#get-the-file) |
| `MISSING_FERRO_YML` | The folder has no `ferro.yml` | Rename your file, or get a new one |
| `EXTRA_WORKFLOW_FILE` | There is a second file | Delete it. Move what it does to this repository |
| `NO_JOBS_DEFINED` | The file has no jobs | Add one that calls a shared workflow |
| `MISSING_CENTRAL_USES` | A job has no `uses` line | Point it at a shared workflow |
| `NON_CENTRAL_USES` | A job calls something else | Use a path and version from here |
| `INLINE_STEPS_FORBIDDEN` | A job has `steps` | Take them out |
| `INLINE_RUN_FORBIDDEN` | A job has `run` | Take it out |

One mistake can give more than one answer. A job with a `run` step breaks three rules.

## Versions it accepts

After the `@`, you can write a version such as `v1.5.1`, `v1.5` or `v1`, the word `main`, or a full commit of 40 characters. Any other branch name is refused. [Which to choose](versions)

## Why so strict

A repository with its own steps slowly becomes different from the others. When a check changes here, every repository gets it by changing one number.

## Commands of your own

You can still run a command of your own. The [library](library) and [plugin](plugin) workflows take them as inputs, such as `smoke-cmd` and `prebuild`.
