import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
/** @param {string} name */
const workflow = (name) => readFileSync(join(REPO_ROOT, ".github", "workflows", name), "utf8");
const PLUGIN = workflow("ferro-ci-plugin.yml");
const LIB = workflow("ferro-ci-lib.yml");

/**
 * The text of one job.
 * @param {string} yaml
 * @param {string} job
 * @returns {string}
 */
function jobBlock(yaml, job) {
  const rest = yaml.split(`\n  ${job}:\n`)[1];
  assert.ok(rest, `job ${job} exists`);
  return rest.split(/\n {2}[A-Za-z0-9_-]+:\n/)[0] ?? "";
}

/**
 * The text of one named step.
 * @param {string} job
 * @param {string} name
 * @returns {string}
 */
function stepBlock(job, name) {
  const rest = job.split(`      - name: ${name}\n`)[1];
  assert.ok(rest, `step "${name}" exists`);
  return rest.split(/\n {6}- /)[0] ?? "";
}

/**
 * The shell script of one named step.
 * @param {string} job
 * @param {string} name
 * @returns {string}
 */
function stepScript(job, name) {
  const body = stepBlock(job, name).split("        run: |\n")[1];
  assert.ok(body, `step "${name}" has a script`);
  return body.split("\n").map((line) => line.slice(10)).join("\n");
}

const TIMES = "Set source file times from their contents";
const SETTINGS = "Choose Swift build cache";
const RESTORE = "Restore Swift build cache";
const SAVE = "Save Swift build cache";
const verify = jobBlock(PLUGIN, "verify");

/**
 * @param {string} dir
 * @param {string[]} args
 */
const git = (dir, ...args) =>
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", ...args], { cwd: dir, stdio: "pipe" });

/**
 * @param {string} dir
 * @param {Record<string, string>} files
 */
function makeRepo(dir, files) {
  mkdirSync(dir, { recursive: true });
  git(dir, "init", "-q");
  for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text);
  git(dir, "add", "-A");
  git(dir, "commit", "-qm", "x");
}

/**
 * @param {string} cwd
 * @param {string} script
 * @param {Record<string, string>} env
 */
const run = (cwd, script, env) => spawnSync("bash", ["-c", script], { cwd, env: { ...process.env, ...env }, encoding: "utf8" });

test("file times depend only on contents, in the repository and its siblings", () => {
  const root = mkdtempSync(join(tmpdir(), "ferro-times-"));
  try {
    const script = stepScript(verify, TIMES);
    /** @param {string} place @param {string} text */
    const times = (place, text) => {
      const app = join(root, place, "app");
      makeRepo(app, { "a b.swift": text, "é.swift": "same" });
      makeRepo(join(root, place, "kit"), { "k.swift": "kit" });
      const result = run(app, script, { DEPS: "Helms-AI/kit@v1.0.0" });
      assert.equal(result.status, 0, result.stderr);
      return [join(app, "a b.swift"), join(app, "é.swift"), join(root, place, "kit", "k.swift")].map((f) => statSync(f).mtimeMs);
    };
    const first = times("one", "let x = 1");
    const again = times("two", "let x = 1");
    const edited = times("three", "let x = 2");
    assert.deepEqual(first, again);
    assert.notEqual(first[0], edited[0], "an edit of the same length changes the time");
    assert.deepEqual(first.slice(1), edited.slice(1));
    assert.ok(first.every((t) => t < Date.now()), "times are in the past");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("cache paths must stay inside the repository", () => {
  const root = mkdtempSync(join(tmpdir(), "ferro-cache-"));
  try {
    const script = stepScript(verify, SETTINGS);
    /** @param {string} paths */
    const choose = (paths) => {
      const out = join(root, "out");
      writeFileSync(out, "");
      // Stand-ins, so that the test also runs on Linux.
      const fakes = "swift() { echo 'Swift 6.1'; }; xcodebuild() { echo 'Xcode 16'; }; shasum() { command sha256sum 2>/dev/null || command shasum -a 256; };\n";
      const result = run(root, fakes + script, { CACHE_PATHS: paths, DEPS: "", GITHUB_OUTPUT: out });
      return { status: result.status, out: readFileSync(out, "utf8") };
    };
    const good = choose("hosts/macos-swiftui/.build other/.build");
    assert.equal(good.status, 0);
    assert.match(good.out, /^prefix=swift-build-v1-[0-9a-f]{64}-$/m);
    assert.match(good.out, /\nhosts\/macos-swiftui\/\.build\nother\/\.build\n/);
    for (const bad of ["/etc", "../x/.build", "a/../../.build", "~/x", "-x", "a*/.build", "."]) {
      assert.notEqual(choose(bad).status, 0, `${bad} is refused`);
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("only pull requests start from a cache; the rest compile from nothing", () => {
  assert.match(stepBlock(verify, RESTORE), /if: inputs\.swift-cache-paths != '' && github\.event_name == 'pull_request'/);
  assert.match(stepBlock(verify, RESTORE), /uses: actions\/cache\/restore@v4/);
  assert.match(stepBlock(verify, SAVE), /uses: actions\/cache\/save@v4/);
  assert.match(stepBlock(verify, SAVE), /if: inputs\.swift-cache-paths != ''/);
  assert.doesNotMatch(jobBlock(PLUGIN, "vendor"), /actions\/cache/, "published files never come from a cache");
});

test("cache steps run in an order that keeps them correct, and are off by default", () => {
  const order = ["Clone pinned sibling dependencies", TIMES, SETTINGS, RESTORE, "Run prebuild hook", "Build, test, and strict-validate plugin", SAVE];
  const at = order.map((name) => verify.indexOf(`- name: ${name}\n`));
  assert.ok(at.every((n) => n >= 0), "every step exists");
  assert.deepEqual(at, [...at].sort((a, b) => a - b));
  assert.match(PLUGIN, /swift-cache-paths:\n(?: {8}.*\n)*? {8}default: ""/);
});

test("a new commit cancels only the same pull request's older run", () => {
  for (const yaml of [PLUGIN, LIB]) {
    const block = yaml.split("\nconcurrency:\n")[1]?.split("\n\n")[0] ?? "";
    assert.match(block, /github\.event\.pull_request\.number \|\| github\.run_id/);
    assert.match(block, /cancel-in-progress: \$\{\{ github\.event_name == 'pull_request' \}\}/);
  }
});

test("library checks can run on Linux and default to macOS", () => {
  const job = jobBlock(LIB, "verify");
  assert.match(LIB, /runs-on:\n(?: {8}.*\n)*? {8}default: '"macos-15"'/);
  assert.match(job, /runs-on: \$\{\{ fromJSON\(inputs\.runs-on\) \}\}/);
  const script = stepScript(job, "Install Ferro toolchain");
  for (const [system, machine, want] of [["Darwin", "arm64", "macos-arm64"], ["Linux", "x86_64", "linux-x86_64"], ["Linux", "aarch64", "linux-aarch64"], ["Linux", "riscv64", ""]]) {
    const fakes = `uname() { case "$1" in -s) echo ${system};; -m) echo ${machine};; esac; }; curl() { echo "URL $*" >&2; exit 9; };\n`;
    const result = run(tmpdir(), fakes + script, { FERRO_VERSION: "0.5.2" });
    assert.notEqual(result.status, 0);
    if (want) assert.match(result.stderr, new RegExp(`ferro-v0\\.5\\.2-${want}\\.tar\\.gz`));
    else assert.doesNotMatch(result.stderr, /URL/);
  }
});
