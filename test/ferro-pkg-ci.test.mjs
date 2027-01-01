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
  statSync,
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
 * Slice the YAML lines belonging to a named job block.
 * @param {string} yaml
 * @param {string} jobName
 * @returns {string}
 */
function extractJobBlock(yaml, jobName) {
  const lines = yaml.split(/\r?\n/);
  const start = lines.findIndex((line) => line === `  ${jobName}:`);
  assert.notEqual(start, -1, `Expected job "  ${jobName}:" in workflow`);
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i++) {
    if (/^  [A-Za-z0-9_-]+:$/.test(lines[i])) {
      end = i;
      break;
    }
  }
  return lines.slice(start, end).join("\n");
}

/**
 * Extract the YAML text for a named step within a job block.
 * @param {string} jobYaml
 * @param {string} stepName
 * @returns {string}
 */
function extractStepBlock(jobYaml, stepName) {
  const lines = jobYaml.split(/\r?\n/);
  const start = lines.findIndex((line) => line.trim() === `- name: ${stepName}`);
  assert.notEqual(start, -1, `Expected step "- name: ${stepName}" in job`);
  const stepIndent = lines[start].length - lines[start].trimStart().length;
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    if (!trimmed) continue;
    const indent = lines[i].length - lines[i].trimStart().length;
    if (indent <= stepIndent && (trimmed.startsWith("- name:") || trimmed.startsWith("- uses:"))) {
      end = i;
      break;
    }
  }
  return lines.slice(start, end).join("\n");
}

/**
 * Extract the indented `run: |` bash script from a step block.
 * @param {string} stepYaml
 * @param {string} stepName
 * @returns {string}
 */
