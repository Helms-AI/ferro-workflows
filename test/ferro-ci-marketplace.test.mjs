import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const WORKFLOW = readFileSync(join(REPO_ROOT, ".github/workflows/ferro-ci-marketplace.yml"), "utf8");
const RELEASE_JOB = WORKFLOW.slice(WORKFLOW.indexOf("\n  release:"));
const BRANCH = "release/marketplace-next";

/** @param {string} stepName */
function stepScript(stepName) {
  const lines = RELEASE_JOB.split("\n");
  const start = lines.findIndex((l) => l.trim() === `- name: ${stepName}`);
  assert.notEqual(start, -1, `Expected step "${stepName}"`);
  const run = lines.findIndex((l, i) => i > start && l.trim() === "run: |");
  const indent = (/** @type {string} */ l) => l.length - l.trimStart().length;
  const base = indent(lines[run] ?? "");
  const body = [];
  for (const line of lines.slice(run + 1)) {
    if (line.trim() && indent(line) <= base) break;
    body.push(line.slice(base + 2));
  }
  return body.join("\n");
}

const git = (/** @type {string} */ cwd, /** @type {string[]} */ ...args) =>
  execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();

/** @param {import("node:test").TestContext} t */
function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), "marketplace-release-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const origin = join(root, "origin.git");
  const repo = join(root, "repo");
  const bin = join(root, "bin");
  const ghLog = join(root, "gh.log");
  git(root, "init", "-q", "--bare", "-b", "main", origin);
  git(root, "clone", "-q", origin, repo);
  git(repo, "checkout", "-q", "-B", "main");
  git(repo, "config", "user.name", "t");
  git(repo, "config", "user.email", "t@example.invalid");
  mkdirSync(bin);
  mkdirSync(join(repo, "scripts"));
  mkdirSync(join(repo, ".claude-plugin"));
  writeFileSync(
    join(bin, "gh"),
    `#!/bin/sh
echo "$*" >> "${ghLog}"
case "$1 $2" in
  "pr list") printf '%s' "$FAKE_OPEN_PR" ;;
  "pr create") [ -z "$FAKE_CREATE_ERROR" ] || { echo "$FAKE_CREATE_ERROR" >&2; exit 1; }; echo "https://example.invalid/pull/7" ;;
esac
`,
  );
  chmodSync(join(bin, "gh"), 0o755);
  writeFileSync(
    join(repo, "scripts/bump.mjs"),
    `import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
writeFileSync(".claude-plugin/marketplace.json", '{"metadata": {"version": "0.2.0"}}\\n');
execFileSync("git", ["commit", "-qam", "chore(release): v0.2.0"]);
`,
  );
  const setVersion = (/** @type {string} */ v) =>
    writeFileSync(join(repo, ".claude-plugin/marketplace.json"), `{"metadata": {"version": "${v}"}}\n`);
  const commit = (/** @type {string} */ msg) => {
    git(repo, "add", "-A");
    git(repo, "commit", "-q", "--allow-empty", "-m", msg);
    git(repo, "push", "-q", "origin", "main");
    return git(repo, "rev-parse", "HEAD");
  };
  const tag = (/** @type {string} */ name) => {
    git(repo, "tag", "-a", name, "-m", name);
    git(repo, "push", "-q", "origin", name);
  };
  const remote = (/** @type {string} */ ref) => {
    const r = spawnSync("git", ["rev-parse", "--verify", "-q", ref], { cwd: origin, encoding: "utf8" });
    return r.status === 0 ? r.stdout.trim() : "";
  };
  const run = (/** @type {string} */ step, /** @type {Record<string, string>} */ env = {}) =>
    spawnSync("bash", ["-c", stepScript(step)], {
      cwd: repo,
      encoding: "utf8",
      env: {
        ...process.env,
        PATH: `${bin}:${process.env.PATH}`,
        GITHUB_REPOSITORY: "Helms-AI/ferro-marketplace",
        FAKE_OPEN_PR: "",
        FAKE_CREATE_ERROR: "",
        ...env,
      },
    });
  const gh = () => (existsSync(ghLog) ? readFileSync(ghLog, "utf8") : "");
  setVersion("0.1.0");
  return { repo, origin, setVersion, commit, tag, remote, run, gh };
}

const TAG_STEP = "Tag a merged release";
const PR_STEP = "Open or update the release pull request";

