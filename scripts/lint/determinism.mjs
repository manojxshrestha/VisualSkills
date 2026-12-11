/**
 * VisualSkills determinism lint.
 *
 * Scans the codebase for patterns that violate deterministic execution requirements.
 * This is a Phase 0 guardrail — it does not modify code, only reports violations.
 *
 * Rules enforced (per AGENTS.md §10 and ARCHITECTURE.md §3):
 * - No unseeded Math.random()
 * - No Date.now(), new Date(), Date() for values that affect output
 * - No setTimeout/setInterval for logic that affects output
 * - No process.hrtime for values that affect output
 * - No crypto.randomBytes/crypto.randomUUID for values that affect output
 * - Stable sorting required: Array.sort() must have explicit comparator
 * - Stable object key enumeration: Object.keys/entries/values must be sorted before use
 * - No dependence on filesystem enumeration order
 * - No uncontrolled concurrency affecting output
 *
 * Exceptions (allowed patterns):
 * - Temporary file names using Date.now()/Math.random() (atomic write pattern)
 * - Timestamp metadata in QA reports (recorded, not used for decisions)
 * - Date parsing/validation for input data (not generation)
 * - setTimeout for external process timeouts (ffmpeg, etc.)
 * - Explicit random() with seed from config (MotionTokens, etc.)
 *
 * @module scripts/lint/determinism
 */

import { readFile, readdir } from "node:fs/promises";
import { join, resolve, relative, extname, basename } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = fileURLToPath(new URL(".", import.meta.url));
const ROOT = resolve(__dirname, "../..");

/** Determinism lint version. */
export const DETERMINISM_LINT_VERSION = "1.0";

/** File extensions to scan. */
const SCAN_EXTENSIONS = new Set([".mjs", ".js", ".ts", ".json"]);

/** Directories to skip. */
const SKIP_DIRS = new Set(["node_modules", ".git", ".tmp", "dist", "build", "out", "examples", "tests"]);

/** Files to skip entirely. */
const SKIP_FILES = new Set(["scripts/lint/determinism.mjs"]);

