import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { inspectWorkflowDirectory } from "../scripts/workflow-policy-guard.mjs";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const WF_PATH = join(REPO_ROOT, ".github", "workflows", "ferro-backmerge-develop.yml");

function extractStepRunScript(yaml, stepName) {
  const lines = yaml.split(/\r?\n/);
  const nameLineIdx = lines.findIndex((line) => line.trim() === `- name: ${stepName}`);
  assert.notEqual(nameLineIdx, -1, `Expected step "- name: ${stepName}"`);

  let runIdx = -1;
  for (let i = nameLineIdx + 1; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    if (trimmed.startsWith("- name:") || trimmed.startsWith("- uses:")) break;
    if (trimmed === "run: |") {
      runIdx = i;
      break;
    }
  }
  assert.notEqual(runIdx, -1, `Expected "run: |" inside step "${stepName}"`);

  const runIndent = lines[runIdx].length - lines[runIdx].trimStart().length;
  const bodyLines = [];
  let blockIndent = -1;
  for (let i = runIdx + 1; i < lines.length; i++) {
    const line = lines[i];
    if (line.trim() === "") {
      bodyLines.push("");
      continue;
    }
    const indent = line.length - line.trimStart().length;
    if (indent <= runIndent) break;
    if (blockIndent === -1) blockIndent = indent;
    bodyLines.push(line.slice(blockIndent));
  }
  return bodyLines.join("\n");
}

function git(cwd, ...args) {
  return execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
}

function commitFile(dir, file, content, msg) {
  writeFileSync(join(dir, file), content, "utf8");
  git(dir, "add", file);
  git(dir, "commit", "-q", "-m", msg);
  return git(dir, "rev-parse", "HEAD");
}

function createFixture(opts = {}) {
  const root = mkdtempSync(join(tmpdir(), "ferro-backmerge-test-"));
  const remote = join(root, "remote.git");
  const seed = join(root, "seed");
  const runner = join(root, "runner");
  const binDir = join(root, "bin");
  const ghLog = join(root, "gh.log");
  mkdirSync(seed, { recursive: true });
  mkdirSync(binDir, { recursive: true });

  execFileSync("git", ["init", "--bare", remote], { stdio: "pipe" });
  git(seed, "init", "-b", "main");
  git(seed, "config", "user.name", "Seed");
  git(seed, "config", "user.email", "seed@example.invalid");
  const baseSha = commitFile(seed, "shared.txt", "base\n", "init");
  git(seed, "remote", "add", "origin", remote);
  git(seed, "push", "-u", "origin", "main");

  if (opts.withDevelop !== false) {
    git(seed, "checkout", "-b", "develop");
    if (opts.developCommit) {
      commitFile(seed, opts.developFile ?? "dev.txt", opts.developContent ?? "dev\n", "develop commit");
    }
    git(seed, "push", "-u", "origin", "develop");
    git(seed, "checkout", "main");
  }

  let mainSha = baseSha;
  if (opts.mainCommit) {
    mainSha = commitFile(seed, opts.mainFile ?? "main.txt", opts.mainContent ?? "main\n", "main release");
    git(seed, "push", "origin", "main");
  }

  if (opts.protectDevelop) {
    const hookPath = join(remote, "hooks", "pre-receive");
    writeFileSync(
      hookPath,
      `#!/usr/bin/env bash
while read -r old new ref; do
  if [ "$ref" = "refs/heads/develop" ]; then
    echo "remote: error: GH013: Repository rule violations found for refs/heads/develop." >&2
    exit 1
  fi
done
`,
      "utf8",
    );
    chmodSync(hookPath, 0o755);
  }

  execFileSync("git", ["clone", remote, runner], { stdio: "pipe" });
  git(runner, "fetch", "--no-tags", "origin");

  // Fast no-op sleep so retry tests stay instant.
  const fakeSleep = join(binDir, "sleep");
  writeFileSync(fakeSleep, "#!/usr/bin/env bash\nexit 0\n", "utf8");
  chmodSync(fakeSleep, 0o755);

  const fakeGh = join(binDir, "gh");
  writeFileSync(
    fakeGh,
    `#!/usr/bin/env bash
set -euo pipefail
printf '%s\\n' "$*" >> "${ghLog}"
if [ "\${1:-}" = "pr" ] && [ "\${2:-}" = "list" ]; then
  printf '%s' "\${MOCK_PR_LIST:-}"
  exit 0
fi
if [ "\${1:-}" = "pr" ] && [ "\${2:-}" = "create" ]; then
  if [ -n "\${MOCK_PR_CREATE_FAIL:-}" ]; then
    printf '%s\\n' "$MOCK_PR_CREATE_FAIL" >&2
    exit 1
  fi
  printf '%s\\n' "\${MOCK_PR_CREATE_OUT:-https://github.com/Helms-AI/demo/pull/99}"
  exit 0
fi
if [ "\${1:-}" = "pr" ] && [ "\${2:-}" = "merge" ]; then
  if [ "\${MOCK_PR_MERGE_FAIL:-}" = "1" ]; then
    echo "Base branch policy prohibits the merge" >&2
    exit 1
  fi
  echo "Merged"
  exit 0
fi
echo "Unexpected gh invocation: $*" >&2
exit 2
`,
    "utf8",
  );
  chmodSync(fakeGh, 0o755);

  const script = extractStepRunScript(readFileSync(WF_PATH, "utf8"), "Back-merge source branch into target branch");

  const runScript = (envOverrides = {}) => {
    const res = spawnSync("bash", ["-euo", "pipefail", "-c", script], {
      cwd: runner,
      env: {
        ...process.env,
        PATH: `${binDir}:${process.env.PATH ?? ""}`,
        GITHUB_REPOSITORY: "Helms-AI/demo",
        GITHUB_SERVER_URL: "https://github.com",
        GITHUB_RUN_ID: "12345",
        GH_TOKEN: "ghs_mock",
        SOURCE_BRANCH: "main",
        TARGET_BRANCH: "develop",
        MERGE_METHOD: "merge",
        SOURCE_SHA: mainSha,
        ...envOverrides,
      },
      encoding: "utf8",
    });
    const ghCalls = existsSync(ghLog) ? readFileSync(ghLog, "utf8").trim().split("\n").filter(Boolean) : [];
    return { ...res, ghCalls };
  };

  return {
    root,
    remote,
    seed,
    runner,
    baseSha,
    mainSha,
    runScript,
    cleanup: () => rmSync(root, { recursive: true, force: true }),
  };
}

