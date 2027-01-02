// @ts-check
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const pipeline = readFileSync(new URL("../.github/workflows/ferro-pipeline.yml", import.meta.url), "utf8");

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

test("the old architect program is not downloaded and no secret is used", () => {
  assert.doesNotMatch(pipeline, /architect|secrets\./i);
});
