/**
 * VisualSkills CLI — Path resolution, containment validation, hashing, and atomic writes.
 *
 * All path operations are deterministic and use only Node.js standard library.
 * No wall-clock timestamps, no randomness, no filesystem enumeration order dependence.
 *
 * @module scripts/cli/utils/paths
 */

import { resolve, relative, join, dirname, basename, isAbsolute, sep } from "node:path";
import { readFile, writeFile, rename, mkdir, stat, access, constants } from "node:fs/promises";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";

// Deterministic temp file counter (module-level, not random)
let tempFileCounter = 0;

/**
 * Generates a deterministic temporary file path.
 * @param {string} filePath - Target file path
 * @returns {string} Deterministic temp file path
 */
function generateTempPath(filePath) {
  tempFileCounter++;
  const hash = createHash("sha256").update(filePath).digest("hex").slice(0, 8);
  return `${filePath}.tmp.${process.pid}.${hash}.${tempFileCounter.toString(36).padStart(4, "0")}`;
}

/**
 * Resolves the project root from CLI flag, config, or default.
 * @param {string|undefined} flagValue - Value from --project-root flag
 * @param {object} config - Loaded visualskills.config.json
 * @returns {string} Absolute project root path
 */
export function resolveProjectRoot(flagValue, config) {
  if (flagValue !== undefined) {
    return resolve(flagValue);
  }
  if (config?.visualskillsDir) {
    // visualskillsDir is relative to project root, so we need to go up
    // But config doesn't have project root directly; default to cwd
    return process.cwd();
  }
  return process.cwd();
}

/**
 * Resolves the manifest path from CLI flag or default.
 * @param {string|undefined} flagValue - Value from --manifest flag
 * @param {string} projectRoot - Absolute project root
 * @returns {string} Absolute manifest path
 */
export function resolveManifestPath(flagValue, projectRoot) {
  if (flagValue !== undefined) {
    const resolved = resolve(flagValue);
    // Validate containment
    validateContainment(projectRoot, resolved);
    return resolved;
  }
  return join(projectRoot, "production-manifest.json");
}

/**
 * Resolves the config path from CLI flag or default.
 * @param {string|undefined} flagValue - Value from --config flag
 * @param {string} projectRoot - Absolute project root
 * @returns {string} Absolute config path
 */
export function resolveConfigPath(flagValue, projectRoot) {
  if (flagValue !== undefined) {
    const resolved = resolve(flagValue);
    validateContainment(projectRoot, resolved);
    return resolved;
  }
  return join(projectRoot, "visualskills.config.json");
}

/**
 * Validates that targetPath is contained within projectRoot.
 * Throws with PATH_TRAVERSAL or MANIFEST_OUTSIDE_PROJECT_ROOT if not.
 * @param {string} projectRoot - Absolute project root
 * @param {string} targetPath - Absolute path to validate
 * @param {string} [errorCode="MANIFEST_OUTSIDE_PROJECT_ROOT"] - Error code to use
 * @throws {Error} With code property set
 */
export function validateContainment(projectRoot, targetPath, errorCode = "MANIFEST_OUTSIDE_PROJECT_ROOT") {
  const absProjectRoot = resolve(projectRoot);
  const absTargetPath = resolve(targetPath);

  // Check if targetPath starts with projectRoot + separator or equals projectRoot
  const rel = relative(absProjectRoot, absTargetPath);
  if (rel.startsWith("..") || isAbsolute(rel)) {
    const err = new Error(`Path ${absTargetPath} is outside project root ${absProjectRoot}`);
    err.code = errorCode;
    err.details = { projectRoot: absProjectRoot, targetPath: absTargetPath };
    throw err;
  }
}

/**
 * Computes SHA-256 hash of a file.
 * @param {string} filePath - Absolute path to file
 * @returns {Promise<string>} Lowercase hex string (64 chars)
 */
export async function computeSHA256(filePath) {
  const buffer = await readFile(filePath);
  return createHash("sha256").update(buffer).digest("hex");
}

/**
 * Reads and parses a JSON file.
 * @param {string} filePath - Absolute path to JSON file
 * @returns {Promise<object>} Parsed JSON object
 * @throws {Error} With code INVALID_JSON or IO_ERROR
 */
export async function readJSON(filePath) {
  try {
    const content = await readFile(filePath, "utf8");
    return JSON.parse(content);
  } catch (e) {
    if (e instanceof SyntaxError) {
      const err = new Error(`Invalid JSON in ${filePath}: ${e.message}`);
      err.code = "INVALID_JSON";
      err.details = { filePath, parseError: e.message };
      throw err;
    }
    const err = new Error(`Failed to read ${filePath}: ${e.message}`);
    err.code = "IO_ERROR";
    err.details = { filePath, originalError: e.message };
    throw err;
  }
}

/**
 * Writes a JSON file atomically (temp file + rename).
 * @param {string} filePath - Absolute path to write
 * @param {object} data - Data to serialize
 * @param {object} [options] - Write options
 * @param {boolean} [options.dryRun=false] - If true, skip actual write
 * @returns {Promise<void>}
 */
export async function writeJSON(filePath, data, { dryRun = false } = {}) {
  if (dryRun) {
    return; // No-op in dry-run mode
  }

  const dir = dirname(filePath);
  await mkdir(dir, { recursive: true });

  const tempPath = generateTempPath(filePath);
  const json = JSON.stringify(data, null, 2);

  try {
    await writeFile(tempPath, json, "utf8");
    await rename(tempPath, filePath);
  } catch (e) {
    // Attempt cleanup on failure
    try {
      await access(tempPath, constants.F_OK);
      await rename(tempPath, `${tempPath}.failed`);
    } catch {
      // Ignore cleanup errors
    }
    const err = new Error(`Failed to write ${filePath}: ${e.message}`);
    err.code = "IO_ERROR";
    err.details = { filePath, originalError: e.message };
    throw err;
  }
}

/**
 * Checks if a file exists.
 * @param {string} filePath - Absolute path
 * @returns {Promise<boolean>}
 */
export async function fileExists(filePath) {
  try {
    await access(filePath, constants.F_OK);
    return true;
  } catch {
    return false;
  }
}

/**
 * Gets file stats.
 * @param {string} filePath - Absolute path
 * @returns {Promise<import("fs").Stats>}
 */
export async function getFileStats(filePath) {
  return stat(filePath);
}

/**
 * Normalizes a path to use POSIX separators for consistent cross-platform output.
 * @param {string} path - Path to normalize
 * @returns {string} Normalized path
 */
export function normalizePath(path) {
  return path.replace(/\\/g, "/");
}

/**
 * Gets the relative path from project root, normalized to POSIX.
 * @param {string} projectRoot - Absolute project root
 * @param {string} targetPath - Absolute target path
 * @returns {string} Relative path with POSIX separators
 */
export function getRelativePath(projectRoot, targetPath) {
  const rel = relative(resolve(projectRoot), resolve(targetPath));
  return normalizePath(rel);
}

/**
 * Validates that a path is not a self-reference to the manifest.
 * @param {string} manifestPath - Absolute manifest path
 * @param {string} targetPath - Absolute target path to check
 * @throws {Error} With code MANIFEST_SELF_REFERENCE
 */
export function validateNotSelfReference(manifestPath, targetPath) {
  if (resolve(manifestPath) === resolve(targetPath)) {
    const err = new Error("Manifest entry cannot reference the manifest itself");
    err.code = "MANIFEST_SELF_REFERENCE";
    err.details = { manifestPath, targetPath };
    throw err;
  }
}