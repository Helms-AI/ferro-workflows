import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { inspectWorkflowDirectory } from "../scripts/workflow-policy-guard.mjs";

function withTempWorkflows(files, fn) {
  const root = mkdtempSync(join(tmpdir(), "ferro-wf-guard-"));
  const wfDir = join(root, ".github", "workflows");
  mkdirSync(wfDir, { recursive: true });
  try {
    for (const [name, content] of Object.entries(files)) {
      writeFileSync(join(wfDir, name), content, "utf8");
    }
    return fn(wfDir, root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

const VALID_THIN_CALLER = `name: ferro
on:
  push:
    branches: [main, develop]
  pull_request:
    branches: [main, develop]
permissions:
  contents: read
jobs:
  ferro:
    uses: Helms-AI/ferro-workflows/.github/workflows/ferro-ci-lib.yml@v1
    with:
      ferro-version: "0.2.0"
    secrets: inherit
`;

test("valid thin caller passes", () => {
  withTempWorkflows({ "ferro.yml": VALID_THIN_CALLER }, (wfDir) => {
    const report = inspectWorkflowDirectory(wfDir, { repoProfile: "lib" });
    assert.equal(report.schema_version, 1);
    assert.equal(report.ok, true);
    assert.equal(report.repo_profile, "lib");
    assert.deepEqual(report.files, ["ferro.yml"]);
    assert.deepEqual(report.violations, []);
  });
});

test("missing workflows directory fails", () => {
  const root = mkdtempSync(join(tmpdir(), "ferro-wf-missing-"));
  try {
    const report = inspectWorkflowDirectory(join(root, ".github", "workflows"));
    assert.equal(report.ok, false);
    assert.ok(report.violations.some((v) => v.code === "MISSING_WORKFLOWS_DIR"));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("missing ferro.yml fails", () => {
  withTempWorkflows({}, (wfDir) => {
    const report = inspectWorkflowDirectory(wfDir);
    assert.equal(report.ok, false);
    assert.ok(report.violations.some((v) => v.code === "MISSING_FERRO_YML"));
  });
});

test("extra bespoke workflow file fails", () => {
  withTempWorkflows(
    { "ferro.yml": VALID_THIN_CALLER, "custom-ci.yml": "name: custom\n" },
    (wfDir) => {
      const report = inspectWorkflowDirectory(wfDir);
      assert.equal(report.ok, false);
      assert.ok(report.violations.some((v) => v.code === "EXTRA_WORKFLOW_FILE" && v.file === "custom-ci.yml"));
    },
  );
});

test("inline steps block fails", () => {
  const bad = `name: ferro
on: push
jobs:
  ferro:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
`;
  withTempWorkflows({ "ferro.yml": bad }, (wfDir) => {
    const report = inspectWorkflowDirectory(wfDir);
    assert.equal(report.ok, false);
    assert.ok(report.violations.some((v) => v.code === "INLINE_STEPS_FORBIDDEN"));
  });
});

test("inline run block fails", () => {
  const bad = `name: ferro
on: push
jobs:
  ferro:
    uses: Helms-AI/ferro-workflows/.github/workflows/ferro-ci-lib.yml@v1
    run: echo nope
`;
  withTempWorkflows({ "ferro.yml": bad }, (wfDir) => {
    const report = inspectWorkflowDirectory(wfDir);
    assert.equal(report.ok, false);
    assert.ok(report.violations.some((v) => v.code === "INLINE_RUN_FORBIDDEN"));
  });
});

test("non-central uses target fails", () => {
  const bad = `name: ferro
on: push
jobs:
  ferro:
    uses: some-org/other-repo/.github/workflows/ci.yml@v1
`;
  withTempWorkflows({ "ferro.yml": bad }, (wfDir) => {
    const report = inspectWorkflowDirectory(wfDir);
    assert.equal(report.ok, false);
    assert.ok(report.violations.some((v) => v.code === "NON_CENTRAL_USES"));
  });
});

test("unpinned or invalid ref fails", () => {
  const bad = `name: ferro
on: push
jobs:
  ferro:
    uses: Helms-AI/ferro-workflows/.github/workflows/ferro-ci-lib.yml@feature-branch
`;
  withTempWorkflows({ "ferro.yml": bad }, (wfDir) => {
    const report = inspectWorkflowDirectory(wfDir);
    assert.equal(report.ok, false);
    assert.ok(report.violations.some((v) => v.code === "NON_CENTRAL_USES"));
  });
});

test("multiple valid central jobs in ferro.yml pass (e.g. compiler + plugin)", () => {
  const multi = `name: ferro
on:
  push:
    branches: [main]
jobs:
  compiler:
    uses: Helms-AI/ferro-workflows/.github/workflows/ferro-ci-compiler.yml@v1.0.0
  plugin:
    uses: Helms-AI/ferro-workflows/.github/workflows/ferro-ci-plugin.yml@0123456789abcdef0123456789abcdef01234567
    with:
      plugin-path: plugin
    secrets: inherit
`;
  withTempWorkflows({ "ferro.yml": multi }, (wfDir) => {
    const report = inspectWorkflowDirectory(wfDir);
    assert.equal(report.ok, true);
    assert.deepEqual(report.violations, []);
  });
});

test("central repo self-check allows reusable workflow definitions", () => {
  withTempWorkflows(
    {
      "ci.yml": "name: ci\non: push\njobs:\n  test:\n    runs-on: ubuntu-latest\n    steps:\n      - run: echo ok\n",
      "ferro-ci-lib.yml": "name: ferro-ci-lib\non: workflow_call\njobs:\n  verify:\n    runs-on: macos-15\n    steps:\n      - run: echo ok\n",
      "ferro-policy-guard.yml": "name: ferro-policy-guard\non: workflow_call\njobs:\n  workflow-policy-guard:\n    runs-on: ubuntu-latest\n    steps:\n      - run: echo ok\n",
    },
    (wfDir) => {
      const report = inspectWorkflowDirectory(wfDir, { isCentralRepo: true });
      assert.equal(report.ok, true);
      assert.deepEqual(report.violations, []);
    },
  );
});

test("central repo self-check rejects unexpected non-ferro workflow file", () => {
  withTempWorkflows(
    {
      "ci.yml": "name: ci\non: push\njobs:\n  test:\n    runs-on: ubuntu-latest\n    steps:\n      - run: echo ok\n",
      "rogue.yml": "name: rogue\non: push\n",
    },
    (wfDir) => {
      const report = inspectWorkflowDirectory(wfDir, { isCentralRepo: true });
      assert.equal(report.ok, false);
      assert.ok(report.violations.some((v) => v.code === "INVALID_CENTRAL_WORKFLOW_FILE"));
    },
  );
});