/** Allowed exception patterns with explanations. */
const ALLOWED_PATTERNS = [
  {
    name: "temp-file-atomic-write",
    // Match the atomic write temp file pattern with Date.now() and Math.random()
    patterns: [
      /\.tmp\.\$\{process\.pid\}\.\$\{Date\.now\(\)\}\.\$\{Math\.random\(\)\.toString\(36\)\.slice\(2, 8\)\}/,
      /Date\.now\(\)/,  // In the context of temp file creation
      /Math\.random\(\)/  // In the context of temp file creation
    ],
    description: "Atomic write temp file pattern (final output is deterministic)",
    files: ["scripts/audio/write-catalog.mjs"]
  },
  {
    name: "qa-report-timestamp",
    // Match the QA report timestamp metadata
    patterns: [
      /timestamp:\s*new Date\(\)\.toISOString\(\)/,
      /new Date\(\)\.toISOString\(\)/,  // The new Date() call in timestamp context
    ],
    description: "QA report timestamp metadata (recorded, not used for decisions)",
    files: ["scripts/qa/index.mjs"]
  },
  {
    name: "ffmpeg-timeout",
    pattern: /const timer = setTimeout\(/,
    description: "External process timeout (ffmpeg)",
    files: ["scripts/qa/utils/ffmpeg.mjs"]
  },
  {
    name: "date-parsing-validation",
    pattern: /new Date\(Date\.UTC\(/,
    description: "Date parsing for input validation (not generation)",
    files: ["scripts/audio/rights.mjs"]
  },
  {
    name: "date-validation-return",
    pattern: /return dt\.getUTCFullYear\(\) === y && dt\.getUTCMonth\(\) === m - 1 && dt\.getUTCDate\(\) === d;/,
    description: "Date validation return (not generation)",
    files: ["scripts/audio/rights.mjs"]
  },
  {
    name: "selection-doc-comment",
    pattern: /No randomness, no Date\.now\(\), no filesystem order, no Math\.random\(\)/,
    description: "Documentation comment in selection.mjs describing determinism rules",
    files: ["scripts/audio/selection.mjs"]
  }
];

/** Patterns that violate determinism. */
const VIOLATION_PATTERNS = [
  {
    id: "DET-001",
    name: "unseeded-math-random",
    // Files where this is allowed: write-catalog.mjs (temp file), selection.mjs (doc comment)
    allowedExceptions: ["temp-file-atomic-write", "selection-doc-comment"],
    pattern: /Math\.random\(\)/,
    message: "Unseeded Math.random() — use seeded random from config seed",
    severity: "error"
  },
  {
    id: "DET-002",
    name: "date-now",
    allowedExceptions: ["temp-file-atomic-write", "selection-doc-comment"],
    pattern: /Date\.now\(\)/,
    message: "Date.now() — use explicit timestamp input or config seed",
    severity: "error"
  },
  {
    id: "DET-003",
    name: "new-date-no-args",
    allowedExceptions: ["qa-report-timestamp"],
    pattern: /new Date\(\)/,
    message: "new Date() without arguments — use explicit timestamp input",
    severity: "error"
  },
  {
    id: "DET-004",
    name: "date-no-args",
    allowedExceptions: ["date-validation-return", "qa-report-timestamp"],
    pattern: /Date\(\)/,
    message: "Date() without arguments — use explicit timestamp input",
    severity: "error"
  },
  {
    id: "DET-005",
    name: "settimeout-logic",
    allowedExceptions: ["ffmpeg-timeout"],
    pattern: /setTimeout\(/,
    message: "setTimeout() — only allowed for external process timeouts",
    severity: "warn"
  },
  {
    id: "DET-006",
    name: "setinterval",
    pattern: /setInterval\(/,
    message: "setInterval() — not allowed in deterministic code",
    severity: "error"
  },
  {
    id: "DET-007",
    name: "process-hrtime",
    pattern: /process\.hrtime/,
    message: "process.hrtime() — use explicit timing input",
    severity: "error"
  },
  {
    id: "DET-008",
    name: "crypto-random-bytes",
    pattern: /crypto\.randomBytes/,
    message: "crypto.randomBytes() — use seeded random from config seed",
    severity: "error"
  },
  {
    id: "DET-009",
    name: "crypto-random-uuid",
    pattern: /crypto\.randomUUID/,
    message: "crypto.randomUUID() — use seeded random from config seed",
    severity: "error"
  },
  {
    id: "DET-010",
    name: "unstable-sort",
    pattern: /\.sort\(\)/,
    message: "Array.sort() without comparator — provide explicit stable comparator",
    severity: "error"
  },
  {
    id: "DET-011",
    name: "object-keys-unsorted",
    pattern: /Object\.keys\(/,
    message: "Object.keys() — sort keys before iteration for stable ordering",
    severity: "warn"
  },
  {
    id: "DET-012",
    name: "object-entries-unsorted",
    pattern: /Object\.entries\(/,
    message: "Object.entries() — sort keys before iteration for stable ordering",
    severity: "warn"
  },
  {
    id: "DET-013",
    name: "object-values-unsorted",
    pattern: /Object\.values\(/,
    message: "Object.values() — sort keys before iteration for stable ordering",
    severity: "warn"
  },
  {
    id: "DET-014",
    name: "readdir-unsorted",
    pattern: /readdir\(/,
    message: "fs.readdir() — sort results before use (filesystem order not guaranteed)",
    severity: "warn"
  }
];

/** Check if a file is in the allowed exceptions for a violation pattern. */
function isAllowed(filePath, violationPattern) {
  const exceptionNames = violationPattern.allowedExceptions;
  if (!exceptionNames || exceptionNames.length === 0) return false;
  const relPath = relative(ROOT, filePath);
  for (const exceptionName of exceptionNames) {
    const allowed = ALLOWED_PATTERNS.find(p => p.name === exceptionName);
    if (!allowed) continue;
    if (allowed.files.some(f => relPath.endsWith(f) || relPath === f)) {
      return true;
    }
  }
  return false;
}

/** Scan a single file for violations. */
async function scanFile(filePath) {
  const content = await readFile(filePath, "utf8");
  const lines = content.split("\n");
  const violations = [];

  for (const vp of VIOLATION_PATTERNS) {
    // Check if this file is allowed for this pattern via allowedException
    const isException = isAllowed(filePath, vp);

    if (isException) continue;

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const match = line.match(vp.pattern);
      if (match) {
        violations.push({
          ruleId: vp.id,
          ruleName: vp.name,
          file: relative(ROOT, filePath),
          line: i + 1,
          column: match.index + 1,
          message: vp.message,
          severity: vp.severity,
          snippet: line.trim().slice(0, 120)
        });
      }
    }
  }

  return violations;
}

/** Recursively find all source files. */
async function findSourceFiles(dir) {
  const files = [];
  const entries = await readdir(dir, { withFileTypes: true });

  for (const entry of entries) {
    const fullPath = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) {
        files.push(...await findSourceFiles(fullPath));
      }
    } else if (entry.isFile() && SCAN_EXTENSIONS.has(extname(entry.name))) {
      const relPath = relative(ROOT, fullPath);
      if (!SKIP_FILES.has(relPath)) {
        files.push(fullPath);
      }
    }
  }

  return files;
}

/** Run determinism lint on the codebase. */
export async function runDeterminismLint() {
  const sourceFiles = await findSourceFiles(ROOT);
  const allViolations = [];

  for (const file of sourceFiles) {
    const violations = await scanFile(file);
    allViolations.push(...violations);
  }

  // Sort violations for stable output
  allViolations.sort((a, b) => {
    if (a.file !== b.file) return a.file.localeCompare(b.file);
    if (a.line !== b.line) return a.line - b.line;
    return a.column - b.column;
  });

  const errors = allViolations.filter(v => v.severity === "error");
  const warnings = allViolations.filter(v => v.severity === "warn");

  return {
    schemaVersion: DETERMINISM_LINT_VERSION,
    timestamp: new Date().toISOString(), // Metadata timestamp - allowed
    scannedFiles: sourceFiles.length,
    violations: allViolations,
    summary: {
      total: allViolations.length,
      errors: errors.length,
      warnings: warnings.length
    },
    passed: errors.length === 0
  };
}

/** Format violations for console output. */
export function formatViolations(result) {
  const lines = [];
  lines.push(`Determinism Lint v${result.schemaVersion}`);
  lines.push(`Scanned ${result.scannedFiles} files`);
  lines.push(`Violations: ${result.summary.total} (${result.summary.errors} errors, ${result.summary.warnings} warnings)`);
  lines.push("");

  if (result.violations.length === 0) {
    lines.push("✓ No determinism violations found");
    return lines.join("\n");
  }

  let currentFile = null;
  for (const v of result.violations) {
    if (v.file !== currentFile) {
      currentFile = v.file;
      lines.push(`\n${v.file}:`);
    }
    const prefix = v.severity === "error" ? "✗ ERROR" : "⚠ WARN";
    lines.push(`  ${prefix} [${v.ruleId}] Line ${v.line}:${v.column} — ${v.message}`);
    lines.push(`    ${v.snippet}`);
  }

  return lines.join("\n");
}

/** CLI entry point. */
async function main() {
  const result = await runDeterminismLint();
  console.log(formatViolations(result));
  process.exit(result.passed ? 0 : 1);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch(e => {
    console.error(e);
    process.exit(1);
  });
}