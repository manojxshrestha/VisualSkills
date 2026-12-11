import test from "node:test";
import assert from "node:assert/strict";
import {
  ERROR_CODES,
  VALID_LOG_LEVELS,
  createError,
  formatError,
  isValidErrorCode,
} from "../../scripts/cli/utils/errors.mjs";

test("ERROR_CODES contains all required codes", () => {
  const requiredCodes = [
    "UNKNOWN_FLAG",
    "MISSING_REQUIRED",
    "INVALID_ARGUMENT",
    "MANIFEST_EXISTS",
    "MANIFEST_OVERRIDE_CONFLICT",
    "MANIFEST_OUTSIDE_PROJECT_ROOT",
    "MANIFEST_PROJECT_ID_MISMATCH",
    "MANIFEST_SELF_REFERENCE",
    "INVALID_JSON",
    "IO_ERROR",
    "CONFIG_NOT_FOUND",
    "INVALID_SUBCOMMAND",
    "ARTIFACT_NOT_FOUND",
    "MANIFEST_INVALID",
    "DRY_RUN_BLOCKED",
    "PATH_TRAVERSAL",
    "INVALID_LOG_LEVEL",
  ];

  for (const code of requiredCodes) {
    assert.ok(ERROR_CODES[code], `Missing error code: ${code}`);
  }

  // Ensure no extra codes
  const actualCodes = Object.values(ERROR_CODES);
  assert.equal(actualCodes.length, requiredCodes.length, "Error codes count mismatch");
});

test("VALID_LOG_LEVELS contains expected levels", () => {
  const expected = ["trace", "verbose", "info", "warn", "error"];
  for (const level of expected) {
    assert.ok(VALID_LOG_LEVELS.has(level), `Missing log level: ${level}`);
  }
  assert.equal(VALID_LOG_LEVELS.size, expected.length);
});

test("createError produces correct structure", () => {
  const error = createError("TEST_CODE", "Test message", { detail: "value" });
  assert.equal(error.code, "TEST_CODE");
  assert.equal(error.message, "Test message");
  assert.deepEqual(error.details, { detail: "value" });
});

test("createError handles missing details", () => {
  const error = createError("TEST_CODE", "Test message");
  assert.equal(error.code, "TEST_CODE");
  assert.equal(error.message, "Test message");
  assert.ok(!error.details);
});

test("formatError produces deterministic JSON", () => {
  const result1 = formatError("TEST_CODE", "Test message", { a: 1, b: 2 });
  const result2 = formatError("TEST_CODE", "Test message", { a: 1, b: 2 });
  assert.equal(result1, result2);
});

test("formatError orders keys deterministically", () => {
  const result = formatError("TEST_CODE", "Test message", { z: 1, a: 2 });
  // Keys should be in order: code, message, details
  assert.ok(result.startsWith('{"code":"TEST_CODE","message":"Test message"'));
  // details should have deterministic key order
  assert.ok(result.includes('"details":{"a":2,"z":1}'));
});

test("formatError omits details when empty", () => {
  const result = formatError("TEST_CODE", "Test message", {});
  assert.ok(!result.includes("details"));
});

test("isValidErrorCode validates known codes", () => {
  assert.ok(isValidErrorCode("UNKNOWN_FLAG"));
  assert.ok(isValidErrorCode("MISSING_REQUIRED"));
  assert.ok(!isValidErrorCode("INVALID_CODE"));
  assert.ok(!isValidErrorCode(""));
});