test("ferro-backmerge-develop.yml passes central repo policy guard and declares contract", () => {
  const report = inspectWorkflowDirectory(join(REPO_ROOT, ".github", "workflows"), { isCentralRepo: true });
  assert.equal(report.ok, true);
  assert.deepEqual(report.violations, []);
  const content = readFileSync(WF_PATH, "utf8");
  assert.match(content, /source-branch:/);
  assert.match(content, /target-branch:/);
  assert.match(content, /merge-method:/);
  assert.match(content, /backmerge-token:/);
  assert.match(content, /BACKMERGE_TOKEN:/);
  assert.match(content, /contents:\s*write/);
  assert.match(content, /pull-requests:\s*write/);
  assert.doesNotMatch(content, /--delete-branch/);
});

test("rejects invalid branch names, identical branches, and invalid merge-method fail-closed", () => {
  const fx = createFixture({ mainCommit: true });
  try {
    for (const env of [
      { SOURCE_BRANCH: "main;id" },
      { TARGET_BRANCH: "../develop" },
      { TARGET_BRANCH: "-develop" },
      { SOURCE_BRANCH: "main", TARGET_BRANCH: "main" },
      { MERGE_METHOD: "fast-forward" },
      { SOURCE_SHA: "not-a-sha" },
    ]) {
      const res = fx.runScript(env);
      assert.notEqual(res.status, 0, `Expected failure for ${JSON.stringify(env)}`);
      assert.equal(res.ghCalls.length, 0);
    }
  } finally {
    fx.cleanup();
  }
});

test("skips cleanly when target branch (develop) does not exist", () => {
  const fx = createFixture({ withDevelop: false, mainCommit: true });
  try {
    const res = fx.runScript();
    assert.equal(res.status, 0, res.stderr || res.stdout);
    assert.match(res.stdout, /does not exist/);
    assert.equal(res.ghCalls.length, 0);
  } finally {
    fx.cleanup();
  }
});

test("skips idempotently when source commit is already an ancestor of develop", () => {
  const fx = createFixture({ withDevelop: true, developCommit: true, mainCommit: false });
  try {
    const res = fx.runScript();
    assert.equal(res.status, 0, res.stderr || res.stdout);
    assert.match(res.stdout, /already contained/);
    assert.equal(res.ghCalls.length, 0);
  } finally {
    fx.cleanup();
  }
});

