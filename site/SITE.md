# Ferro Workflows

## Parts
- `src/tokens.css`: the brand's values. Use these variables for colour, type, space, radius and motion. `data-theme="light"` or `"dark"` on a section gives that section the other colour mode.
- `src/motion.ts`: every `[data-scene]` gets `--progress` from 0 to 1 as it crosses the screen, and `--pin` while a tall scene holds its `[data-pin]` child. `[data-reveal]` gets `data-seen` once it is visible. The page gets `--scroll`, `--pointer-x` and `--pointer-y`.

- `content/docs/*.md`: the documentation. Each file starts with `# Title`, an empty line and one summary line. `content/docs/nav.json` puts the files in groups. Link to another page by its name, such as `[Install](install#linux)`. The build fails on a link to a missing page.
- `src/copy.ts`: a `[data-copy]` button copies the code beside it. `src/install.ts`: `[data-install]` shows the visitor's own system first.

- `public/favicon.svg`: a plain stand-in, because the brand has no logo for Ferro Workflows. Draw one with `brand_mark_save`, then replace this file.

## Before you start
- Install a package for each font in `src/tokens.css`. The family name must match, or the page falls back without an error.
- On phones, give the scene its own place above the words. A fixed scene covers them.

## Before it is done
- Every claim comes from a source: Helms-AI/ferro. `repo_brief` names the file and line.
- The page reads well with reduced motion, and without the 3D scene.
- Motion that starts by itself and lasts more than 5 seconds has a pause button.
- It has an installation line for each system, run and working, real screenshots with no private data, and documentation for each thing the product does.
- `app_accessibility` shows no AA or AAA issues at 1920, 1440, 1024 by 768, 820 and 390 pixels, on the front page and on a documentation page.
- `app_diagnostics` shows no problems, no `cut_off_words` at 390 pixels wide, and close to 60 frames a second.
- `app_capture` looks right at 1920, 1440, 1024 by 768, 820 and 390 pixels, from top to bottom, and with `motion` set to `reduced`.
