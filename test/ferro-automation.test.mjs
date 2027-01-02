// @ts-check
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

const read = (/** @type {string} */ name) => readFileSync(new URL(`../.github/workflows/${name}`, import.meta.url), "utf8");
const automation = read("ferro-automation.yml");

/** @param {string} step @returns {string} */
function script(step) {
  const at = automation.indexOf(` name: ${step}\n`);
  assert.ok(at > 0, `no step ${step}`);
  const from = automation.indexOf("run: |\n", at) + 7;
  const lines = [];
  for (const line of automation.slice(from).split("\n")) {
    if (line !== "" && !line.startsWith("          ")) break;
    lines.push(line.slice(10));
  }
  return lines.join("\n");
}

/** Runs the last step with a stand-in for ferro-ctl. @param {import("node:test").TestContext} t @param {string} answer @param {number} code */
function run(t, answer, code) {
  const temp = mkdtempSync(join(tmpdir(), "ferro-automation-"));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  mkdirSync(join(temp, "tools"));
  writeFileSync(join(temp, "answer.json"), answer);
  writeFileSync(join(temp, "tools/ferro-ctl"), `#!/bin/sh\necho "cloning secret-repo" >&2\ncat "${join(temp, "answer.json")}"\nexit ${code}\n`);
  chmodSync(join(temp, "tools/ferro-ctl"), 0o755);
  const summary = join(temp, "summary");
  const result = spawnSync("bash", ["-c", script("Do what is due")], { encoding: "utf8", env: { ...process.env, GH_TOKEN: "", RUNNER_TEMP: temp, GITHUB_STEP_SUMMARY: summary } });
  return { status: result.status, said: result.stdout + result.stderr + (existsSync(summary) ? readFileSync(summary, "utf8") : "") };
}

const answer = JSON.stringify({
  ok: true,
  updates: [{ repository: "secret-repo", action: "open" }, { repository: "ferro-x", action: "open" }, { repository: "ferro-y", action: "merge" }],
  releases: [{ repository: "secret-repo", result: "opened", text: "secret-repo 1.0.0" }, { repository: "ferro-x", result: "none", text: "" }],
});

test("the public log holds counts and never a repository name", (t) => {
  const { status, said } = run(t, answer, 0);
  assert.equal(status, 0, said);
  assert.match(said, /open: 2/);
  assert.match(said, /merge: 1/);
  assert.match(said, /opened: 1/);
  assert.doesNotMatch(said, /secret|ferro-x/);
});

test("a failure fails the job, still without a name", (t) => {
  const failed = run(t, answer, 1);
  assert.notEqual(failed.status, 0);
  assert.match(failed.said, /ferro-ctl fleet automate/);
  assert.doesNotMatch(failed.said, /secret/);
  const broken = run(t, "secret-repo crashed", 1);
  assert.notEqual(broken.status, 0);
  assert.doesNotMatch(broken.said, /secret/);
});

test("only main can use the key, and only the last step gets the token that changes repositories", () => {
  assert.match(automation, /\n {4}environment: automation\n/);
  assert.match(automation, /github\.ref == 'refs\/heads\/main'/);
  assert.doesNotMatch(automation, /pull_request|workflow_call/);
  assert.match(automation, /\npermissions: \{\}\n/);
  assert.equal(automation.split("steps.app.outputs.token").length - 1, 1);
  assert.ok(automation.indexOf("steps.app.outputs.token") > automation.indexOf("name: Do what is due"));
});

test("it uses the same compiler version as the pipeline", () => {
  const version = /FERRO_VERSION: "([^"]+)"/;
  assert.equal(version.exec(automation)?.[1], version.exec(read("ferro-pipeline.yml"))?.[1]);
});

test("its scripts are valid bash", () => {
  for (const step of ["Install the newest ferro-kit and ferro-ctl", "Do what is due"]) execFileSync("bash", ["-n", "-c", script(step)]);
});
