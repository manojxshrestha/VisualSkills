/**
 * VisualSkills CLI — Manifest lifecycle operations.
 *
 * Implements production-manifest.json 1.0 schema:
 * - bootstrapManifest: creates new manifest with schemaVersion, projectId, empty entries
 * - loadManifest: reads and validates existing manifest
 * - saveManifest: atomic write with validation
 * - addEntry: adds artifact entry with SHA-256, validates invariants
 * - resolveEntry: resolves artifact path from manifest
 *
 * Invariants enforced:
 * - No self-references (MANIFEST_SELF_REFERENCE)
 * - projectId matches config (MANIFEST_PROJECT_ID_MISMATCH)
 * - path contained in project-root (MANIFEST_OUTSIDE_PROJECT_ROOT)
 * - --artifact only for missing entries (MANIFEST_OVERRIDE_CONFLICT)
 * - Entries immutable once written
 * - Deterministic serialization (sorted keys, stable ordering)
 *
 * @module scripts/cli/manifest
 */

import { readJSON, writeJSON, fileExists, computeSHA256, validateContainment, validateNotSelfReference, getRelativePath } from "./utils/paths.mjs";
import { resolve } from "node:path";
import { exitError, ERROR_CODES } from "./utils/errors.mjs";

export const MANIFEST_SCHEMA_VERSION = "1.0";

/**
 * Validates manifest structure and invariants.
 * @param {object} manifest - Parsed manifest object
 * @param {string} manifestPath - Absolute manifest path (for error context)
 * @param {string} projectRoot - Absolute project root
 * @param {string} expectedProjectId - Expected projectId from config
 * @returns {object} Validated manifest (may be normalized)
 * @throws {Error} With appropriate error code
 */
function validateManifest(manifest, manifestPath, projectRoot, expectedProjectId) {
  if (!manifest || typeof manifest !== "object") {
    const err = new Error("Manifest must be an object");
    err.code = ERROR_CODES.MANIFEST_INVALID;
    err.details = { manifestPath, reason: "not-an-object" };
    throw err;
  }

  if (manifest.schemaVersion !== MANIFEST_SCHEMA_VERSION) {
    const err = new Error(`Unsupported manifest schemaVersion: ${manifest.schemaVersion}. Expected ${MANIFEST_SCHEMA_VERSION}`);
    err.code = ERROR_CODES.MANIFEST_INVALID;
    err.details = { manifestPath, found: manifest.schemaVersion, expected: MANIFEST_SCHEMA_VERSION };
    throw err;
  }

  if (!manifest.projectId || typeof manifest.projectId !== "string") {
    const err = new Error("Manifest missing or invalid projectId");
    err.code = ERROR_CODES.MANIFEST_INVALID;
    err.details = { manifestPath, reason: "missing-projectId" };
    throw err;
  }

  if (manifest.projectId !== expectedProjectId) {
    const err = new Error(`Manifest projectId "${manifest.projectId}" does not match config projectId "${expectedProjectId}"`);
    err.code = ERROR_CODES.MANIFEST_PROJECT_ID_MISMATCH;
    err.details = { manifestPath, manifestProjectId: manifest.projectId, configProjectId: expectedProjectId };
    throw err;
  }

  if (!Array.isArray(manifest.entries)) {
    const err = new Error("Manifest entries must be an array");
    err.code = ERROR_CODES.MANIFEST_INVALID;
    err.details = { manifestPath, reason: "entries-not-array" };
    throw err;
  }

  // Validate each entry
  const seenKeys = new Set();
  for (let i = 0; i < manifest.entries.length; i++) {
    const entry = manifest.entries[i];
    if (!entry || typeof entry !== "object") {
      const err = new Error(`Entry ${i} must be an object`);
      err.code = ERROR_CODES.MANIFEST_INVALID;
      err.details = { manifestPath, index: i, reason: "not-an-object" };
      throw err;
    }

    // Required fields
    for (const field of ["artifactId", "scopeId", "path", "sha256", "addedAt"]) {
      if (!entry[field] || typeof entry[field] !== "string") {
        const err = new Error(`Entry ${i} missing or invalid required field: ${field}`);
        err.code = ERROR_CODES.MANIFEST_INVALID;
        err.details = { manifestPath, index: i, field };
        throw err;
      }
    }

    // Check for duplicate (artifactId, scopeId) pairs
    const key = `${entry.artifactId}:${entry.scopeId}`;
    if (seenKeys.has(key)) {
      const err = new Error(`Duplicate entry for artifactId:scopeId = ${key}`);
      err.code = ERROR_CODES.MANIFEST_INVALID;
      err.details = { manifestPath, index: i, key };
      throw err;
    }
    seenKeys.add(key);

    // Validate path containment
    const absEntryPath = resolve(projectRoot, entry.path);
    try {
      validateContainment(projectRoot, absEntryPath);
    } catch (e) {
      if (e.code === "MANIFEST_OUTSIDE_PROJECT_ROOT") {
        const err = new Error(`Entry ${i} path escapes project root: ${entry.path}`);
        err.code = ERROR_CODES.MANIFEST_OUTSIDE_PROJECT_ROOT;
        err.details = { manifestPath, index: i, path: entry.path };
        throw err;
      }
      throw e;
    }

    // Validate not self-reference
    try {
      validateNotSelfReference(manifestPath, absEntryPath);
    } catch (e) {
      if (e.code === "MANIFEST_SELF_REFERENCE") {
        const err = new Error(`Entry ${i} references manifest itself`);
        err.code = ERROR_CODES.MANIFEST_SELF_REFERENCE;
        err.details = { manifestPath, index: i, path: entry.path };
        throw err;
      }
      throw e;
    }

    // Validate SHA-256 format (64 hex chars)
    if (!/^[a-f0-9]{64}$/.test(entry.sha256)) {
      const err = new Error(`Entry ${i} has invalid sha256 format`);
      err.code = ERROR_CODES.MANIFEST_INVALID;
      err.details = { manifestPath, index: i, sha256: entry.sha256 };
      throw err;
    }

    // Validate ISO 8601 date format for addedAt
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{3})?Z$/.test(entry.addedAt)) {
      const err = new Error(`Entry ${i} has invalid addedAt format (expected ISO 8601 UTC)`);
      err.code = ERROR_CODES.MANIFEST_INVALID;
      err.details = { manifestPath, index: i, addedAt: entry.addedAt };
      throw err;
    }
  }

  return manifest;
}

