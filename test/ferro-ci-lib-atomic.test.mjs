import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync, spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { inspectWorkflowDirectory } from "../scripts/workflow-policy-guard.mjs";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const LIB_WF_PATH = join(REPO_ROOT, ".github", "workflows", "ferro-ci-lib.yml");
const PLUGIN_WF_PATH = join(REPO_ROOT, ".github", "workflows", "ferro-ci-plugin.yml");

/**
 * Extract the indented `run: |` bash block belonging to a named step in a workflow YAML.
 * @param {string} yaml
 * @param {string} stepName
 * @returns {string}
 */
function extractStepRunScript(yaml, stepName) {
  const lines = yaml.split(/\r?\n/);
  const nameLineIdx = lines.findIndex((line) => line.trim() === `- name: ${stepName}`);
  assert.notEqual(nameLineIdx, -1, `Expected step "- name: ${stepName}" in workflow`);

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

for (const [label, wfPath] of [
  ["ferro-ci-lib.yml", LIB_WF_PATH],
  ["ferro-ci-plugin.yml", PLUGIN_WF_PATH],
]) {
  test(`${label} defaults ferro-version to 0.3.0 and declares deps + atomic-guard + architect-version`, () => {
    const content = readFileSync(wfPath, "utf8");
    assert.match(content, /ferro-version:\s*\n(?:\s+.*\n){1,3}?\s+default:\s*"0\.3\.0"/);
    assert.match(content, /\bdeps:\s*\n(?:\s+.*\n){1,3}?\s+type:\s*string\s*\n\s+default:\s*""/);
    assert.match(content, /\batomic-guard:\s*\n(?:\s+.*\n){1,3}?\s+type:\s*boolean\s*\n\s+default:\s*false/);
    assert.match(content, /\barchitect-version:\s*\n(?:\s+.*\n){1,3}?\s+type:\s*string\s*\n\s+default:\s*"0\.5\.0"/);
    assert.match(content, /ferro-architect-v\$\{ARCHITECT_VERSION\}-macos-arm64\.tar\.gz/);
    assert.match(content, /SHA256SUMS\.txt/);
    assert.match(content, /shasum -a 256 -c/);
    assert.match(content, /\/tmp\/ferro-architect audit-atomic --json \./);
  });

  test(`${label} deps step clones pinned multi-org sibling repos and rejects invalid specs fail-closed`, () => {
    const yaml = readFileSync(wfPath, "utf8");
    const script = extractStepRunScript(yaml, "Clone pinned sibling dependencies");

    const root = mkdtempSync(join(tmpdir(), "ferro-deps-test-"));
    try {
      const remotesDir = join(root, "remotes");
      const workParent = join(root, "work");
      const callerDir = join(workParent, "ferro-ui");
      mkdirSync(callerDir, { recursive: true });

      const createTaggedRepo = (owner, name, tag, marker) => {
        const bareDir = join(remotesDir, owner, `${name}.git`);
        const srcDir = join(root, `src-${name}`);
        mkdirSync(join(remotesDir, owner), { recursive: true });
        mkdirSync(srcDir, { recursive: true });
        execFileSync("git", ["init", "--bare", bareDir], { stdio: "pipe" });
        execFileSync("git", ["init", "-b", "main"], { cwd: srcDir, stdio: "pipe" });
        execFileSync("git", ["config", "user.name", "Ferro Test"], { cwd: srcDir, stdio: "pipe" });
        execFileSync("git", ["config", "user.email", "test@ferro.invalid"], { cwd: srcDir, stdio: "pipe" });
        writeFileSync(join(srcDir, "MARKER.txt"), marker, "utf8");
        execFileSync("git", ["add", "-A"], { cwd: srcDir, stdio: "pipe" });
        execFileSync("git", ["commit", "-m", "init"], { cwd: srcDir, stdio: "pipe" });
        execFileSync("git", ["tag", tag], { cwd: srcDir, stdio: "pipe" });
        execFileSync("git", ["push", bareDir, "main", "--tags"], { cwd: srcDir, stdio: "pipe" });
      };

      createTaggedRepo("acme-org", "external-theme", "v0.1.0", "acme-v0.1.0\n");
      createTaggedRepo("Helms-AI", "ferro-theme", "v0.2.0", "ferro-theme-v0.2.0\n");

      const gitRewriteEnv = {
        ...process.env,
        GIT_CONFIG_COUNT: "1",
        GIT_CONFIG_KEY_0: `url.file://${remotesDir}/.insteadOf`,
        GIT_CONFIG_VALUE_0: "https://github.com/",
      };

      const ok = spawnSync("bash", ["-euo", "pipefail", "-c", script], {
        cwd: callerDir,
        env: {
          ...gitRewriteEnv,
          DEPS: "acme-org/external-theme@v0.1.0 Helms-AI/ferro-theme@v0.2.0",
        },
        encoding: "utf8",
      });
      assert.equal(ok.status, 0, ok.stderr || ok.stdout);
      assert.equal(readFileSync(join(workParent, "external-theme", "MARKER.txt"), "utf8"), "acme-v0.1.0\n");
      assert.equal(readFileSync(join(workParent, "ferro-theme", "MARKER.txt"), "utf8"), "ferro-theme-v0.2.0\n");

      for (const badSpec of [
        "Helms-AI/ferro-theme",
        "Helms-AI/ferro-theme@v0.1.0;id",
        "Helms-AI/..@v0.1.0",
        "../ferro-theme@v0.1.0",
        "Helms-AI/ferro-theme@../main",
        "Helms-AI/ferro-theme@--upload-pack=evil",
        "https://github.com/Helms-AI/ferro-theme@v0.1.0",
      ]) {
        const bad = spawnSync("bash", ["-euo", "pipefail", "-c", script], {
          cwd: callerDir,
          env: { ...gitRewriteEnv, DEPS: badSpec },
          encoding: "utf8",
        });
        assert.notEqual(bad.status, 0, `Expected failure for invalid deps spec: ${badSpec}`);
      }
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
}

for (const [label, wfPath] of [
  ["ferro-ci-lib.yml", LIB_WF_PATH],
  ["ferro-ci-plugin.yml", PLUGIN_WF_PATH],
]) {
  test(`${label} atomic-guard step verifies SHA-256 fail-closed and runs ferro-architect audit-atomic --json .`, () => {
    const hasShasum = spawnSync("which", ["shasum"], { encoding: "utf8" }).status === 0;
    if (!hasShasum) return;

    const yaml = readFileSync(wfPath, "utf8");
    const script = extractStepRunScript(yaml, "Run Atomic UI guard (ferro-architect)");

    const root = mkdtempSync(join(tmpdir(), "ferro-atomic-guard-test-"));
    try {
      const fakeBin = join(root, "bin");
      const serverDir = join(root, "server");
      const stageDir = join(root, "stage");
      const repoDir = join(root, "repo");
      mkdirSync(fakeBin, { recursive: true });
      mkdirSync(serverDir, { recursive: true });
      mkdirSync(stageDir, { recursive: true });
      mkdirSync(repoDir, { recursive: true });

      const mockArchitect = join(stageDir, "ferro-architect");
      writeFileSync(
        mockArchitect,
        `#!/usr/bin/env bash
set -euo pipefail
if [ "\${1:-}" = "--version" ]; then
  echo "ferro-architect 0.5.0"
  exit 0
fi
if [ "\${1:-}" = "audit-atomic" ] && [ "\${2:-}" = "--json" ] && [ "\${3:-}" = "." ]; then
  echo '{"schema_version":1,"ok":true,"violations":[]}'
  exit 0
fi
echo "unexpected args: $*" >&2
exit 2
`,
        "utf8",
      );
      chmodSync(mockArchitect, 0o755);

      const tarballName = "ferro-architect-v0.5.0-macos-arm64.tar.gz";
      const tarballPath = join(serverDir, tarballName);
      execFileSync("tar", ["-czf", tarballPath, "-C", stageDir, "ferro-architect"]);

      const digest = createHash("sha256").update(readFileSync(tarballPath)).digest("hex");
      const sumsPath = join(serverDir, "SHA256SUMS.txt");
      // Include an extra platform line to ensure target-only checksum verification works across multi-arch releases
      writeFileSync(
        sumsPath,
        `${"0".repeat(64)}  ferro-architect-v0.5.0-linux-x86_64.tar.gz\n${digest}  ${tarballName}\n`,
        "utf8",
      );

      const fakeCurl = join(fakeBin, "curl");
      writeFileSync(
        fakeCurl,
        `#!/usr/bin/env bash
set -euo pipefail
out=""
url=""
while [ $# -gt 0 ]; do
  case "$1" in
    -o) out="$2"; shift 2 ;;
    -*) shift ;;
    *) url="$1"; shift ;;
  esac
done
file="$(basename "$url")"
cp "${serverDir}/\${file}" "$out"
`,
        "utf8",
      );
      chmodSync(fakeCurl, 0o755);

      // Stub uname on Linux CI runners so the Darwin/arm64 SHA-256 + execution path is exercised on ubuntu-latest too
      if (process.platform !== "darwin" || process.arch !== "arm64") {
        const fakeUname = join(fakeBin, "uname");
        writeFileSync(
          fakeUname,
          `#!/usr/bin/env bash
if [ "\${1:-}" = "-s" ]; then echo "Darwin"; exit 0; fi
if [ "\${1:-}" = "-m" ]; then echo "arm64"; exit 0; fi
exec /usr/bin/uname "$@"
`,
          "utf8",
        );
        chmodSync(fakeUname, 0o755);
      }

      const env = {
        ...process.env,
        PATH: `${fakeBin}:${process.env.PATH ?? ""}`,
        ARCHITECT_VERSION: "0.5.0",
      };

      const ok = spawnSync("bash", ["-euo", "pipefail", "-c", script], {
        cwd: repoDir,
        env,
        encoding: "utf8",
      });
      assert.equal(ok.status, 0, ok.stderr || ok.stdout);
      assert.match(ok.stdout, /ferro-architect 0\.5\.0/);
      assert.match(ok.stdout, /"ok":true/);

      // Tamper SHA256SUMS.txt -> must fail closed!
      writeFileSync(sumsPath, `${"f".repeat(64)}  ${tarballName}\n`, "utf8");
      const badHash = spawnSync("bash", ["-euo", "pipefail", "-c", script], {
        cwd: repoDir,
        env,
        encoding: "utf8",
      });
      assert.notEqual(badHash.status, 0, "Expected fail-closed exit on SHA-256 mismatch");

      // Missing entry in SHA256SUMS.txt -> must fail closed!
      writeFileSync(sumsPath, `${"0".repeat(64)}  other.tar.gz\n`, "utf8");
      const missingEntry = spawnSync("bash", ["-euo", "pipefail", "-c", script], {
        cwd: repoDir,
        env,
        encoding: "utf8",
      });
      assert.notEqual(missingEntry.status, 0, "Expected fail-closed exit when tarball entry is absent from SHA256SUMS.txt");

      // Invalid ARCHITECT_VERSION -> must fail closed!
      const badVersion = spawnSync("bash", ["-euo", "pipefail", "-c", script], {
        cwd: repoDir,
        env: { ...env, ARCHITECT_VERSION: "0.5.0;echo pwn" },
        encoding: "utf8",
      });
      assert.notEqual(badVersion.status, 0, "Expected fail-closed exit on invalid architect-version");
    } finally {
      rmSync("/tmp/ferro-architect", { force: true });
      rmSync(root, { recursive: true, force: true });
    }
  });
}

test("scripts/ contains strictly workflow-policy-guard.mjs (zero ad-hoc guard scripts)", () => {
  const entries = readdirSync(join(REPO_ROOT, "scripts"))
    .filter((name) => !name.startsWith("."))
    .sort();
  assert.deepEqual(entries, ["workflow-policy-guard.mjs"]);
});

test("thin caller ferro.yml using v1.2.0 deps and atomic-guard passes policy guard", () => {
  const root = mkdtempSync(join(tmpdir(), "ferro-wf-v120-caller-"));
  const wfDir = join(root, ".github", "workflows");
  mkdirSync(wfDir, { recursive: true });
  try {
    writeFileSync(
      join(wfDir, "ferro.yml"),
      `name: ferro
on:
  push:
    branches: [main, develop]
  pull_request:
    branches: [main, develop]
permissions:
  contents: read
jobs:
  ferro:
    uses: Helms-AI/ferro-workflows/.github/workflows/ferro-ci-lib.yml@v1.2.0
    with:
      ferro-version: "0.3.0"
      deps: "Helms-AI/ferro-theme@v0.1.0"
      atomic-guard: true
      architect-version: "0.5.0"
`,
      "utf8",
    );
    const report = inspectWorkflowDirectory(wfDir, { repoProfile: "lib" });
    assert.equal(report.ok, true);
    assert.deepEqual(report.violations, []);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("VERSION and CHANGELOG.md are bumped to 1.2.0 in lockstep", () => {
  const version = readFileSync(join(REPO_ROOT, "VERSION"), "utf8").trim();
  const changelog = readFileSync(join(REPO_ROOT, "CHANGELOG.md"), "utf8");
  assert.equal(version, "1.2.0");
  assert.ok(changelog.includes("## [1.2.0]"), "Expected CHANGELOG.md to contain ## [1.2.0]");
});
