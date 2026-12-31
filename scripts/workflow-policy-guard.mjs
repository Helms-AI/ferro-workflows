#!/usr/bin/env node
// @ts-check
/**
 * Thin-Caller-Only workflow policy guard for the Ferro ecosystem.
 *
 * Enforces that every Ferro repository contains only `.github/workflows/ferro.yml`
 * and delegates every job to `Helms-AI/ferro-workflows/.github/workflows/ferro-*.yml@<ref>`
 * with zero inline `steps:` or `run:` blocks.
 *
 * @typedef {{ code: string, file: string, message: string }} PolicyViolation
 * @typedef {{ schema_version: 1, ok: boolean, repo_profile: string, files: string[], violations: PolicyViolation[] }} PolicyReport
 * @typedef {{ repoProfile?: string, isCentralRepo?: boolean, allowedRef?: string }} InspectOptions
 */

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { pathToFileURL } from "node:url";

const CENTRAL_USES_RE =
  /^Helms-AI\/ferro-workflows\/\.github\/workflows\/ferro-[a-z0-9-]+\.yml@(v[0-9]+(\.[0-9]+(\.[0-9]+)?)?|main|[0-9a-f]{40})$/;

const CENTRAL_ALLOWED_FILE_RE = /^(ci\.yml|ferro-[a-z0-9-]+\.yml)$/;

/**
 * Strip YAML comments outside quoted strings for simple line-based inspection.
 * @param {string} line
 * @returns {string}
 */
function stripComment(line) {
  let quote = "";
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quote) {
      if (ch === "\\" && quote === '"') {
        i++;
      } else if (ch === quote) {
        quote = "";
      }
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === "#" && (i === 0 || /\s/.test(line[i - 1] ?? ""))) {
      return line.slice(0, i);
    }
  }
  return line;
}

/**
 * Unwrap simple surrounding single or double quotes from a scalar YAML value.
 * @param {string} value
 * @returns {string}
 */
