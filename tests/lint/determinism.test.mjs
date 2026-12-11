import test from "node:test";
import assert from "node:assert/strict";
import { runDeterminismLint, formatViolations } from "../../scripts/lint/determinism.mjs";

test("determinism lint runs without errors on codebase", async () => {
  const result = await runDeterminismLint();
  // Should have zero errors (warnings allowed for pre-existing patterns)
  assert.equal(result.summary.errors, 0, formatViolations(result));
  assert.ok(result.passed, "Lint should pass with zero errors");
});

test("determinism lint produces stable output for identical runs", async () => {
  const r1 = await runDeterminismLint();
  const r2 = await runDeterminismLint();
  assert.deepEqual(r1.violations, r2.violations, "Violations should be identical across runs");
  assert.equal(r1.summary.total, r2.summary.total, "Summary should be identical across runs");
});

test("determinism lint output format includes required fields", async () => {
  const result = await runDeterminismLint();
  assert.ok(result.schemaVersion);
  assert.ok(result.timestamp);
  assert.ok(typeof result.scannedFiles === "number");
  assert.ok(Array.isArray(result.violations));
  assert.ok(result.summary);
  assert.ok(typeof result.summary.total === "number");
  assert.ok(typeof result.summary.errors === "number");
  assert.ok(typeof result.summary.warnings === "number");
  assert.ok(typeof result.passed === "boolean");
});

test("determinism lint formatViolations produces readable output", async () => {
  const result = await runDeterminismLint();
  const formatted = formatViolations(result);
  assert.ok(typeof formatted === "string");
  assert.ok(formatted.includes("Determinism Lint"));
  assert.ok(formatted.includes(`Scanned ${result.scannedFiles} files`));
});