/**
 * Creates a new manifest with default structure.
 * @param {string} projectRoot - Absolute project root
 * @param {string} manifestPath - Absolute manifest path
 * @param {object} config - Loaded visualskills.config.json
 * @param {boolean} force - Whether to overwrite existing manifest
 * @param {boolean} dryRun - If true, skip actual write
 * @param {string} [timestamp] - Optional ISO timestamp for deterministic output
 * @returns {Promise<object>} Created manifest object
 * @throws {Error} With MANIFEST_EXISTS if exists and not force
 */
export async function bootstrapManifest(projectRoot, manifestPath, config, force = false, dryRun = false, timestamp) {
  // Check if manifest already exists
  if (await fileExists(manifestPath) && !force) {
    const err = new Error(`Manifest already exists at ${manifestPath}. Use --force to overwrite.`);
    err.code = ERROR_CODES.MANIFEST_EXISTS;
    err.details = { manifestPath };
    throw err;
  }

  const projectId = config?.projectId || "default-project";
  const now = timestamp;

  const manifest = {
    schemaVersion: MANIFEST_SCHEMA_VERSION,
    projectId,
    createdAt: now,
    entries: [],
  };

  // Validate before writing
  validateManifest(manifest, manifestPath, projectRoot, projectId);

  await writeJSON(manifestPath, manifest, { dryRun });

  return manifest;
}

/**
 * Loads and validates an existing manifest.
 * @param {string} manifestPath - Absolute manifest path
 * @param {string} projectRoot - Absolute project root
 * @param {string} expectedProjectId - Expected projectId from config
 * @returns {Promise<object>} Validated manifest object
 * @throws {Error} With appropriate error code
 */
export async function loadManifest(manifestPath, projectRoot, expectedProjectId) {
  const manifest = await readJSON(manifestPath);
  return validateManifest(manifest, manifestPath, projectRoot, expectedProjectId);
}

/**
 * Saves a manifest atomically after validation.
 * @param {string} manifestPath - Absolute manifest path
 * @param {object} manifest - Manifest object to save
 * @param {string} projectRoot - Absolute project root
 * @param {string} expectedProjectId - Expected projectId from config
 * @param {boolean} dryRun - If true, skip actual write
 * @returns {Promise<void>}
 * @throws {Error} With appropriate error code
 */
export async function saveManifest(manifestPath, manifest, projectRoot, expectedProjectId, dryRun = false) {
  const validated = validateManifest(manifest, manifestPath, projectRoot, expectedProjectId);
  await writeJSON(manifestPath, validated, { dryRun });
}