test("directly pushes fast-forward and clean 3-way merges to unprotected develop", () => {
  const ff = createFixture({ withDevelop: true, developCommit: false, mainCommit: true });
  try {
    const res = ff.runScript();
    assert.equal(res.status, 0, res.stderr || res.stdout);
    assert.match(res.stdout, /directly into develop/);
    assert.equal(res.ghCalls.length, 0);
    assert.equal(git(ff.remote, "rev-parse", "refs/heads/develop"), ff.mainSha);
  } finally {
    ff.cleanup();
  }

  const threeWay = createFixture({
    withDevelop: true,
    developCommit: true,
    developFile: "dev.txt",
    mainCommit: true,
    mainFile: "release.txt",
  });
  try {
    const res = threeWay.runScript();
    assert.equal(res.status, 0, res.stderr || res.stdout);
    assert.match(res.stdout, /directly into develop/);
    assert.equal(res.ghCalls.length, 0);
    execFileSync("git", ["merge-base", "--is-ancestor", threeWay.mainSha, "refs/heads/develop"], {
      cwd: threeWay.remote,
    });
  } finally {
    threeWay.cleanup();
  }
});

test("protected develop falls back to gh pr create + merge without --delete-branch and reuses open PR", () => {
  const fx = createFixture({
    withDevelop: true,
    developCommit: true,
    developFile: "dev.txt",
    mainCommit: true,
    mainFile: "release.txt",
    protectDevelop: true,
  });
  try {
    const created = fx.runScript({ MOCK_PR_CREATE_OUT: "https://github.com/Helms-AI/demo/pull/42" });
    assert.equal(created.status, 0, created.stderr || created.stdout);
    assert.match(created.stdout, /via PR #42 \(merge\)/);
    assert.ok(created.ghCalls.some((c) => c.startsWith("pr create ") && c.includes("--base develop") && c.includes("--head main")));
    assert.ok(created.ghCalls.some((c) => c.startsWith("pr merge 42 ") && c.includes("--merge") && !c.includes("--delete-branch")));

    const reused = fx.runScript({ MOCK_PR_LIST: "77" });
    assert.equal(reused.status, 0, reused.stderr || reused.stdout);
    assert.match(reused.stdout, /Reusing existing open back-merge PR #77/);
    assert.match(reused.stdout, /via PR #77 \(merge\)/);
    assert.ok(reused.ghCalls.some((c) => c.startsWith("pr merge 77 ") && !c.includes("--delete-branch")));
  } finally {
    fx.cleanup();
  }
});

test("merge conflict aborts cleanly, opens PR, and fails closed", () => {
  const fx = createFixture({
    withDevelop: true,
    developCommit: true,
    developFile: "shared.txt",
    developContent: "develop-change\n",
    mainCommit: true,
    mainFile: "shared.txt",
    mainContent: "main-change\n",
  });
  try {
    const res = fx.runScript({ MOCK_PR_CREATE_OUT: "https://github.com/Helms-AI/demo/pull/55" });
    assert.notEqual(res.status, 0);
    assert.match(res.stdout, /Merge conflict back-merging main .* resolve PR #55/);
    assert.ok(res.ghCalls.some((c) => c.startsWith("pr create ")));
    assert.ok(!res.ghCalls.some((c) => c.startsWith("pr merge ")));
    // Ensure repo is not left mid-merge.
    assert.equal(existsSync(join(fx.runner, ".git", "MERGE_HEAD")), false);
  } finally {
    fx.cleanup();
  }
});

test("stale SOURCE_SHA defers PR fallback to newer workflow run", () => {
  const fx = createFixture({
    withDevelop: true,
    developCommit: true,
    developFile: "dev.txt",
    mainCommit: true,
    mainFile: "release.txt",
    protectDevelop: true,
  });
  try {
    commitFile(fx.seed, "next.txt", "next\n", "newer main commit");
    git(fx.seed, "push", "origin", "main");

    const res = fx.runScript({ SOURCE_SHA: fx.mainSha });
    assert.equal(res.status, 0, res.stderr || res.stdout);
    assert.match(res.stdout, /deferring back-merge PR/);
    assert.equal(res.ghCalls.length, 0);
  } finally {
    fx.cleanup();
  }
});

test("missing Actions PR-creation permission fails closed with actionable error", () => {
  const fx = createFixture({
    withDevelop: true,
    developCommit: false,
    mainCommit: true,
    protectDevelop: true,
  });
  try {
    const res = fx.runScript({
      MOCK_PR_CREATE_FAIL: "GraphQL: GitHub Actions is not permitted to create or approve pull requests",
    });
    assert.notEqual(res.status, 0);
    assert.match(res.stdout, /Allow GitHub Actions to create and approve pull requests/);
    assert.ok(!res.ghCalls.some((c) => c.startsWith("pr merge ")));
  } finally {
    fx.cleanup();
  }
});
