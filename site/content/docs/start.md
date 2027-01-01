# Start

Add one file to your repository. The checks, the plugin release and the merge back to `develop` come from here.

## Get the file

Run this in your repository. It copies the working file of Ferro JS:

```sh
curl -fsSL --create-dirs -o .github/workflows/ferro.yml https://raw.githubusercontent.com/Helms-AI/ferro-js/main/.github/workflows/ferro.yml
```

Then change `version-file` to the Ferro file that holds your version, or take the line out.

That file is for a library. For anything else, [pick your kind](#pick-your-kind).

## Check it before you push

```sh
git clone -q --depth 1 https://github.com/Helms-AI/ferro-workflows.git /tmp/ferro-workflows && node /tmp/ferro-workflows/scripts/workflow-policy-guard.mjs
```

It prints `workflow-policy-guard: OK (ferro.yml)`. You need Node.js and Git. If it prints something else, [read what the rules mean](rules).

## Push

Push a branch and open a pull request. Two checks show up: `ferro / workflow-policy-guard` and `ferro / verify`.

## Pick your kind

| Your repository holds | Use |
| --- | --- |
| A Ferro library | [`ferro-ci-lib.yml`](library) |
| A plugin for coding agents | [`ferro-ci-plugin.yml`](plugin) |
| FerroDesktop | [`ferro-ci-desktop.yml`](desktop) |
| The Ferro compiler | [`ferro-ci-compiler.yml`](compiler) |
| A plugin marketplace | [`ferro-ci-marketplace.yml`](marketplace) |
| A set of Rulebook rules | [`ferro-ci-rulebook-hub.yml`](rulebook-hub) |

We ran both commands in an empty folder on 1 January 2027.
