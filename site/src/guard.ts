// The guard itself: scripts/workflow-policy-guard.mjs from ferro-workflows 1.5.1, with types added.

export interface PolicyViolation { readonly code: string; readonly file: string; readonly message: string }

const CENTRAL_USES_RE =
  /^Helms-AI\/ferro-workflows\/\.github\/workflows\/ferro-[a-z0-9-]+\.yml@(v[0-9]+(\.[0-9]+(\.[0-9]+)?)?|main|[0-9a-f]{40})$/;

/**
 * Strip YAML comments outside quoted strings for simple line-based inspection.
 */
function stripComment(line: string): string {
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
 */
function unquote(value: string): string {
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
 */
export function validateThinCallerYaml(file: string, content: string): readonly PolicyViolation[] {
  const violations: PolicyViolation[] = [];
  const rawLines = content.split(/\r?\n/);

  let inJobs = false;
  let jobsIndent = -1;
  let jobIndent = -1;
  let propIndent = -1;
  let currentJob = "";
  let currentJobUses = "";
  let sawAnyJob = false;

  const flushJob = (): void => {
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
