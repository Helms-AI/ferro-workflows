# Versions

Write the full version, in two places.

```yaml
    uses: Helms-AI/ferro-workflows/.github/workflows/ferro-ci-lib.yml@v1.5.1
    with:
      workflows-ref: v1.5.1
```

## Why two

`uses` picks the workflow. `workflows-ref` picks the guard script that the workflow runs. Without the second line, you get the guard from `v1`, which is the very first release.

The first guard misses one thing: a `- run:` line inside a job. The newer one finds it.

## Which form to write

| You write | You get |
| --- | --- |
| `@v1.5.1` | That release |
| A commit of 40 characters | Exactly that code. Nobody can move it |
| `@v1` | The first release, 1.0.0. It doesn’t follow newer ones |
| `@main` | Whatever is there today |

A tag can be moved by someone with access to this repository. A commit can’t.

## Move to a new version

1. Read [the changelog](https://github.com/Helms-AI/ferro-workflows/blob/main/CHANGELOG.md).
2. Change both numbers.
3. Open a pull request, and let the checks run.

Version 1.5.0 changed what [a marketplace](marketplace) needs. Nothing else has to change from 1.4.0.