test("a merged version bump is tagged on the commit that introduced it", (t) => {
  const f = fixture(t);
  f.commit("chore: first");
  f.tag("v0.1.0");
  f.setVersion("0.2.0");
  const release = f.commit("chore(release): v0.2.0");
  f.commit("feat: landed before the tag");
  const r = f.run(TAG_STEP);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(f.remote("v0.2.0^{commit}"), release);
  assert.equal(f.remote("main"), git(f.repo, "rev-parse", "HEAD"));
});

test("a version introduced by a merge commit is tagged on the merge commit", (t) => {
  const f = fixture(t);
  f.commit("chore: first");
  f.tag("v0.1.0");
  git(f.repo, "checkout", "-q", "-b", "release");
  f.setVersion("0.2.0");
  git(f.repo, "commit", "-qam", "chore(release): v0.2.0");
  git(f.repo, "checkout", "-q", "main");
  git(f.repo, "merge", "-q", "--no-ff", "release", "-m", "Merge release");
  git(f.repo, "push", "-q", "origin", "main");
  const r = f.run(TAG_STEP);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(f.remote("v0.2.0^{commit}"), git(f.repo, "rev-parse", "HEAD"));
});

test("an existing tag is left alone, even when only the remote has it", (t) => {
  const f = fixture(t);
  const first = f.commit("chore: first");
  f.tag("v0.1.0");
  git(f.repo, "tag", "-d", "v0.1.0");
  f.commit("feat: later");
  const r = f.run(TAG_STEP);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(f.remote("v0.1.0^{commit}"), first);
});

test("a releasable commit opens a pull request that says how to start its checks", (t) => {
  const f = fixture(t);
  f.commit("chore: first");
  f.tag("v0.1.0");
  const main = f.commit("feat: deploy a plugin");
  const r = f.run(PR_STEP);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(f.remote("main"), main, "main must not move");
  assert.equal(f.remote(`${BRANCH}~1`), main);
  assert.equal(f.remote("v0.2.0"), "", "the tag waits for the merge");
  assert.match(f.gh(), /pr create .*--title chore\(release\): v0\.2\.0/);
  assert.match(f.gh(), /Approve workflows to run/);
  assert.doesNotMatch(f.gh(), /workflow run/, "GitHub ignores dispatched runs on pull requests");
});

test("an open release pull request is updated instead of duplicated", (t) => {
  const f = fixture(t);
  f.commit("chore: first");
  f.tag("v0.1.0");
  f.commit("feat: one");
  assert.equal(f.run(PR_STEP).status, 0);
  git(f.repo, "checkout", "-q", "main");
  const main = f.commit("feat: two");
  const before = f.gh().length;
  const r = f.run(PR_STEP, { FAKE_OPEN_PR: "7" });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(f.remote(`${BRANCH}~1`), main);
  const calls = f.gh().slice(before);
  assert.match(calls, /pr edit 7 /);
  assert.doesNotMatch(calls, /pr create/);
});

test("nothing happens without a releasable commit", (t) => {
  const f = fixture(t);
  f.commit("chore: first");
  f.tag("v0.1.0");
  f.commit("docs: words");
  const r = f.run(PR_STEP);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(f.remote(BRANCH), "");
  assert.equal(f.gh(), "");
});

test("a run for an older main commit leaves the pull request to the newer run", (t) => {
  const f = fixture(t);
  f.commit("chore: first");
  f.tag("v0.1.0");
  const old = f.commit("feat: one");
  f.commit("feat: two");
  git(f.repo, "checkout", "-q", "--detach", old);
  const r = f.run(PR_STEP);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(f.remote(BRANCH), "");
});

test("a pull request that cannot be opened fails the job", (t) => {
  const f = fixture(t);
  f.commit("chore: first");
  f.tag("v0.1.0");
  f.commit("feat: one");
  const r = f.run(PR_STEP, { FAKE_CREATE_ERROR: "not permitted to create or approve pull requests" });
  assert.notEqual(r.status, 0);
});

test("the release job can open pull requests, has no spare permissions and never overlaps itself", () => {
  for (const scope of ["contents", "pull-requests"]) {
    assert.match(RELEASE_JOB, new RegExp(`^      ${scope}: write$`, "m"));
  }
  assert.doesNotMatch(RELEASE_JOB, /^      actions:/m);
  assert.match(RELEASE_JOB, /^    concurrency:$/m);
});
