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
  const from = pipeline.indexOf("run: |\n", pipeline.indexOf(`- name: ${step}\n`)) + 7;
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
  execFileSync("tar", ["-czf", join(temp, "signed.tar.gz"), "-C", temp, "out"]);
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
  const inputs = pipeline.slice(pipeline.indexOf("    inputs:"), pipeline.indexOf("\npermissions:"));
  const names = [...inputs.matchAll(/^ {6}([a-z-]+):$/gm)].map((match) => match[1]);
  assert.deepEqual(names, ["workflows-ref"]);
  assert.match(inputs, /default: v2/);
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

test("only the sign job sees the signing key, and it waits for approval", () => {
  for (const name of ["workflow-policy-guard", "verify", "plan", "build", "inspect"]) assert.doesNotMatch(job(name), /secrets\./, name);
  for (const name of ["publish", "marketplace"]) assert.doesNotMatch(job(name), /FERRO_(SIGNING|NOTARY)/, name);
  assert.match(job("sign"), /^ {4}environment: release$/m);
  assert.doesNotMatch(job("sign"), /ferro-kit (build|test|verify)/);
});

test("the plan releases a new version once, and a library without files", (t) => {
  /** @param {string} dir @param {string} event */
  const plan = (dir, event) => {
    const out = join(dir, "output");
    writeFileSync(out, "");
    const run = spawnSync("bash", ["-c", script("Decide what to publish")], { cwd: dir, encoding: "utf8", env: { ...process.env, EVENT: event, GITHUB_OUTPUT: out } });
    return { status: run.status, output: readFileSync(out, "utf8") };
  };
  const app = repository(t, { app: {}, programs: [], plugin: "plugin" });
  assert.equal(plan(app, "push").output, "kind=release\nfiles=true\nplugin=plugin\n");
  assert.match(plan(app, "workflow_dispatch").output, /kind=preview/);
  git(app, "tag", "v1.2.0");
  assert.match(plan(app, "push").output, /kind=none/);
  const library = repository(t, {});
  assert.equal(plan(library, "push").output, "kind=release\nfiles=false\nplugin=\n");
  assert.equal(plan(library, "workflow_dispatch").status, 1);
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