function extractRunScript(stepYaml, stepName) {
  const lines = stepYaml.split(/\r?\n/);
  const runIdx = lines.findIndex((line) => line.trim() === "run: |");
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

/**
 * Run an installer step script with `/tmp` isolated to a temp sandbox directory.
 * @param {string} rawScript
 * @param {{ withPkg: boolean, stalePkg?: boolean, installFerro?: string }} opts
 */
function runIsolatedInstallScript(rawScript, opts) {
  const root = mkdtempSync(join(tmpdir(), "ferro-pkg-install-test-"));
  try {
    const sandboxTmp = join(root, "tmp");
    const fakeBin = join(root, "bin");
    const stageSrc = join(root, "tar-src");
    const tarballPath = join(root, "ferro-v0.3.0-macos-arm64.tar.gz");
    const ghEnv = join(root, "github_env");
    const ghPath = join(root, "github_path");
    mkdirSync(sandboxTmp, { recursive: true });
    mkdirSync(fakeBin, { recursive: true });
    mkdirSync(stageSrc, { recursive: true });
    writeFileSync(ghEnv, "", "utf8");
    writeFileSync(ghPath, "", "utf8");

    if (opts.stalePkg) {
      writeFileSync(join(sandboxTmp, "ferro-pkg"), "#!/usr/bin/env bash\necho stale\n", "utf8");
      chmodSync(join(sandboxTmp, "ferro-pkg"), 0o755);
    }

    const mockFerro = join(stageSrc, "ferro");
    writeFileSync(mockFerro, "#!/usr/bin/env bash\necho \"ferro 0.3.0\"\n", "utf8");
    chmodSync(mockFerro, 0o755);

    const files = ["ferro"];
    if (opts.withPkg) {
      const mockPkg = join(stageSrc, "ferro-pkg");
      writeFileSync(mockPkg, "#!/usr/bin/env bash\necho \"ferro-pkg 0.3.0\"\n", "utf8");
      // Intentionally non-executable inside tarball to confirm workflow chmod +x
      chmodSync(mockPkg, 0o644);
      files.push("ferro-pkg");
    }

    execFileSync("tar", ["-czf", tarballPath, "-C", stageSrc, ...files]);

    const fakeCurl = join(fakeBin, "curl");
    writeFileSync(fakeCurl, `#!/usr/bin/env bash\nset -euo pipefail\ncat "${tarballPath}"\n`, "utf8");
    chmodSync(fakeCurl, 0o755);

    // Sandbox `/tmp` references so parallel tests never mutate host `/tmp/ferro*`.
    const script = rawScript.replaceAll("/tmp", sandboxTmp);
    const res = spawnSync("bash", ["-euo", "pipefail", "-c", script], {
      env: {
        ...process.env,
        PATH: `${fakeBin}:${process.env.PATH ?? ""}`,
        FERRO_VERSION: "0.3.0",
        INSTALL_FERRO: opts.installFerro ?? "true",
        GITHUB_ENV: ghEnv,
        GITHUB_PATH: ghPath,
      },
      encoding: "utf8",
    });

    assert.equal(res.status, 0, res.stderr || res.stdout);
    const ferroDest = join(sandboxTmp, "ferro");
    const pkgDest = join(sandboxTmp, "ferro-pkg");
    const ferroExists = existsSync(ferroDest);
    const ferroMode = ferroExists ? statSync(ferroDest).mode & 0o111 : 0;
    const pkgExists = existsSync(pkgDest);
    const pkgMode = pkgExists ? statSync(pkgDest).mode & 0o111 : 0;
    return {
      stdout: res.stdout,
      ferroExists,
      ferroExecutable: ferroMode !== 0,
      pkgExists,
      pkgExecutable: pkgMode !== 0,
      ghEnv: readFileSync(ghEnv, "utf8"),
      ghPath: readFileSync(ghPath, "utf8"),
    };
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

/**
 * Exercise a fetch step script against mock ferro + ferro-pkg binaries.
 * @param {string} rawScript
 * @param {{ hasLock: boolean, hasPkg: boolean, pkgExec?: boolean, fetchExit?: number }} opts
 */
function runFetchScript(rawScript, opts) {
  const root = mkdtempSync(join(tmpdir(), "ferro-pkg-fetch-test-"));
  try {
    const binDir = join(root, "bin");
    const repoDir = join(root, "repo");
    const logPath = join(root, "invocations.log");
    mkdirSync(binDir, { recursive: true });
    mkdirSync(repoDir, { recursive: true });

    const ferroBin = join(binDir, "ferro");
    writeFileSync(
      ferroBin,
      `#!/usr/bin/env bash
set -euo pipefail
printf '%s|%s\\n' "$*" "\${GH_TOKEN:-}" >> "${logPath}"
exit ${opts.fetchExit ?? 0}
`,
      "utf8",
    );
    chmodSync(ferroBin, 0o755);

    if (opts.hasPkg) {
      const pkgBin = join(binDir, "ferro-pkg");
      writeFileSync(pkgBin, "#!/usr/bin/env bash\nexit 0\n", "utf8");
      chmodSync(pkgBin, opts.pkgExec === false ? 0o644 : 0o755);
    }

    if (opts.hasLock) {
      writeFileSync(join(repoDir, "package.lock"), "schema_version = 1\n", "utf8");
    }

    const res = spawnSync("bash", ["-euo", "pipefail", "-c", rawScript], {
      cwd: repoDir,
      env: {
        ...process.env,
        FERRO_BIN: ferroBin,
        GH_TOKEN: "ghs_test_token_123",
      },
      encoding: "utf8",
    });

    const log = existsSync(logPath) ? readFileSync(logPath, "utf8") : "";
    return { status: res.status, stdout: res.stdout, stderr: res.stderr, log };
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

for (const [label, wfPath, jobName, installStep, fetchStep, nextStep] of [
  [
    "ferro-ci-lib.yml",
    LIB_WF_PATH,
    "verify",
    "Install Ferro toolchain",
    "Fetch locked Ferro packages",
    "Check, test, and smoke-verify",
  ],
  [
    "ferro-ci-plugin.yml (verify)",
    PLUGIN_WF_PATH,
    "verify",
    "Install Ferro toolchain",
    "Fetch locked Ferro packages",
    "Run prebuild hook",
  ],
  [
    "ferro-ci-plugin.yml (vendor)",
    PLUGIN_WF_PATH,
    "vendor",
    "Install Ferro toolchain",
    "Fetch locked Ferro packages for vendor build",
    "Run prebuild hook and install validator",
  ],
]) {
  test(`${label} extracts sibling ferro-pkg alongside ferro when present and cleans stale helper when absent`, () => {
    const jobYaml = extractJobBlock(readFileSync(wfPath, "utf8"), jobName);
    const stepYaml = extractStepBlock(jobYaml, installStep);
    const script = extractRunScript(stepYaml, installStep);

    assert.match(script, /\/tmp\/ferro/);
    assert.match(script, /\/tmp\/ferro-pkg/);
    assert.match(script, /chmod \+x \/tmp\/ferro-pkg/);

    const withPkg = runIsolatedInstallScript(script, { withPkg: true });
    assert.equal(withPkg.ferroExists, true);
    assert.equal(withPkg.ferroExecutable, true);
    assert.equal(withPkg.pkgExists, true);
    assert.equal(withPkg.pkgExecutable, true);

    const withoutPkg = runIsolatedInstallScript(script, { withPkg: false, stalePkg: true });
    assert.equal(withoutPkg.ferroExists, true);
    assert.equal(withoutPkg.ferroExecutable, true);
    assert.equal(withoutPkg.pkgExists, false, "Stale /tmp/ferro-pkg must be removed when absent from archive");
  });

  test(`${label} runs "$FERRO_BIN" pkg fetch --frozen with GH_TOKEN only when package.lock and executable ferro-pkg exist`, () => {
    const jobYaml = extractJobBlock(readFileSync(wfPath, "utf8"), jobName);
    const fetchIdx = jobYaml.indexOf(`- name: ${fetchStep}`);
    const nextIdx = jobYaml.indexOf(`- name: ${nextStep}`);
    assert.notEqual(fetchIdx, -1, `Expected step "${fetchStep}"`);
    assert.notEqual(nextIdx, -1, `Expected step "${nextStep}"`);
    assert.ok(fetchIdx < nextIdx, `"${fetchStep}" must run before "${nextStep}"`);

    const stepYaml = extractStepBlock(jobYaml, fetchStep);
    assert.match(stepYaml, /GH_TOKEN:\s*\$\{\{\s*github\.token\s*\}\}/);
    assert.match(stepYaml, /FERRO_BIN:\s*\/tmp\/ferro/);
    if (jobName === "vendor") {
      assert.match(stepYaml, /working-directory:\s*_source/);
    }

    const script = extractRunScript(stepYaml, fetchStep);

    const ok = runFetchScript(script, { hasLock: true, hasPkg: true, pkgExec: true });
    assert.equal(ok.status, 0, ok.stderr || ok.stdout);
    assert.equal(ok.log, "pkg fetch --frozen|ghs_test_token_123\n");

    const noLock = runFetchScript(script, { hasLock: false, hasPkg: true, pkgExec: true });
    assert.equal(noLock.status, 0, noLock.stderr || noLock.stdout);
    assert.equal(noLock.log, "");

    const noPkg = runFetchScript(script, { hasLock: true, hasPkg: false });
    assert.equal(noPkg.status, 0, noPkg.stderr || noPkg.stdout);
    assert.equal(noPkg.log, "");

    const nonExecPkg = runFetchScript(script, { hasLock: true, hasPkg: true, pkgExec: false });
    assert.equal(nonExecPkg.status, 0, nonExecPkg.stderr || nonExecPkg.stdout);
    assert.equal(nonExecPkg.log, "");

    const failClosed = runFetchScript(script, { hasLock: true, hasPkg: true, pkgExec: true, fetchExit: 42 });
    assert.equal(failClosed.status, 42, "fetch failure must propagate fail-closed");
  });
}

test("ferro-ci-plugin.yml keeps fetch gated on install-ferro and preserves prebuild before tests", () => {
  const verifyJob = extractJobBlock(readFileSync(PLUGIN_WF_PATH, "utf8"), "verify");
  const fetchStep = extractStepBlock(verifyJob, "Fetch locked Ferro packages");
  assert.match(fetchStep, /if:\s*inputs\.install-ferro/);

  const fetchIdx = verifyJob.indexOf("- name: Fetch locked Ferro packages");
  const prebuildIdx = verifyJob.indexOf("- name: Run prebuild hook");
  const testIdx = verifyJob.indexOf("- name: Check and test Ferro project");
  assert.ok(fetchIdx < prebuildIdx && prebuildIdx < testIdx);
});

test("thin caller ferro.yml pinned to @v1.3.0 passes workflow-policy-guard", () => {
  const root = mkdtempSync(join(tmpdir(), "ferro-wf-v130-caller-"));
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
    uses: Helms-AI/ferro-workflows/.github/workflows/ferro-ci-lib.yml@v1.3.0
    with:
      ferro-version: "0.3.0"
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

test("VERSION and CHANGELOG.md are bumped to 1.6.0 in lockstep", () => {
  const version = readFileSync(join(REPO_ROOT, "VERSION"), "utf8").trim();
  const changelog = readFileSync(join(REPO_ROOT, "CHANGELOG.md"), "utf8");
  assert.equal(version, "1.6.0");
  assert.ok(changelog.includes("## [1.6.0]"), "Expected CHANGELOG.md to contain ## [1.6.0]");
});
