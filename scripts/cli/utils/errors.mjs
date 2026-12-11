/**
 * VisualSkills CLI — Error codes and structured error handling.
 *
 * Centralized error system with stable machine-readable codes, consistent JSON
 * structure, and deterministic output. All errors are written to stderr as JSON
 * with exit code 1. Success output goes to stdout with exit code 0.
 *
 * Error codes are strings that never change once assigned. New codes are appended
 * only; existing codes are never repurposed or removed.
 *
 * @module scripts/cli/utils/errors
 */

export const ERROR_CODES = {
  /** Unknown or unsupported flag provided to CLI */
  UNKNOWN_FLAG: "UNKNOWN_FLAG",
  /** Required argument or flag is missing */
  MISSING_REQUIRED: "MISSING_REQUIRED",
  /** Invalid argument value (wrong type, format, or out of range) */
  INVALID_ARGUMENT: "INVALID_ARGUMENT",
  /** Manifest file already exists and --force not provided */
  MANIFEST_EXISTS: "MANIFEST_EXISTS",
  /** Attempt to add artifact entry that already exists */
  MANIFEST_OVERRIDE_CONFLICT: "MANIFEST_OVERRIDE_CONFLICT",
  /** Provided path escapes the project root */
  MANIFEST_OUTSIDE_PROJECT_ROOT: "MANIFEST_OUTSIDE_PROJECT_ROOT",
  /** Manifest projectId does not match config projectId */
  MANIFEST_PROJECT_ID_MISMATCH: "MANIFEST_PROJECT_ID_MISMATCH",
  /** Manifest entry would reference itself */
  MANIFEST_SELF_REFERENCE: "MANIFEST_SELF_REFERENCE",
  /** JSON parsing failed */
  INVALID_JSON: "INVALID_JSON",
  /** File system I/O error */
  IO_ERROR: "IO_ERROR",
  /** Configuration file not found or invalid */
  CONFIG_NOT_FOUND: "CONFIG_NOT_FOUND",
  /** Invalid subcommand or subcommand structure */
  INVALID_SUBCOMMAND: "INVALID_SUBCOMMAND",
  /** Artifact entry not found in manifest */
  ARTIFACT_NOT_FOUND: "ARTIFACT_NOT_FOUND",
  /** Manifest validation failed (schema, structure, or invariants) */
  MANIFEST_INVALID: "MANIFEST_INVALID",
  /** Dry-run mode: operation would write but was suppressed */
  DRY_RUN_BLOCKED: "DRY_RUN_BLOCKED",
  /** Path traversal attempt detected */
  PATH_TRAVERSAL: "PATH_TRAVERSAL",
  /** Unsupported log level value */
  INVALID_LOG_LEVEL: "INVALID_LOG_LEVEL",
};

/**
 * Valid log level values.
 * @type {ReadonlySet<string>}
 */
export const VALID_LOG_LEVELS = new Set([
  "trace",
  "verbose",
  "info",
  "warn",
  "error",
]);

/**
 * Creates a structured error object.
 * @param {string} code - Machine-readable error code from ERROR_CODES
 * @param {string} message - Human-readable description
 * @param {object} [details] - Optional additional context (paths, values, etc.)
 * @returns {object} Structured error object
 */
export function createError(code, message, details = {}) {
  return {
    code,
    message,
    details: Object.keys(details).length > 0 ? details : undefined,
  };
}

/**
 * Formats an error as a JSON string for stderr output.
 * @param {string} code - Error code
 * @param {string} message - Human-readable message
 * @param {object} [details] - Optional details
 * @returns {string} JSON string
 */
export function formatError(code, message, details = {}) {
  const error = createError(code, message, details);
  // Deterministic key order: code, message, details
  // Use JSON.stringify for proper escaping
  const parts = [`"code":${JSON.stringify(error.code)}`, `"message":${JSON.stringify(error.message)}`];
  if (error.details) {
    // Sort details keys for deterministic output with explicit comparator
    const sortedDetails = {};
    for (const key of Object.keys(error.details).sort((a, b) => a.localeCompare(b))) {
      sortedDetails[key] = error.details[key];
    }
    parts.push(`"details":${JSON.stringify(sortedDetails)}`);
  }
  return `{${parts.join(",")}}`;
}

/**
 * Writes error to stderr and exits with code 1.
 * @param {string} code - Error code
 * @param {string} message - Human-readable message
 * @param {object} [details] - Optional details
 * @returns {never}
 */
export function exitError(code, message, details = {}) {
  console.error(formatError(code, message, details));
  process.exit(1);
}

/**
 * Writes success result to stdout and exits with code 0.
 * @param {object} result - Result object to serialize
 * @returns {never}
 */
export function exitSuccess(result) {
  console.log(JSON.stringify(result));
  process.exit(0);
}

/**
 * Validates that a code is a known error code.
 * @param {string} code - Code to validate
 * @returns {boolean}
 */
export function isValidErrorCode(code) {
  // Use explicit keys for deterministic iteration
  const codes = Object.keys(ERROR_CODES).map(k => ERROR_CODES[k]).sort((a, b) => a.localeCompare(b));
  return codes.includes(code);
}