function unquote(value) {
  const trimmed = value.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

/**
 * Parse top-level job blocks and validate thin-caller invariants.
 * @param {string} file
 * @param {string} content
 * @returns {PolicyViolation[]}
 */
function validateThinCallerYaml(file, content) {
  /** @type {PolicyViolation[]} */
  const violations = [];
  const rawLines = content.split(/\r?\n/);

  let inJobs = false;
  let jobsIndent = -1;
  let jobIndent = -1;
  let propIndent = -1;
  let currentJob = "";
  let currentJobUses = "";
  let sawAnyJob = false;

  const flushJob = () => {
    if (!currentJob) return;
    if (!currentJobUses) {
      violations.push({
        code: "MISSING_CENTRAL_USES",
        file,
        message: `Job "${currentJob}" must delegate via uses: Helms-AI/ferro-workflows/.github/workflows/ferro-*.yml@<ref>.`,
      });
    } else if (!CENTRAL_USES_RE.test(currentJobUses)) {
      violations.push({
        code: "NON_CENTRAL_USES",
        file,
        message: `Job "${currentJob}" uses disallowed workflow "${currentJobUses}". Must match Helms-AI/ferro-workflows/.github/workflows/ferro-*.yml@<vX|vX.Y.Z|main|sha>.`,
      });
    }
    currentJob = "";
    currentJobUses = "";
    propIndent = -1;
  };

  for (const rawLine of rawLines) {
    const cleaned = stripComment(rawLine);
    if (!cleaned.trim()) continue;
    const indent = cleaned.length - cleaned.trimStart().length;
    const trimmed = cleaned.trim();

    if (!inJobs) {
      if (indent === 0 && /^jobs\s*:/.test(trimmed)) {
        inJobs = true;
        jobsIndent = 0;
      }
      continue;
    }

    if (indent <= jobsIndent) {
      flushJob();
      inJobs = false;
      continue;
    }

    if (jobIndent === -1 || indent < jobIndent) {
      jobIndent = indent;
    }

    if (indent === jobIndent) {
      const m = /^([A-Za-z0-9_-]+)\s*:/.exec(trimmed);
      if (m) {
        flushJob();
        currentJob = m[1] ?? "";
        sawAnyJob = true;
        propIndent = -1;
      }
      continue;
    }

    if (!currentJob) continue;
    if (propIndent === -1) propIndent = indent;

    if (indent === propIndent) {
      if (/^steps\s*:/.test(trimmed)) {
        violations.push({
          code: "INLINE_STEPS_FORBIDDEN",
          file,
          message: `Job "${currentJob}" contains forbidden inline "steps:". Move logic to Helms-AI/ferro-workflows.`,
        });
      } else if (/^run\s*:/.test(trimmed)) {
        violations.push({
          code: "INLINE_RUN_FORBIDDEN",
          file,
          message: `Job "${currentJob}" contains forbidden inline "run:". Move logic to Helms-AI/ferro-workflows.`,
        });
      } else if (/^uses\s*:/.test(trimmed)) {
        currentJobUses = unquote(trimmed.replace(/^uses\s*:\s*/, ""));
      }
    } else if (/^(?:-\s+)?run\s*:/.test(trimmed)) {
      violations.push({
        code: "INLINE_RUN_FORBIDDEN",
        file,
        message: `Job "${currentJob}" contains forbidden inline "run:". Move logic to Helms-AI/ferro-workflows.`,
      });
    } else if (/^steps\s*:/.test(trimmed)) {
      violations.push({
        code: "INLINE_STEPS_FORBIDDEN",
        file,
        message: `Job "${currentJob}" contains forbidden inline "steps:". Move logic to Helms-AI/ferro-workflows.`,
      });
    }
  }

  flushJob();

  if (!sawAnyJob) {
    violations.push({
      code: "NO_JOBS_DEFINED",
      file,
      message: `Thin caller ${file} must define at least one job calling Helms-AI/ferro-workflows.`,
    });
  }

  return violations;
}

/**
 * Inspect a repository's `.github/workflows` directory against the centralized workflow policy.
 * @param {string} workflowsDir
 * @param {InspectOptions} [options]
 * @returns {PolicyReport}
 */
export function inspectWorkflowDirectory(workflowsDir, options = {}) {
  const repoProfile = options.repoProfile ?? (options.isCentralRepo ? "workflows" : "caller");
  /** @type {PolicyViolation[]} */
  const violations = [];

  if (!existsSync(workflowsDir) || !statSync(workflowsDir).isDirectory()) {
    violations.push({
      code: "MISSING_WORKFLOWS_DIR",
      file: ".github/workflows",
      message: "Missing .github/workflows directory; expected centralized thin caller ferro.yml.",
    });
    return { schema_version: 1, ok: false, repo_profile: repoProfile, files: [], violations };
  }

  const files = readdirSync(workflowsDir)
    .filter((entry) => !entry.startsWith("."))
    .sort();

  if (options.isCentralRepo) {
    for (const file of files) {
      if (!CENTRAL_ALLOWED_FILE_RE.test(file)) {
        violations.push({
          code: "INVALID_CENTRAL_WORKFLOW_FILE",
          file,
          message: `Unexpected workflow file "${file}" in central workflows repo (expected ci.yml or ferro-*.yml).`,
        });
      }
    }
    if (!files.includes("ci.yml")) {
      violations.push({
        code: "MISSING_CENTRAL_CI",
        file: "ci.yml",
        message: "Central workflows repo must include ci.yml.",
      });
    }
    return {
      schema_version: 1,
      ok: violations.length === 0,
      repo_profile: repoProfile,
      files,
      violations,
    };
  }

  for (const file of files) {
    if (file !== "ferro.yml") {
      violations.push({
        code: "EXTRA_WORKFLOW_FILE",
        file,
        message: `Bespoke workflow file "${file}" is forbidden. Only ferro.yml (thin caller to Helms-AI/ferro-workflows) is allowed.`,
      });
    }
  }

  if (!files.includes("ferro.yml")) {
    violations.push({
      code: "MISSING_FERRO_YML",
      file: "ferro.yml",
      message: "Missing required .github/workflows/ferro.yml thin caller.",
    });
  } else {
    const content = readFileSync(join(workflowsDir, "ferro.yml"), "utf8");
    violations.push(...validateThinCallerYaml("ferro.yml", content));
  }

  return {
    schema_version: 1,
    ok: violations.length === 0,
    repo_profile: repoProfile,
    files,
    violations,
  };
}

function main() {
  const { values } = parseArgs({
    options: {
      dir: { type: "string", default: ".github/workflows" },
      profile: { type: "string" },
      "central-repo": { type: "boolean", default: false },
      json: { type: "boolean", default: false },
    },
  });

  const targetDir = resolve(values.dir ?? ".github/workflows");
  const report = inspectWorkflowDirectory(targetDir, {
    repoProfile: values.profile,
    isCentralRepo: Boolean(values["central-repo"]),
  });

  if (values.json) {
    process.stdout.write(JSON.stringify(report, null, 2) + "\n");
  } else if (report.ok) {
    process.stdout.write(`workflow-policy-guard: OK (${report.files.join(", ")})\n`);
  } else {
    for (const v of report.violations) {
      process.stderr.write(`workflow-policy-guard: [${v.code}] ${v.file}: ${v.message}\n`);
    }
  }

  if (!report.ok) process.exit(1);
}

const isCli =
  process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
if (isCli) main();