/**
 * Adds an artifact entry to the manifest.
 * @param {string} manifestPath - Absolute manifest path
 * @param {string} artifactId - Artifact identifier (e.g., "editorial-plan")
 * @param {string} scopeId - Scope identifier (e.g., "main")
 * @param {string} filePath - Absolute path to the artifact file
 * @param {string} projectRoot - Absolute project root
 * @param {object} config - Loaded visualskills.config.json
 * @param {boolean} dryRun - If true, skip actual write
 * @param {string} [timestamp] - Optional ISO timestamp for deterministic output
 * @returns {Promise<object>} The added entry
 * @throws {Error} With MANIFEST_OVERRIDE_CONFLICT if entry exists, or other validation errors
 */
export async function addEntry(manifestPath, artifactId, scopeId, filePath, projectRoot, config, dryRun = false, timestamp) {
  // Load or create manifest
  let manifest;
  if (await fileExists(manifestPath)) {
    manifest = await loadManifest(manifestPath, projectRoot, config?.projectId || "default-project");
  } else {
    // Auto-bootstrap if manifest doesn't exist
    manifest = await bootstrapManifest(projectRoot, manifestPath, config, true, dryRun, timestamp);
  }

  const key = `${artifactId}:${scopeId}`;

  // Check for existing entry
  const existingIndex = manifest.entries.findIndex(e => e.artifactId === artifactId && e.scopeId === scopeId);
  if (existingIndex >= 0) {
    const err = new Error(`Artifact entry already exists: ${key}. Use --allow-manifest-override to replace (not implemented in Phase 1a).`);
    err.code = ERROR_CODES.MANIFEST_OVERRIDE_CONFLICT;
    err.details = { manifestPath, artifactId, scopeId, existingPath: manifest.entries[existingIndex].path };
    throw err;
  }

  // Validate file exists and is readable
  if (!await fileExists(filePath)) {
    const err = new Error(`Artifact file not found: ${filePath}`);
    err.code = ERROR_CODES.IO_ERROR;
    err.details = { filePath };
    throw err;
  }

  // Validate containment
  validateContainment(projectRoot, filePath);
  validateNotSelfReference(manifestPath, filePath);

  // Compute SHA-256
  const sha256 = await computeSHA256(filePath);

  // Get relative path from project root
  const relativePath = getRelativePath(projectRoot, filePath);

  // Create entry with deterministic timestamp (use fixed format)
  const addedAt = timestamp;

  const entry = {
    artifactId,
    scopeId,
    path: relativePath,
    sha256,
    addedAt,
  };

  // Add entry (maintain sorted order by artifactId:scopeId for determinism)
  manifest.entries.push(entry);
  manifest.entries.sort((a, b) => {
    const keyA = `${a.artifactId}:${a.scopeId}`;
    const keyB = `${b.artifactId}:${b.scopeId}`;
    return keyA.localeCompare(keyB);
  });

  await saveManifest(manifestPath, manifest, projectRoot, config?.projectId || "default-project", dryRun);

  return entry;
}

/**
 * Resolves an artifact entry from the manifest.
 * @param {string} manifestPath - Absolute manifest path
 * @param {string} artifactId - Artifact identifier
 * @param {string} scopeId - Scope identifier
 * @param {string} projectRoot - Absolute project root
 * @param {string} expectedProjectId - Expected projectId from config
 * @returns {Promise<{absolutePath: string, entry: object}>} Resolved absolute path and entry
 * @throws {Error} With ARTIFACT_NOT_FOUND if entry doesn't exist
 */
export async function resolveEntry(manifestPath, artifactId, scopeId, projectRoot, expectedProjectId) {
  const manifest = await loadManifest(manifestPath, projectRoot, expectedProjectId);

  const entry = manifest.entries.find(e => e.artifactId === artifactId && e.scopeId === scopeId);
  if (!entry) {
    const err = new Error(`Artifact not found in manifest: ${artifactId}:${scopeId}`);
    err.code = ERROR_CODES.ARTIFACT_NOT_FOUND;
    err.details = { manifestPath, artifactId, scopeId, availableEntries: manifest.entries.map(e => `${e.artifactId}:${e.scopeId}`) };
    throw err;
  }

  const absolutePath = resolve(projectRoot, entry.path);

  // Verify file still exists
  if (!await fileExists(absolutePath)) {
    const err = new Error(`Artifact file no longer exists: ${absolutePath}`);
    err.code = ERROR_CODES.IO_ERROR;
    err.details = { manifestPath, artifactId, scopeId, path: entry.path, absolutePath };
    throw err;
  }

  return { absolutePath, entry };
}