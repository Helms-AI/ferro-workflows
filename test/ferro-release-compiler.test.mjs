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
const RELEASE_WF_PATH = join(REPO_ROOT, ".github", "workflows", "ferro-release-compiler.yml");
const COMPILER_CI_WF_PATH = join(REPO_ROOT, ".github", "workflows", "ferro-ci-compiler.yml");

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
 * Extract the indented `run: |` bash block belonging to a named step in a workflow or job YAML.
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

/**
 * Create a temporary git repo with specified files and optional setup callback.
 * @param {Record<string, string>} files
 * @param {(dir: string) => void} [setup]
 * @param {(dir: string) => void} fn
 */
function withTempGitRepo(files, setup, fn) {
  const dir = mkdtempSync(join(tmpdir(), "ferro-rel-wf-"));
  try {
    execFileSync("git", ["init", "-b", "main"], { cwd: dir, stdio: "pipe" });
    execFileSync("git", ["config", "user.name", "Ferro Test"], { cwd: dir, stdio: "pipe" });
    execFileSync("git", ["config", "user.email", "test@ferro.invalid"], { cwd: dir, stdio: "pipe" });
    for (const [relPath, content] of Object.entries(files)) {
      const fullPath = join(dir, relPath);
      mkdirSync(dirname(fullPath), { recursive: true });
      writeFileSync(fullPath, content, "utf8");
    }
    execFileSync("git", ["add", "-A"], { cwd: dir, stdio: "pipe" });
    execFileSync("git", ["commit", "-m", "init"], { cwd: dir, stdio: "pipe" });
    if (setup) setup(dir);
    fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * Parse key=value lines written to a GitHub Actions GITHUB_OUTPUT file.
 * @param {string} outputPath
 * @returns {Record<string, string>}
 */
function parseGithubOutput(outputPath) {
  const out = {};
  if (!existsSync(outputPath)) return out;
  for (const line of readFileSync(outputPath, "utf8").split(/\r?\n/)) {
    if (!line.trim()) continue;
    const eq = line.indexOf("=");
    if (eq !== -1) {
      out[line.slice(0, eq)] = line.slice(eq + 1);
    }
  }
  return out;
}

test("ferro-release-compiler.yml exists and passes central repo policy guard", () => {
  assert.equal(existsSync(RELEASE_WF_PATH), true, "Expected .github/workflows/ferro-release-compiler.yml");
  const report = inspectWorkflowDirectory(join(REPO_ROOT, ".github", "workflows"), {
    isCentralRepo: true,
  });
  assert.equal(report.ok, true);
  assert.ok(report.files.includes("ferro-release-compiler.yml"));
});

test("ferro-release-compiler.yml declares required workflow_call contract, jobs, targets & gates", () => {
  const content = readFileSync(RELEASE_WF_PATH, "utf8");
  assert.match(content, /^name:\s*ferro-release-compiler$/m);
  assert.match(content, /^\s*workflow_call:/m);
  assert.match(content, /seed-version:/);
  assert.match(content, /default:\s*"0\.2\.0"/);
  assert.match(content, /^permissions:\s*\n\s*contents:\s*write$/m);

  // Required jobs and runners
  assert.match(content, /^  preflight:$/m);
  assert.match(content, /^  build-macos-arm64:$/m);
  assert.match(content, /^  build-linux-x86_64:$/m);
  assert.match(content, /^  build-linux-aarch64:$/m);
  assert.match(content, /^  publish:$/m);

  assert.match(content, /runs-on:\s*macos-15/);
  assert.match(content, /runs-on:\s*ubuntu-24\.04$/m);
  assert.match(content, /runs-on:\s*ubuntu-24\.04-arm$/m);
  assert.match(content, /runs-on:\s*ubuntu-latest/);

  // Critical build, cross-compile, native 3-stage, test, checksum, and publish invariants
  assert.match(content, /needs\.preflight\.outputs\.should_release == 'true'/);
  assert.match(content, /build --target linux-x86_64/);
  assert.match(content, /build --target linux-aarch64/);
  assert.match(content, /cc -O2 -no-pie -o \/tmp\/ferro-stage0/);
  assert.match(content, /cmp -s \/tmp\/s2\.ll \/tmp\/s3\.ll/);
  assert.match(content, /ratchet --metric/);
  assert.match(content, /sha256sum -c SHA256SUMS\.txt/);
  assert.match(content, /gh release create/);
  assert.match(content, /--repo "\$\{GITHUB_REPOSITORY\}"/);
  assert.match(content, /--target "\$\{GITHUB_SHA\}"/);
  assert.match(content, /GH_TOKEN:\s*\$\{\{\s*github\.token\s*\}\}/);
});

test("ferro-ci-compiler.yml supports both clean root layout and legacy ferro/ layout", () => {
  const content = readFileSync(COMPILER_CI_WF_PATH, "utf8");
  assert.match(content, /DRIVE_DIR="compiler\/drive"/);
  assert.match(content, /DRIVE_DIR="ferro\/compiler\/drive"/);
  assert.match(content, /FERRO_SEED="\.\/target\/release\/ferro"/);
  assert.match(content, /\.\/ferro\/target\/release\/ferro/);
  assert.match(content, /git rev-parse --verify HEAD:blood/);
  assert.match(content, /-name '\*\.blood'/);
});

test("preflight passes on clean root layout (0 .blood files, VERSION, CHANGELOG, selfhost_main.ferro)", () => {
  const yaml = readFileSync(RELEASE_WF_PATH, "utf8");
  const script = extractStepRunScript(yaml, "Validate release metadata, tag idempotency & repo hygiene");

  withTempGitRepo(
    {
      VERSION: "0.3.0\n",
      "CHANGELOG.md": "# Changelog\n\n## [0.3.0] — 2026-12-30\n\n- Clean root layout\n\n## [0.2.0] — 2026-12-28\n\n- Prev\n",
      "compiler/drive/selfhost_main.ferro": 'pub fn main() { std.sys.Stdio.write_out("ferro 0.3.0 (self-hosted pure-Ferro)\\n") }\n',
    },
    undefined,
    (dir) => {
      const outPath = join(dir, ".gh_output");
      const res = spawnSync("bash", ["-euo", "pipefail", "-c", script], {
        cwd: dir,
        env: { ...process.env, GITHUB_OUTPUT: outPath },
        encoding: "utf8",
      });
      assert.equal(res.status, 0, res.stderr || res.stdout);
      const outputs = parseGithubOutput(outPath);
      assert.equal(outputs.version, "0.3.0");
      assert.equal(outputs.tag, "v0.3.0");
      assert.equal(outputs.should_release, "true");
    },
  );
});

test("preflight skips idempotently when tag v${VERSION} already exists", () => {
  const yaml = readFileSync(RELEASE_WF_PATH, "utf8");
  const script = extractStepRunScript(yaml, "Validate release metadata, tag idempotency & repo hygiene");

  withTempGitRepo(
    {
      VERSION: "0.3.0\n",
      "CHANGELOG.md": "# Changelog\n\n## [0.3.0] — 2026-12-30\n\n- Done\n",
      "compiler/drive/selfhost_main.ferro": 'ferro 0.3.0\n',
    },
    (dir) => {
      execFileSync("git", ["tag", "v0.3.0"], { cwd: dir, stdio: "pipe" });
    },
    (dir) => {
      const outPath = join(dir, ".gh_output");
      const res = spawnSync("bash", ["-euo", "pipefail", "-c", script], {
        cwd: dir,
        env: { ...process.env, GITHUB_OUTPUT: outPath },
        encoding: "utf8",
      });
      assert.equal(res.status, 0, res.stderr || res.stdout);
      const outputs = parseGithubOutput(outPath);
      assert.equal(outputs.should_release, "false");
    },
  );
});

test("preflight skips cleanly when VERSION file is missing", () => {
  const yaml = readFileSync(RELEASE_WF_PATH, "utf8");
  const script = extractStepRunScript(yaml, "Validate release metadata, tag idempotency & repo hygiene");

  withTempGitRepo({ "README.md": "# Ferro\n" }, undefined, (dir) => {
    const outPath = join(dir, ".gh_output");
    const res = spawnSync("bash", ["-euo", "pipefail", "-c", script], {
      cwd: dir,
      env: { ...process.env, GITHUB_OUTPUT: outPath },
      encoding: "utf8",
    });
    assert.equal(res.status, 0, res.stderr || res.stdout);
    const outputs = parseGithubOutput(outPath);
    assert.equal(outputs.should_release, "false");
  });
});

test("preflight fails closed when forbidden .blood file exists without blood/ oracle directory", () => {
  const yaml = readFileSync(RELEASE_WF_PATH, "utf8");
  const script = extractStepRunScript(yaml, "Validate release metadata, tag idempotency & repo hygiene");

  withTempGitRepo(
    {
      VERSION: "0.3.0\n",
      "CHANGELOG.md": "## [0.3.0] — 2026-12-30\n- Notes\n",
      "compiler/drive/selfhost_main.ferro": "ferro 0.3.0\n",
      "std/stray.blood": "// forbidden\n",
    },
    undefined,
    (dir) => {
      const outPath = join(dir, ".gh_output");
      const res = spawnSync("bash", ["-euo", "pipefail", "-c", script], {
        cwd: dir,
        env: { ...process.env, GITHUB_OUTPUT: outPath },
        encoding: "utf8",
      });
      assert.notEqual(res.status, 0, "Expected non-zero exit when .blood file exists");
      assert.match(res.stdout + res.stderr, /\.blood/);
    },
  );
});

test("preflight fails closed on missing CHANGELOG entry or mismatched selfhost_main version", () => {
  const yaml = readFileSync(RELEASE_WF_PATH, "utf8");
  const script = extractStepRunScript(yaml, "Validate release metadata, tag idempotency & repo hygiene");

  withTempGitRepo(
    {
      VERSION: "0.3.0\n",
      "CHANGELOG.md": "## [0.2.0] — 2026-12-28\n- Old\n",
      "compiler/drive/selfhost_main.ferro": "ferro 0.3.0\n",
    },
    undefined,
    (dir) => {
      const res = spawnSync("bash", ["-euo", "pipefail", "-c", script], {
        cwd: dir,
        env: { ...process.env, GITHUB_OUTPUT: join(dir, ".gh_output") },
        encoding: "utf8",
      });
      assert.notEqual(res.status, 0);
      assert.match(res.stdout + res.stderr, /CHANGELOG\.md/);
    },
  );

  withTempGitRepo(
    {
      VERSION: "0.3.0\n",
      "CHANGELOG.md": "## [0.3.0] — 2026-12-30\n- New\n",
      "compiler/drive/selfhost_main.ferro": "ferro 0.2.0\n",
    },
    undefined,
    (dir) => {
      const res = spawnSync("bash", ["-euo", "pipefail", "-c", script], {
        cwd: dir,
        env: { ...process.env, GITHUB_OUTPUT: join(dir, ".gh_output") },
        encoding: "utf8",
      });
      assert.notEqual(res.status, 0);
      assert.match(res.stdout + res.stderr, /selfhost_main/);
    },
  );
});

test("preflight supports legacy ferro/ layout and checks HEAD:blood against origin/upstream-blood", () => {
  const yaml = readFileSync(RELEASE_WF_PATH, "utf8");
  const script = extractStepRunScript(yaml, "Validate release metadata, tag idempotency & repo hygiene");

  withTempGitRepo(
    {
      VERSION: "0.2.1\n",
      "CHANGELOG.md": "## [0.2.1] - 2026-12-30\n- Patch\n",
      "ferro/compiler/drive/selfhost_main.blood": "ferro 0.2.1\n",
      "blood/README.md": "frozen oracle\n",
    },
    (dir) => {
      const bloodTree = execFileSync("git", ["rev-parse", "HEAD:blood"], { cwd: dir, encoding: "utf8" }).trim();
      const fakeCommit = execFileSync(
        "git",
        ["commit-tree", bloodTree, "-m", "upstream-blood"],
        { cwd: dir, encoding: "utf8" },
      ).trim();
      execFileSync("git", ["update-ref", "refs/remotes/origin/upstream-blood", fakeCommit], { cwd: dir });
    },
    (dir) => {
      const outPath = join(dir, ".gh_output");
      const res = spawnSync("bash", ["-euo", "pipefail", "-c", script], {
        cwd: dir,
        env: { ...process.env, GITHUB_OUTPUT: outPath },
        encoding: "utf8",
      });
      assert.equal(res.status, 0, res.stderr || res.stdout);
      assert.equal(parseGithubOutput(outPath).should_release, "true");

      // Mutate blood/ so HEAD:blood drifts from origin/upstream-blood^{tree}
      writeFileSync(join(dir, "blood/README.md"), "mutated!\n", "utf8");
      execFileSync("git", ["add", "blood/README.md"], { cwd: dir });
      execFileSync("git", ["commit", "-m", "drift blood"], { cwd: dir });

      const drifted = spawnSync("bash", ["-euo", "pipefail", "-c", script], {
        cwd: dir,
        env: { ...process.env, GITHUB_OUTPUT: join(dir, ".gh_output2") },
        encoding: "utf8",
      });
      assert.notEqual(drifted.status, 0, "Expected failure when blood/ drifts");
      assert.match(drifted.stdout + drifted.stderr, /drifted/);
    },
  );
});

test("ferro-ci-compiler hygiene step passes on clean root layout and fails on stray .blood file", () => {
  const yaml = readFileSync(COMPILER_CI_WF_PATH, "utf8");
  const script = extractStepRunScript(yaml, "Verify blood/ oracle untouched or zero .blood files");

  withTempGitRepo(
    {
      "compiler/drive/selfhost_main.ferro": "// clean pure-Ferro\n",
    },
    undefined,
    (dir) => {
      const clean = spawnSync("bash", ["-euo", "pipefail", "-c", script], { cwd: dir, encoding: "utf8" });
      assert.equal(clean.status, 0, clean.stderr || clean.stdout);

      writeFileSync(join(dir, "compiler/drive/legacy.blood"), "// stray\n", "utf8");
      const dirty = spawnSync("bash", ["-euo", "pipefail", "-c", script], { cwd: dir, encoding: "utf8" });
      assert.notEqual(dirty.status, 0, "Expected failure when stray .blood file exists");
    },
  );
});

test("publish changelog extraction isolates only the target ## [X.Y.Z] section", () => {
  const yaml = readFileSync(RELEASE_WF_PATH, "utf8");
  const script = extractStepRunScript(yaml, "Extract release notes from CHANGELOG.md");

  withTempGitRepo(
    {
      "CHANGELOG.md": [
        "# Changelog",
        "",
        "## [0.3.0] — 2026-12-30",
        "",
        "### Added",
        "- Pure-Ferro root layout",
        "- Native Linux self-hosting",
        "",
        "## [0.2.0] — 2026-12-28",
        "",
        "- Earlier release notes that must not appear",
        "",
      ].join("\n"),
    },
    undefined,
    (dir) => {
      const notesPath = join(dir, "release_notes.md");
      const res = spawnSync("bash", ["-euo", "pipefail", "-c", script], {
        cwd: dir,
        env: {
          ...process.env,
          RELEASE_VERSION: "0.3.0",
          RELEASE_TAG: "v0.3.0",
          RELEASE_NOTES_PATH: notesPath,
        },
        encoding: "utf8",
      });
      assert.equal(res.status, 0, res.stderr || res.stdout);
      const notes = readFileSync(notesPath, "utf8");
      assert.match(notes, /Pure-Ferro root layout/);
      assert.match(notes, /Native Linux self-hosting/);
      assert.doesNotMatch(notes, /Earlier release notes/);
      assert.doesNotMatch(notes, /## \[0\.2\.0\]/);
    },
  );
});

test("publish SHA256SUMS.txt step generates, verifies, and fails closed on missing tarball", () => {
  const yaml = readFileSync(RELEASE_WF_PATH, "utf8");
  const script = extractStepRunScript(yaml, "Generate and verify SHA256SUMS.txt");

  const hasSha256sum = spawnSync("which", ["sha256sum"], { encoding: "utf8" }).status === 0;
  if (!hasSha256sum) return;

  const distDir = mkdtempSync(join(tmpdir(), "ferro-dist-test-"));
  try {
    writeFileSync(join(distDir, "ferro-v0.3.0-macos-arm64.tar.gz"), "macos-bytes", "utf8");
    writeFileSync(join(distDir, "ferro-v0.3.0-linux-x86_64.tar.gz"), "linux-x64-bytes", "utf8");
    writeFileSync(join(distDir, "ferro-v0.3.0-linux-aarch64.tar.gz"), "linux-arm64-bytes", "utf8");

    const ok = spawnSync("bash", ["-euo", "pipefail", "-c", script], {
      cwd: distDir,
      env: { ...process.env, RELEASE_TAG: "v0.3.0", RELEASE_DIST_DIR: distDir },
      encoding: "utf8",
    });
    assert.equal(ok.status, 0, ok.stderr || ok.stdout);
    const sums = readFileSync(join(distDir, "SHA256SUMS.txt"), "utf8");
    assert.match(sums, /ferro-v0\.3\.0-macos-arm64\.tar\.gz/);
    assert.match(sums, /ferro-v0\.3\.0-linux-x86_64\.tar\.gz/);
    assert.match(sums, /ferro-v0\.3\.0-linux-aarch64\.tar\.gz/);

    rmSync(join(distDir, "ferro-v0.3.0-linux-aarch64.tar.gz"));
    const missing = spawnSync("bash", ["-euo", "pipefail", "-c", script], {
      cwd: distDir,
      env: { ...process.env, RELEASE_TAG: "v0.3.0", RELEASE_DIST_DIR: distDir },
      encoding: "utf8",
    });
    assert.notEqual(missing.status, 0, "Expected non-zero exit when an arch tarball is missing");
  } finally {
    rmSync(distDir, { recursive: true, force: true });
  }
});

test("VERSION and CHANGELOG.md stay in SemVer lockstep", () => {
  const version = readFileSync(join(REPO_ROOT, "VERSION"), "utf8").trim();
  const changelog = readFileSync(join(REPO_ROOT, "CHANGELOG.md"), "utf8");
  assert.match(version, /^[0-9]+\.[0-9]+\.[0-9]+$/);
  assert.ok(changelog.includes(`## [${version}]`), `Expected CHANGELOG.md to contain ## [${version}]`);
});

for (const [jobName, target, buildStep, packageStep, tarballName] of [
  [
    "build-macos-arm64",
    "macos-arm64",
    "Build macOS ARM64 ferro-pkg helper",
    "Package macOS ARM64 release tarball",
    "ferro-v0.4.0-macos-arm64.tar.gz",
  ],
  [
    "build-linux-x86_64",
    "linux-x86_64",
    "Build Linux x86_64 ferro-pkg helper",
    "Package Linux x86_64 release tarball",
    "ferro-v0.4.0-linux-x86_64.tar.gz",
  ],
  [
    "build-linux-aarch64",
    "linux-aarch64",
    "Build Linux aarch64 ferro-pkg helper",
    "Package Linux aarch64 release tarball",
    "ferro-v0.4.0-linux-aarch64.tar.gz",
  ],
]) {
  test(`${jobName} compiles compiler/pkg with --target ${target} when present, cleans stale helper when absent, and fails closed`, () => {
    const jobYaml = extractJobBlock(readFileSync(RELEASE_WF_PATH, "utf8"), jobName);
    const buildIdx = jobYaml.indexOf(`- name: ${buildStep}`);
    const packageIdx = jobYaml.indexOf(`- name: ${packageStep}`);
    assert.notEqual(buildIdx, -1, `Expected step "${buildStep}" in ${jobName}`);
    assert.notEqual(packageIdx, -1, `Expected step "${packageStep}" in ${jobName}`);
    assert.ok(buildIdx < packageIdx, `"${buildStep}" must run before "${packageStep}"`);

    const rawScript = extractStepRunScript(jobYaml, buildStep);
    assert.match(rawScript, new RegExp(`--target ${target}`));

    const runCase = ({ pkgRelPath, buildExit = 0, versionExit = 0, stalePkg = false }) => {
      const root = mkdtempSync(join(tmpdir(), `ferro-rel-pkg-${target}-`));
      try {
        const repoDir = join(root, "repo");
        const sandboxTmp = join(root, "tmp");
        const logPath = join(root, "invocations.log");
        mkdirSync(repoDir, { recursive: true });
        mkdirSync(sandboxTmp, { recursive: true });

        if (pkgRelPath) {
          const fullPkgMain = join(repoDir, pkgRelPath, "main.ferro");
          mkdirSync(dirname(fullPkgMain), { recursive: true });
          writeFileSync(fullPkgMain, "// ferro-pkg\n", "utf8");
        }

        if (stalePkg) {
          writeFileSync(join(sandboxTmp, "ferro-pkg"), "#!/usr/bin/env bash\necho stale\n", "utf8");
          chmodSync(join(sandboxTmp, "ferro-pkg"), 0o755);
        }

        const mockStage3 = join(sandboxTmp, "ferro-stage3");
        writeFileSync(
          mockStage3,
          `#!/usr/bin/env bash
set -euo pipefail
printf '%s\\n' "$*" >> "${logPath}"
if [ ${buildExit} -ne 0 ]; then
  exit ${buildExit}
fi
out=""
while [ $# -gt 0 ]; do
  if [ "$1" = "-o" ]; then out="$2"; shift 2; else shift; fi
done
cat > "$out" <<'EOF'
#!/usr/bin/env bash
echo "ferro-pkg 0.4.0"
exit ${versionExit}
EOF
chmod 644 "$out"
`,
          "utf8",
        );
        chmodSync(mockStage3, 0o755);

        const script = rawScript.replaceAll("/tmp", sandboxTmp);
        const res = spawnSync("bash", ["-euo", "pipefail", "-c", script], {
          cwd: repoDir,
          encoding: "utf8",
        });
        const pkgPath = join(sandboxTmp, "ferro-pkg");
        const pkgExists = existsSync(pkgPath);
        const pkgExecutable = pkgExists && (statSync(pkgPath).mode & 0o111) !== 0;
        const log = existsSync(logPath) ? readFileSync(logPath, "utf8") : "";
        return { status: res.status, stdout: res.stdout, stderr: res.stderr, pkgExists, pkgExecutable, log };
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    };

    const rootLayout = runCase({ pkgRelPath: "compiler/pkg" });
    assert.equal(rootLayout.status, 0, rootLayout.stderr || rootLayout.stdout);
    assert.equal(rootLayout.pkgExists, true);
    assert.equal(rootLayout.pkgExecutable, true);
    assert.match(rootLayout.stdout, /ferro-pkg 0\.4\.0/);
    assert.match(rootLayout.log, new RegExp(`^build --target ${target} compiler/pkg -o .*/ferro-pkg\\n$`));

    const legacyLayout = runCase({ pkgRelPath: "ferro/compiler/pkg" });
    assert.equal(legacyLayout.status, 0, legacyLayout.stderr || legacyLayout.stdout);
    assert.equal(legacyLayout.pkgExists, true);
    assert.equal(legacyLayout.pkgExecutable, true);
    assert.match(legacyLayout.log, new RegExp(`^build --target ${target} ferro/compiler/pkg -o .*/ferro-pkg\\n$`));

    const absent = runCase({ pkgRelPath: null, stalePkg: true });
    assert.equal(absent.status, 0, absent.stderr || absent.stdout);
    assert.equal(absent.pkgExists, false, "Stale /tmp/ferro-pkg must be removed when compiler/pkg/main.ferro is absent");
    assert.equal(absent.log, "");

    const buildFail = runCase({ pkgRelPath: "compiler/pkg", buildExit: 19 });
    assert.equal(buildFail.status, 19, "ferro-pkg build failure must propagate fail-closed");

    const versionFail = runCase({ pkgRelPath: "compiler/pkg", versionExit: 23 });
    assert.equal(versionFail.status, 23, "ferro-pkg smoke check failure must propagate fail-closed");
  });

  test(`${jobName} packages executable ferro-pkg right next to ferro and omits stale helper when absent`, () => {
    const jobYaml = extractJobBlock(readFileSync(RELEASE_WF_PATH, "utf8"), jobName);
    const rawScript = extractStepRunScript(jobYaml, packageStep);

    const runPackage = ({ withPkg, staleStagePkg = false }) => {
      const root = mkdtempSync(join(tmpdir(), `ferro-rel-tar-${target}-`));
      try {
        const repoDir = join(root, "repo");
        const sandboxTmp = join(root, "tmp");
        const extractDir = join(root, "extracted");
        mkdirSync(repoDir, { recursive: true });
        mkdirSync(sandboxTmp, { recursive: true });
        mkdirSync(extractDir, { recursive: true });

        writeFileSync(join(repoDir, "VERSION"), "0.4.0\n", "utf8");
        writeFileSync(join(repoDir, "README.md"), "# Ferro\n", "utf8");

        writeFileSync(join(sandboxTmp, "ferro-stage3"), "#!/usr/bin/env bash\necho ferro\n", "utf8");
        chmodSync(join(sandboxTmp, "ferro-stage3"), 0o644);

        if (staleStagePkg) {
          mkdirSync(join(sandboxTmp, "dist-stage"), { recursive: true });
          writeFileSync(join(sandboxTmp, "dist-stage", "ferro-pkg"), "stale", "utf8");
          chmodSync(join(sandboxTmp, "dist-stage", "ferro-pkg"), 0o755);
        }

        if (withPkg) {
          writeFileSync(join(sandboxTmp, "ferro-pkg"), "#!/usr/bin/env bash\necho ferro-pkg\n", "utf8");
          chmodSync(join(sandboxTmp, "ferro-pkg"), 0o644);
        }

        const script = rawScript.replaceAll("/tmp", sandboxTmp);
        const res = spawnSync("bash", ["-euo", "pipefail", "-c", script], {
          cwd: repoDir,
          env: { ...process.env, RELEASE_VERSION: "0.4.0" },
          encoding: "utf8",
        });
        assert.equal(res.status, 0, res.stderr || res.stdout);

        const archivePath = join(sandboxTmp, "dist", tarballName);
        assert.equal(existsSync(archivePath), true, `Expected archive ${tarballName}`);
        const entries = execFileSync("tar", ["-tzf", archivePath], { encoding: "utf8" })
          .split(/\r?\n/)
          .filter(Boolean);
        execFileSync("tar", ["-xzf", archivePath, "-C", extractDir]);
        const ferroMode = statSync(join(extractDir, "ferro")).mode & 0o111;
        const pkgPath = join(extractDir, "ferro-pkg");
        const pkgExists = existsSync(pkgPath);
        const pkgMode = pkgExists ? statSync(pkgPath).mode & 0o111 : 0;
        return {
          entries,
          ferroExecutable: ferroMode !== 0,
          pkgExists,
          pkgExecutable: pkgMode !== 0,
        };
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    };

    const withPkgRes = runPackage({ withPkg: true });
    assert.deepEqual(withPkgRes.entries, ["ferro", "ferro-pkg", "VERSION", "README.md"]);
    assert.equal(withPkgRes.ferroExecutable, true);
    assert.equal(withPkgRes.pkgExists, true);
    assert.equal(withPkgRes.pkgExecutable, true);

    const withoutPkgRes = runPackage({ withPkg: false, staleStagePkg: true });
    assert.deepEqual(withoutPkgRes.entries, ["ferro", "VERSION", "README.md"]);
    assert.equal(withoutPkgRes.ferroExecutable, true);
    assert.equal(withoutPkgRes.pkgExists, false);
  });
}
