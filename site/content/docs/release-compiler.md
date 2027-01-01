# Release the compiler

Builds the Ferro compiler for three kinds of computer, and publishes them together.

| Built for | Built on |
| --- | --- |
| macOS, Apple silicon | macOS |
| Linux, Intel and AMD | Linux |
| Linux, ARM | Linux |

Each one goes through the same [three builds](compiler#what-it-does) on its own kind of computer.

## What you get

- One `.tar.gz` for each computer, with `ferro` inside, and `ferro-pkg` if the source has it.
- `SHA256SUMS.txt`, to check a download.
- A tag and a GitHub release, with the notes from `CHANGELOG.md`.

If the version has a tag already, the job does nothing.

## Inputs

| Input | Default | What it does |
| --- | --- | --- |
| `seed-version` | `0.2.0` | Pinned Helms-AI/ferro release seed version used when ./target/release/ferro (or ./ferro/target/release/ferro) is absent |

The calling job needs `contents: write`.
