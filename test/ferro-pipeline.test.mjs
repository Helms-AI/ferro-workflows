// @ts-check
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

const pipeline = readFileSync(new URL("../.github/workflows/ferro-pipeline.yml", import.meta.url), "utf8");

/** @param {string} name @returns {string} */
function job(name) {
  const start = pipeline.indexOf(`\n  ${name}:\n`);
  assert.ok(start > 0, `no job ${name}`);
  const next = pipeline.slice(start + 3).search(/\n  [a-z#]/);
  return next < 0 ? pipeline.slice(start) : pipeline.slice(start, start + 3 + next);
}

/** @param {string} step @returns {string} */
function script(step) {
  const at = pipeline.indexOf(` name: ${step}\n`);
  assert.ok(at > 0, `no step ${step}`);
  const from = pipeline.indexOf("run: |\n", at) + 7;
  const lines = [];
  for (const line of pipeline.slice(from).split("\n")) {
    if (line !== "" && !line.startsWith("          ")) break;
    lines.push(line.slice(10));
  }
  return lines.join("\n");
}

/** @param {string} dir @param {...string} args @returns {string} */
const git = (dir, ...args) =>
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", "-C", dir, ...args], { encoding: "utf8" }).trim();

/** @param {import("node:test").TestContext} t @param {Record<string, unknown>} product @returns {string} */
function repository(t, product) {
  const dir = mkdtempSync(join(tmpdir(), "ferro-pipeline-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(join(dir, "VERSION"), "1.2.0\n");
  writeFileSync(join(dir, "CHANGELOG.md"), "# Changelog\n\n## [1.2.0] - 2027-01-01\n\n- New thing.\n\n## [1.1.0]\n\n- Old thing.\n");
  writeFileSync(join(dir, "ferro.product.json"), JSON.stringify(product));
  git(dir, "init", "-q");
  git(dir, "add", "-A");
  git(dir, "commit", "-qm", "start");
  return dir;
}

/** Runs the publish step with a stand-in for gh. @param {string} dir @param {Record<string, string>} env */
function publish(dir, env) {
  const temp = join(dir, "temp");
  const bin = join(dir, "bin");
  mkdirSync(bin, { recursive: true });
  mkdirSync(join(temp, "out/packages"), { recursive: true });
  writeFileSync(join(temp, "out/packages/app.dmg"), "x");
  writeFileSync(join(temp, "out/build.json"), JSON.stringify({ name: "Demo Scan Preview", command: "demo-scan-preview", branch: "feat/scan", version: "1.3.0-preview.scan.4+gabc", commit: git(dir, "rev-parse", "--short=7", "HEAD") }));
  execFileSync("tar", ["-czf", join(temp, "files.tar.gz"), "-C", temp, "out"]);
  writeFileSync(join(bin, "gh"), '#!/bin/sh\necho "$*" >> "$GH_LOG"\n[ "$2" = view ] && { [ -n "$GH_STATE" ] && echo "$GH_STATE" || exit 1; }\nexit 0\n');
  chmodSync(join(bin, "gh"), 0o755);
  const log = join(dir, "gh.log");
  writeFileSync(log, "");
  const run = spawnSync("bash", ["-c", script("Publish the GitHub Release")], {
    cwd: dir, encoding: "utf8",
    env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, RUNNER_TEMP: temp, GITHUB_REPOSITORY: "o/r", GH_LOG: log, GH_STATE: "", KIND: "release", FILES: "true", ...env },
  });
  return { status: run.status, output: run.stdout + run.stderr, calls: readFileSync(log, "utf8").trim().split("\n"), notes: () => readFileSync(join(temp, "notes.md"), "utf8") };
}

test("callers need no settings of their own, so every ferro.yml can be the same file", () => {
  assert.doesNotMatch(pipeline, /^ {4}inputs:/m);
});

const standard = readFileSync(new URL("../templates/ferro.yml", import.meta.url), "utf8");
const version = readFileSync(new URL("../VERSION", import.meta.url), "utf8").trim();

test("the standard ferro.yml names this version once, and nothing else is pinned", () => {
  const pins = standard.match(/@[^\s]+/g);
  assert.deepEqual(pins, [`@v${version}`]);
  assert.doesNotMatch(standard, /with:|workflows-ref/);
});

test("the guard runs from the same commit as the pipeline", () => {
  const guard = job("workflow-policy-guard");
  assert.match(guard, /repository: \$\{\{ job\.workflow_repository \}\}/);
  assert.match(guard, /ref: \$\{\{ job\.workflow_sha \}\}/);
});

test("main goes back into develop only after nothing failed", () => {
  const backmerge = job("backmerge");
  assert.match(backmerge, /uses: \.\/\.github\/workflows\/ferro-backmerge-develop\.yml/);
  assert.match(backmerge, /!contains\(needs\.\*\.result, 'failure'\)/);
  assert.match(backmerge, /needs\.verify\.result == 'success'/);
});

test("a Go repository gets the family's Go, checked every time", () => {
  assert.match(pipeline, /GO_SHA256: [0-9a-f]{64}/);
  for (const name of ["test", "build"]) assert.match(job(name), /\*?&?go\b/);
  assert.match(pipeline, /\$GO_SHA256  \$FILE" \| shasum -a 256 -c -/);
});

test("a .NET repository gets the family's .NET, checked every time", () => {
  assert.match(pipeline, /DOTNET_SHA512: [0-9a-f]{128}$/m);
  for (const name of ["test", "build"]) assert.match(job(name), /[*&]dotnet\b/);
  assert.match(pipeline, /\$DOTNET_SHA512  \$FILE" \| shasum -a 512 -c -/);
});

test("a repository's own Linux and Windows tests run on that kind of computer, with the finished files", () => {
  const dir = mkdtempSync(join(tmpdir(), "platform-tests-"));
  const repo = join(dir, "repo");
  const built = join(dir, "files", "out");
  mkdirSync(repo);
  mkdirSync(built, { recursive: true });
  writeFileSync(join(built, "build.json"), "{}");
  const run = (/** @type {Record<string, string[][]>} */ tests, /** @type {string} */ platform) => {
    writeFileSync(join(repo, "ferro.product.json"), JSON.stringify({ platform_tests: tests }));
    return spawnSync("bash", ["-c", script("Run the repository's tests for this platform")], { cwd: repo, encoding: "utf8", env: { ...process.env, RUNNER_TEMP: dir, PLATFORM: platform } });
  };
  const words = run({ "linux-aarch64": [["sh", "-c", 'echo "$1|$FERRO_BUILT"', "x", "a b; $(c)"], ["echo", "second"]] }, "linux-aarch64");
  assert.equal(words.status, 0, words.stderr);
  assert.ok(words.stdout.includes(`a b; $(c)|${built}`), words.stdout);
  assert.match(words.stdout, /second/);
  assert.notEqual(run({ "linux-aarch64": [["false"], ["true"]] }, "linux-aarch64").status, 0);
  const none = run({ "linux-aarch64": [["false"]] }, "windows-x86_64");
  assert.equal(none.status, 0, none.stderr);
  const order = ["Start every program", "Run the repository's tests for this platform"].map((name) => job("try").indexOf(name));
  assert.ok((order[0] ?? -1) > 0 && (order[1] ?? -1) > (order[0] ?? 0));
});

test("tests and releases use the same Xcode, chosen before anything is built", () => {
  assert.match(pipeline, /^ {2}XCODE_VERSION: "\d+\.\d+(\.\d+)?"$/m);
  for (const name of ["test", "build"]) {
    const text = job(name);
    const at = text.search(/- [&*]xcode\b/);
    assert.ok(at > 0, name);
    assert.ok(at < text.search(/- [&*]tools\b/), name);
  }
});

test("a missing Xcode stops the build instead of using an older one", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "ferro-xcode-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, "env");
  writeFileSync(file, "");
  const run = spawnSync("bash", ["-c", script("Choose Xcode")], { encoding: "utf8", env: { ...process.env, XCODE_VERSION: "0.0", GITHUB_ENV: file } });
  assert.equal(run.status, 1);
  assert.match(run.stdout, /::error::This computer has no Xcode 0\.0/);
  assert.equal(readFileSync(file, "utf8"), "");
});

test("a stuck job stops by itself", () => {
  for (const name of ["workflow-policy-guard", "test", "try", "verify", "plan", "build", "sign", "inspect", "inspect-others", "publish", "marketplace"]) {
    assert.match(job(name), /^ {4}timeout-minutes: \d+$/m, name);
  }
});

test("only signing sees an app's sign-in credentials, and a repository may have none", () => {
  const names = ["GOOGLE", "ONEDRIVE", "DROPBOX", "BOX"].flatMap((name) => [`FERRO_OAUTH_${name}_CLIENT_ID`, `FERRO_OAUTH_${name}_CLIENT_SECRET`]);
  for (const name of names) {
    assert.ok(job("sign").includes(`${name}: \${{ secrets.${name} }}`), name);
    assert.equal(pipeline.split(`secrets.${name} }}`).length, 2, name);
  }
  assert.doesNotMatch(script("Sign, notarize and package"), /FERRO_OAUTH/);
});

test("the ruleset's required check names stay the same", () => {
  assert.match(pipeline, /^ {4}name: workflow-policy-guard$/m);
  assert.match(pipeline, /^ {4}name: verify$/m);
});

test("ferro-kit comes from one exact commit", () => {
  assert.match(pipeline, /FERRO_KIT_COMMIT: [0-9a-f]{40}$/m);
});

test("the checks run before the build, and only pull requests start from a cache", () => {
  const order = ["Restore the build cache", "ferro-kit check", "ferro-kit test", "ferro-kit build", "ferro-kit package", "claude plugin validate", "Save the build cache"];
  const places = order.map((text) => pipeline.indexOf(text));
  assert.ok(places.every((place, i) => place > (places[i - 1] ?? 0)), places.join(" "));
  assert.match(pipeline, /Restore the build cache\n(?: +#.*\n)* +if: github\.event_name == 'pull_request'\n/);
});

test("the old architect program is not downloaded", () => {
  assert.doesNotMatch(pipeline, /architect/i);
});

test("only the sign job sees the signing key, from the release environment", () => {
  for (const name of ["workflow-policy-guard", "test", "try", "verify", "plan", "build", "inspect", "inspect-others"]) assert.doesNotMatch(job(name), /secrets\./, name);
  for (const name of ["publish", "marketplace"]) assert.doesNotMatch(job(name), /FERRO_(SIGNING|NOTARY)/, name);
  assert.match(job("sign"), /^ {4}environment: release$/m);
  assert.doesNotMatch(job("sign"), /ferro-kit (build|test|verify)/);
});

/** Runs one step and returns what it wrote to GITHUB_OUTPUT. @param {string} step @param {string} dir @param {Record<string, string>} env */
function outputs(step, dir, env) {
  const out = join(dir, "output");
  writeFileSync(out, "");
  const run = spawnSync("bash", ["-c", script(step)], { cwd: dir, encoding: "utf8", env: { ...process.env, GITHUB_OUTPUT: out, GITHUB_ENV: join(dir, "env"), ...env } });
  const lines = readFileSync(out, "utf8").trim().split("\n").filter(Boolean);
  return { status: run.status, log: run.stdout + run.stderr, values: Object.fromEntries(lines.map((line) => [line.slice(0, line.indexOf("=")), line.slice(line.indexOf("=") + 1)])) };
}

test("the plan releases a new version once, and a library without files", (t) => {
  /** @param {string} dir @param {string} event @param {string} files */
  const plan = (dir, event, files) => outputs("Decide what to publish", dir, { EVENT: event, FILES: files });
  const app = repository(t, { app: {}, programs: [], plugin: "plugin" });
  assert.deepEqual(plan(app, "push", "true").values, { marketplace: "ferro-marketplace", kind: "release", files: "true", plugin: "plugin" });
  assert.equal(plan(app, "workflow_dispatch", "true").values.kind, "preview");
  git(app, "tag", "v1.2.0");
  assert.equal(plan(app, "push", "true").values.kind, "none");
  const library = repository(t, {});
  assert.deepEqual(plan(library, "push", "false").values, { marketplace: "ferro-marketplace", kind: "release", files: "false", plugin: "" });
  assert.equal(plan(library, "workflow_dispatch", "false").status, 1);
  assert.equal(plan(repository(t, { marketplace: "marketplace" }), "push", "true").values.marketplace, "marketplace");
  assert.equal(plan(repository(t, { marketplace: "someone/else" }), "push", "true").status, 1);
});

test("only ready platforms are released, and the others are still tried", (t) => {
  /** @param {Record<string, unknown>} product */
  const list = (product) => {
    const { values, log } = outputs("List the platforms", repository(t, product), {});
    const names = (/** @type {string | undefined} */ json) => JSON.parse(json ?? log).map((/** @type {{platform: string}} */ one) => one.platform);
    return { mac: values.mac, ready: values.ready, later: values.in_progress, others: names(values.others), released: names(values.released) };
  };
  assert.deepEqual(list({ programs: [{}], platforms: { "macos-arm64": "ready", "linux-x86_64": "ready", "windows-x86_64": "in-progress" } }),
    { mac: "true", ready: "true", later: "true", others: ["linux-x86_64", "windows-x86_64"], released: ["linux-x86_64"] });
  assert.deepEqual(list({ app: {} }), { mac: "true", ready: "true", later: "false", others: [], released: [] });
  assert.deepEqual(list({ programs: [{}], platforms: { "linux-aarch64": "ready" } }), { mac: "false", ready: "true", later: "false", others: ["linux-aarch64"], released: ["linux-aarch64"] });
  assert.deepEqual(list({}), { mac: "false", ready: "false", later: "false", others: [], released: [] });
});

test("a library publishes files only when it has some", (t) => {
  /** @param {Record<string, unknown>} product */
  const files = (product) => outputs("List the platforms", repository(t, product), {}).values.files;
  assert.equal(files({}), "false");
  assert.equal(files({ built_files: [{ file: "a.wasm", build: ["make", "{out}"] }] }), "true");
  assert.equal(files({ release_files: ["schema.json"] }), "true");
  assert.equal(files({ programs: [{}] }), "true");
  assert.equal(files({ programs: [{}], platforms: { "linux-x86_64": "in-progress" } }), "false");
});

test("a program must start on its platform and report the version", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "ferro-start-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  /** @param {string} body @param {string[]} smoke @param {string} platform */
  const start = (body, smoke = [], platform = "linux-x86_64") => {
    const files = join(dir, "build");
    rmSync(files, { recursive: true, force: true });
    rmSync(join(dir, "files"), { recursive: true, force: true });
    mkdirSync(join(files, "plugin/runtime"), { recursive: true });
    for (const name of ["demo", "demo-linux-x86_64"]) writeFileSync(join(files, "plugin/runtime", name), `#!/bin/sh\n${body}\n`, { mode: 0o755 });
    writeFileSync(join(files, "build.json"), JSON.stringify({ version: "1.2.0", programs: [{ name: "demo", platform: "linux-x86_64", path: "plugin/runtime/demo-linux-x86_64", smoke }] }));
    execFileSync("tar", ["-czf", join(dir, "try.tar.gz"), "-C", files, "."]);
    const run = spawnSync("bash", ["-c", script("Start every program")], { encoding: "utf8", env: { ...process.env, RUNNER_TEMP: dir, RUNNER_OS: "Linux", ARCHIVE: "try.tar.gz", PLATFORM: platform } });
    return { status: run.status, output: run.stdout + run.stderr };
  };
  const good = start('[ "$1" = --version ] && echo "demo 1.2.0"; [ "$1" != broken ]', ["status", "a b"]);
  assert.equal(good.status, 0, good.output);
  assert.match(good.output, /runtime\/demo --version: demo 1\.2\.0/);
  assert.match(start("echo demo 1.1.0").output, /does not report 1\.2\.0/);
  assert.notEqual(start('[ "$1" = --version ] && echo "demo 1.2.0"; [ "$1" != broken ]', ["broken"]).status, 0);
  assert.match(start("echo 1.2.0", [], "windows-x86_64").output, /holds no program for windows-x86_64/);
});

test("verify stands for every ready platform", () => {
  const verify = (/** @type {string} */ TESTED, /** @type {string} */ TRIED) => spawnSync("bash", ["-c", script("Require every ready platform")], { env: { ...process.env, TESTED, TRIED } }).status === 0;
  assert.ok(verify("success", "success") && verify("success", "skipped"));
  assert.ok(!verify("failure", "skipped") && !verify("success", "failure") && !verify("success", "cancelled") && !verify("cancelled", "skipped"));
  assert.match(job("verify"), /^ {4}if: always\(\)$/m);
  assert.match(job("try"), /continue-on-error: \$\{\{ !matrix\.target\.ready \}\}/);
});

test("a skipped job above never skips a release job by accident", () => {
  for (const name of ["plan", "build", "sign", "inspect", "inspect-others", "publish", "marketplace"]) assert.match(job(name), /!cancelled\(\)/, name);
  assert.match(job("publish"), /!contains\(needs\.\*\.result, 'failure'\)/);
});

test("a release builds ready platforms only, and Zig is checked every time", () => {
  assert.match(job("build"), /OPTIONS=\(--platform ready /);
  assert.match(pipeline, /ZIG_SHA256: [0-9a-f]{64}$/m);
  assert.match(script("Install Zig"), /\$ZIG_SHA256 {2}\$FILE" \| shasum -a 256 -c -/);
});

test("a release starts as a draft and becomes public last", (t) => {
  const dir = repository(t, { name: "Demo" });
  const run = publish(dir, {});
  assert.equal(run.status, 0, run.output);
  assert.deepEqual(run.calls.map((call) => call.split(" ")[1]), ["view", "create", "upload", "edit"]);
  assert.match(run.calls[1] ?? "", new RegExp(`^release create v1\\.2\\.0 .*--draft --target ${git(dir, "rev-parse", "HEAD")} --title Demo 1\\.2\\.0`));
  assert.match(run.calls[3] ?? "", /--draft=false$/);
  assert.equal(run.notes().trim(), "- New thing.");
});

test("a stopped run continues its draft, and a finished one changes nothing", (t) => {
  const dir = repository(t, { name: "Demo" });
  assert.deepEqual(publish(dir, { GH_STATE: "true" }).calls.map((call) => call.split(" ")[1]), ["view", "upload", "edit"]);
  assert.deepEqual(publish(dir, { GH_STATE: "false" }).calls.map((call) => call.split(" ")[1]), ["view"]);
});

test("a preview is a prerelease whose tag never counts as a version", (t) => {
  const run = publish(repository(t, { name: "Demo" }), { KIND: "preview" });
  assert.equal(run.status, 0, run.output);
  assert.match(run.calls[1] ?? "", /^release create preview-demo-scan-preview-1\.3\.0-preview\.scan\.4 .*--title Demo Scan Preview .*--prerelease$/);
});

test("a library publishes notes without files, and needs notes", (t) => {
  const dir = repository(t, { name: "Lib" });
  assert.deepEqual(publish(dir, { FILES: "false" }).calls.map((call) => call.split(" ")[1]), ["view", "create", "edit"]);
  writeFileSync(join(dir, "CHANGELOG.md"), "## [1.2.0]\n\n## [1.1.0]\n- Old\n");
  const empty = publish(dir, { FILES: "false" });
  assert.equal(empty.status, 1);
  assert.deepEqual(empty.calls, [""]);
});

test('signing passes the full certificate name, which ends in the team', () => {
  const filter = /find-identity -v -p codesigning "\$KEYCHAIN" \| (awk .+)\)"/.exec(pipeline)?.[1];
  assert.ok(filter);
  const listed = '  1) 0123456789ABCDEF0123456789ABCDEF01234567 "Developer ID Application: Example (ABCDE12345)"\n     1 valid identities found\n';
  assert.equal(execFileSync('sh', ['-c', filter], { input: listed, encoding: 'utf8' }), 'Developer ID Application: Example (ABCDE12345)\n');
});

/** Runs one step of the siblings job with a stand-in for git. @param {import("node:test").TestContext} t @param {string} step @param {Record<string, string>} env @param {string} [ref] @param {(dir: string) => void} [prepare] */
function siblings(t, step, env, ref = "v1.0.0", prepare = () => {}) {
  const dir = repository(t, { siblings: ["Helms-AI/ferro-ui@v0.7.3", `Helms-AI/ferro-secret@${ref}`] });
  prepare(dir);
  const bin = join(dir, "bin");
  mkdirSync(bin);
  writeFileSync(join(bin, "git"), '#!/bin/sh\necho "$* [$GIT_CONFIG_KEY_0]" >> "$GIT_LOG"\ncase "$*" in *ls-remote*ferro-secret*) exit 128 ;; "init -q "*) mkdir -p "$3/.git" ;; esac\nexit 0\n');
  chmodSync(join(bin, "git"), 0o755);
  const log = join(dir, "git.log");
  writeFileSync(log, "");
  const result = outputs(step, dir, { ...env, PATH: `${bin}:${process.env.PATH}`, RUNNER_TEMP: dir, GIT_LOG: log });
  return { ...result, dir, git: readFileSync(log, "utf8") };
}

test("only siblings that the public cannot read are called private", (t) => {
  assert.deepEqual(siblings(t, "Find private siblings", {}).values, { private: "ferro-secret" });
});

test("a private sibling lands where ferro-kit looks for a finished copy", (t) => {
  const found = siblings(t, "Fetch private siblings", { TOKEN: "t0ken", PRIVATE: "ferro-secret" });
  assert.equal(found.status, 0, found.log);
  assert.match(found.log, /::add-mask::/);
  assert.match(found.git, /fetch -q --depth 1 https:\/\/github\.com\/Helms-AI\/ferro-secret\.git refs\/tags\/v1\.0\.0/);
  assert.doesNotMatch(found.git, /ferro-ui/);
  assert.match(execFileSync("tar", ["-tzf", join(found.dir, "siblings.tar.gz")], { encoding: "utf8" }), /^siblings\/Helms-AI-ferro-secret@v1\.0\.0\/ferro-secret\/\.git\/ferro-kit-ready$/m);
});

test("a preview of another branch gets the private siblings of both branches", (t) => {
  /** @param {string} dir */
  const preview = (dir) => {
    mkdirSync(join(dir, "preview"));
    writeFileSync(join(dir, "preview/ferro.product.json"), JSON.stringify({ siblings: ["Helms-AI/ferro-secret@v1.1.0", "Helms-AI/ferro-ui@v0.7.3"] }));
  };
  assert.deepEqual(siblings(t, "Find private siblings", {}, "v1.0.0", preview).values, { private: "ferro-secret" });
  const found = siblings(t, "Fetch private siblings", { TOKEN: "t0ken", PRIVATE: "ferro-secret" }, "v1.0.0", preview);
  assert.equal(found.status, 0, found.log);
  for (const tag of ["v1.0.0", "v1.1.0"]) assert.ok(found.git.includes(`refs/tags/${tag} `), tag);
  assert.doesNotMatch(found.git, /ferro-ui/);
  assert.match(job("siblings"), /ref: \$\{\{ github\.event\.inputs\.branch \}\}\n {10}path: preview/);
});

test("a private sibling needs a version tag", (t) => {
  const found = siblings(t, "Fetch private siblings", { TOKEN: "t0ken", PRIVATE: "ferro-secret" }, "develop");
  assert.equal(found.status, 1);
  assert.match(found.log, /must name a version tag/);
});

test("the job that reads private siblings runs no project code, and only in a private repository", () => {
  const fetch = job("siblings");
  assert.match(fetch, /^ {4}if: github\.event\.repository\.private$/m);
  assert.match(fetch, /permission-contents: read/);
  assert.doesNotMatch(fetch, /permission-[a-z-]+: write|FERRO_(SIGNING|NOTARY)|ferro-kit (fetch|test|build|check)|npm|swift/);
});

test("skipping the siblings job never skips or hides another job", () => {
  assert.match(job("test"), /needs\.siblings\.result == 'success' \|\| needs\.siblings\.result == 'skipped'/);
  assert.match(job("try"), /!cancelled\(\) && needs\.test\.result == 'success'/);
});

test("every job that builds fetches the locked Ferro packages first", () => {
  for (const name of ["test", "build"]) {
    const steps = job(name);
    const fetch = steps.indexOf("locked-packages");
    assert.ok(fetch > 0 && fetch < steps.search(/ferro-kit (test|build)/), name);
  }
});

test("a preview of another branch also gets the packages that branch locks", (t) => {
  const dir = repository(t, {});
  const bin = join(dir, "bin");
  mkdirSync(bin);
  writeFileSync(join(bin, "ferro"), '#!/bin/sh\necho "$* $(cat package.lock)" >> "$FERRO_LOG"\n');
  chmodSync(join(bin, "ferro"), 0o755);
  writeFileSync(join(dir, "package.lock"), "branch");
  git(dir, "add", "package.lock");
  git(dir, "commit", "-qm", "lock");
  git(dir, "update-ref", "refs/remotes/origin/feat/x", "HEAD");
  writeFileSync(join(dir, "package.lock"), "start");
  const log = join(dir, "ferro.log");
  /** @param {string} branch */
  const fetched = (branch) => {
    writeFileSync(log, "");
    const run = outputs("Fetch locked Ferro packages", dir, { BRANCH: branch, PATH: `${bin}:${process.env.PATH}`, RUNNER_TEMP: dir, FERRO_LOG: log });
    assert.equal(run.status, 0, run.log);
    return readFileSync(log, "utf8");
  };
  assert.equal(fetched(""), "pkg fetch --frozen start\n");
  assert.equal(fetched("feat/x"), "pkg fetch --frozen start\npkg fetch --frozen branch\n");
  rmSync(join(dir, "package.lock"));
  assert.equal(fetched(""), "");
});
