/**
 * VisualSkills configuration loader.
 *
 * Loads and validates `visualskills.config.json` from a consumer project root,
 * resolves its configured paths in a cross-platform way, and reports any audio
 * sources that cannot be used because their environment variable is unset.
 *
 * Scope boundaries (enforced by omission):
 *   - Reads the config file only. Never scans, writes, moves, renames or deletes
 *     any audio source. All audio sources are treated as read-only.
 *   - Never infers licensing or grants permissions from a path. Rights are the
 *     sole responsibility of config/audio-policy.json and the catalogue tooling.
 *   - Never selects a default delivery profile. `deliveryProfile: null` is valid.
 *   - Never fabricates a fallback configuration. A missing or invalid config is
 *     a reported error, not a silently patched default.
 *
 * Path resolution:
 *   - Relative `visualskillsDir`, `catalogDir`, `publicAssetsDir`, source `path`
 *     and `pathEnv` values resolve against the consumer project root, never
 *     against this script's directory or any other location.
 *   - Absolute values remain absolute (normalised only).
 *   - A `pathEnv` value is the complete audio-source root. Nothing is appended.
 *
 * Native Node.js only. No third-party dependencies.
 *
 * @module scripts/audio/config
 */

import { readFileSync } from "node:fs";
import path from "node:path";

/**
 * A resolved, available audio source.
 * @typedef {Object} ResolvedAudioSource
 * @property {string} id              Stable source identifier from the config.
 * @property {string} resolvedPath    Absolute path to the source root.
 * @property {"path"|"pathEnv"} origin How the path was supplied in the config.
 * @property {string} [pathEnv]       The environment variable name, when origin is "pathEnv".
 */

/**
 * An audio source that was declared but cannot be used right now.
 * @typedef {Object} UnavailableAudioSource
 * @property {string} id       Stable source identifier from the config.
 * @property {string} reason   Human-readable explanation.
 * @property {string} [pathEnv] The environment variable that was missing or empty.
 */

/**
 * The fully resolved VisualSkills configuration.
 * @typedef {Object} ResolvedVisualSkillsConfig
 * @property {string} projectRoot                      Absolute consumer project root.
 * @property {string} configPath                       Absolute path to the loaded config file.
 * @property {string} schemaVersion                    schemaVersion from the config.
 * @property {string|null} projectId                   projectId, or null when the property is absent.
 * @property {string|null} seed                        seed, or null when the property is absent.
 * @property {string} visualskillsDir                  Absolute resolved path.
 * @property {string} catalogDir                       Absolute resolved path.
 * @property {string} publicAssetsDir                  Absolute resolved path.
 * @property {string|null} deliveryProfile             Named profile id, or null.
 * @property {ResolvedAudioSource[]} audioSources      Sources that are available.
 * @property {UnavailableAudioSource[]} unavailableAudioSources Sources skipped this run.
 * @property {Object} raw                              The unmodified parsed config object.
 */

/** Config filename expected at the consumer project root. */
const CONFIG_FILENAME = "visualskills.config.json";

/** Supported schemaVersion for visualskills.config.json (per AGENTS.md §14: new contracts default to 1.0). */
export const CONFIG_SCHEMA_VERSION = "1.0";

/** The only properties an audioSources entry may contain. */
const ALLOWED_SOURCE_PROPERTIES = new Set(["id", "path", "pathEnv"]);

/**
 * Error thrown for any configuration problem. The message is actionable and the
 * `code` lets callers branch without string matching.
 */
export class VisualSkillsConfigError extends Error {
  /**
   * @param {string} code    Short machine-readable code, e.g. "CONFIG_NOT_FOUND".
   * @param {string} message Actionable description.
   */
  constructor(code, message) {
    super(message);
    this.name = "VisualSkillsConfigError";
    this.code = code;
  }
}

/**
 * True when a value is a plain object (not null, not an array).
 * @param {unknown} value
 * @returns {boolean}
 */
function isPlainObject(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * True when a value is a non-empty, non-whitespace string.
 * @param {unknown} value
 * @returns {boolean}
 */
function isNonEmptyString(value) {
  return typeof value === "string" && value.trim().length > 0;
}

/**
 * True when an object has its own property with the given name.
 * @param {Object} obj
 * @param {string} key
 * @returns {boolean}
 */
function hasOwn(obj, key) {
  return Object.prototype.hasOwnProperty.call(obj, key);
}

/**
 * Read and parse the config file, converting low-level errors into actionable ones.
 * @param {string} configPath Absolute path to the config file.
 * @returns {unknown} Parsed JSON value.
 */
function readConfigFile(configPath) {
  let text;
  try {
    text = readFileSync(configPath, "utf8");
  } catch (err) {
    if (err && err.code === "ENOENT") {
      throw new VisualSkillsConfigError(
        "CONFIG_NOT_FOUND",
        `No ${CONFIG_FILENAME} found at ${configPath}. Copy visualskills.config.example.json to ${CONFIG_FILENAME} in your project root, or pass the correct projectRoot.`
      );
    }
    if (err && err.code === "EISDIR") {
      throw new VisualSkillsConfigError(
        "CONFIG_NOT_A_FILE",
        `Expected a file at ${configPath}, but found a directory.`
      );
    }
    throw new VisualSkillsConfigError(
      "CONFIG_READ_FAILED",
      `Could not read ${configPath}: ${err && err.message ? err.message : String(err)}`
    );
  }

  try {
    return JSON.parse(text);
  } catch (err) {
    throw new VisualSkillsConfigError(
      "CONFIG_INVALID_JSON",
      `${configPath} is not valid JSON: ${err && err.message ? err.message : String(err)}`
    );
  }
}

/**
 * Validate and resolve one of the required directory fields.
 * @param {Object} config      Parsed config.
 * @param {string} field       Field name.
 * @param {string} projectRoot Absolute consumer project root.
 * @returns {string} Absolute, normalised path.
 */
function resolveRequiredDir(config, field, projectRoot) {
  const value = config[field];
  if (!isNonEmptyString(value)) {
    throw new VisualSkillsConfigError(
      "CONFIG_FIELD_INVALID",
      `"${field}" must be a non-empty string in ${CONFIG_FILENAME}.`
    );
  }
  // path.resolve leaves absolute inputs unchanged (apart from normalisation)
  // and joins relative inputs to the project root.
  return path.resolve(projectRoot, value);
}

/**
 * Validate an optional string field. Absent means null; present means it must
 * be a non-empty string. Invalid values are never silently converted to null.
 * @param {Object} config Parsed config.
 * @param {string} field  Field name.
 * @returns {string|null}
 */
function resolveOptionalString(config, field) {
  if (!hasOwn(config, field)) {
    return null;
  }
  const value = config[field];
  if (!isNonEmptyString(value)) {
    throw new VisualSkillsConfigError(
      "CONFIG_FIELD_INVALID",
      `"${field}" must be a non-empty string when present in ${CONFIG_FILENAME}. Remove the property or give it a value.`
    );
  }
  return value;
}

/**
 * Validate and resolve the required audioSources array.
 * @param {Object} config       Parsed config.
 * @param {string} projectRoot  Absolute consumer project root.
 * @returns {{available: ResolvedAudioSource[], unavailable: UnavailableAudioSource[]}}
 */
function resolveAudioSources(config, projectRoot) {
  if (!hasOwn(config, "audioSources")) {
    throw new VisualSkillsConfigError(
      "CONFIG_FIELD_MISSING",
      `"audioSources" is required in ${CONFIG_FILENAME}. Use an empty array [] if the project has no configured audio sources.`
    );
  }
  const rawSources = config.audioSources;
  if (!Array.isArray(rawSources)) {
    throw new VisualSkillsConfigError(
      "CONFIG_FIELD_INVALID",
      `"audioSources" must be an array in ${CONFIG_FILENAME}. Use an empty array [] if the project has no configured audio sources.`
    );
  }

  const available = [];
  const unavailable = [];
  const seenIds = new Set();

  rawSources.forEach((source, index) => {
    const where = `audioSources[${index}]`;

    if (!isPlainObject(source)) {
      throw new VisualSkillsConfigError(
        "CONFIG_SOURCE_INVALID",
        `${where} must be an object.`
      );
    }

    for (const key of Object.keys(source)) {
      if (!ALLOWED_SOURCE_PROPERTIES.has(key)) {
        throw new VisualSkillsConfigError(
          "CONFIG_SOURCE_UNKNOWN_PROPERTY",
          `${where} has unsupported property "${key}". Audio sources may contain only "id", "path" and "pathEnv". Remove "${key}"; source properties never grant or describe licensing.`
        );
      }
    }

    if (!isNonEmptyString(source.id)) {
      throw new VisualSkillsConfigError(
        "CONFIG_SOURCE_INVALID",
        `${where}.id must be a non-empty string.`
      );
    }
    const id = source.id;
    if (seenIds.has(id)) {
      throw new VisualSkillsConfigError(
        "CONFIG_DUPLICATE_SOURCE_ID",
        `Duplicate audio source id "${id}" at ${where}. Each audioSources entry needs a unique id.`
      );
    }
    seenIds.add(id);

    const hasPath = hasOwn(source, "path");
    const hasPathEnv = hasOwn(source, "pathEnv");

    if (hasPath === hasPathEnv) {
      throw new VisualSkillsConfigError(
        "CONFIG_SOURCE_INVALID",
        `${where} ("${id}") must define exactly one of "path" or "pathEnv".`
      );
    }

    if (hasPath) {
      if (!isNonEmptyString(source.path)) {
        throw new VisualSkillsConfigError(
          "CONFIG_SOURCE_INVALID",
          `${where}.path ("${id}") must be a non-empty string.`
        );
      }
      // Absolute paths stay absolute; relative paths resolve to the project root.
      const resolvedPath = path.resolve(projectRoot, source.path);
      available.push({ id, resolvedPath, origin: "path" });
      return;
    }

    // pathEnv branch.
    if (!isNonEmptyString(source.pathEnv)) {
      throw new VisualSkillsConfigError(
        "CONFIG_SOURCE_INVALID",
        `${where}.pathEnv ("${id}") must be a non-empty string naming an environment variable.`
      );
    }
    const envName = source.pathEnv;
    const envValue = process.env[envName];

    if (envValue === undefined || envValue.trim().length === 0) {
      // Missing or empty env is expected (e.g. no external library on this
      // machine). Skip the source instead of failing the whole load.
      unavailable.push({
        id,
        pathEnv: envName,
        reason: `Environment variable "${envName}" is not set or is empty, so this source is unavailable on this machine. Set it to the audio source root to enable the source.`
      });
      return;
    }

    // The env value is the complete source root. Resolve it against the project
    // root exactly like a relative `path`; absolute values stay absolute.
    // Never append "audio-library" or any other segment.
    const resolvedPath = path.resolve(projectRoot, envValue.trim());
    available.push({ id, resolvedPath, origin: "pathEnv", pathEnv: envName });
  });

  return { available, unavailable };
}

/**
 * Validate the deliveryProfile field.
 * @param {unknown} value config.deliveryProfile (may be undefined).
 * @returns {string|null}
 */
function resolveDeliveryProfile(value) {
  if (value === undefined || value === null) {
    // null means "the brief must choose". It is valid and never defaulted here.
    return null;
  }
  if (!isNonEmptyString(value)) {
    throw new VisualSkillsConfigError(
      "CONFIG_FIELD_INVALID",
      `"deliveryProfile" must be null or a non-empty profile id string in ${CONFIG_FILENAME}.`
    );
  }
  return value;
}

/**
 * Validate the optional executionProfile field (Phase 7 hardware-aware
 * execution). Absent/null means "auto" downstream; the loader never
 * invents a value beyond recording absence as null.
 * @param {unknown} value config.executionProfile (may be undefined).
 * @returns {string|null} "auto" | "cpu" | "gpu" | null
 */
export const VALID_EXECUTION_PROFILES = ["auto", "cpu", "gpu"];
function resolveExecutionProfile(value) {
  if (value === undefined || value === null) {
    return null;
  }
  if (!VALID_EXECUTION_PROFILES.includes(value)) {
    throw new VisualSkillsConfigError(
      "CONFIG_FIELD_INVALID",
      `"executionProfile" must be one of ${VALID_EXECUTION_PROFILES.join(", ")} when present in ${CONFIG_FILENAME}; got ${JSON.stringify(value)}.`
    );
  }
  return value;
}

/**
 * Load, validate and resolve the VisualSkills configuration for a consumer project.
 *
 * Reads `<projectRoot>/visualskills.config.json`, resolves its directory and
 * audio-source paths against `projectRoot` in a cross-platform way, and returns
 * a predictable structure. Audio sources whose `pathEnv` variable is unset or
 * empty are reported in `unavailableAudioSources` rather than causing a failure.
 *
 * This function performs no filesystem access on audio sources, no inventory,
 * no rights evaluation and no asset selection.
 *
 * @param {string} [projectRoot=process.cwd()] Absolute or relative consumer project root.
 * @returns {ResolvedVisualSkillsConfig}
 * @throws {VisualSkillsConfigError} For missing files, invalid JSON, missing or
 *   mistyped required fields, invalid optional fields, unsupported source
 *   properties, duplicate source ids, or invalid source configuration.
 */
export function loadVisualSkillsConfig(projectRoot = process.cwd()) {
  if (!isNonEmptyString(projectRoot)) {
    throw new VisualSkillsConfigError(
      "INVALID_PROJECT_ROOT",
      "projectRoot must be a non-empty path string."
    );
  }

  const absoluteRoot = path.resolve(projectRoot);
  const configPath = path.join(absoluteRoot, CONFIG_FILENAME);

  const config = readConfigFile(configPath);
  if (!isPlainObject(config)) {
    throw new VisualSkillsConfigError(
      "CONFIG_INVALID_ROOT",
      `${configPath} must contain a JSON object at its root.`
    );
  }

  if (!isNonEmptyString(config.schemaVersion)) {
    throw new VisualSkillsConfigError(
      "CONFIG_FIELD_INVALID",
      `"schemaVersion" must be a non-empty string in ${CONFIG_FILENAME}.`
    );
  }
  if (config.schemaVersion !== CONFIG_SCHEMA_VERSION) {
    throw new VisualSkillsConfigError(
      "CONFIG_SCHEMA_UNSUPPORTED",
      `"schemaVersion" "${config.schemaVersion}" in ${CONFIG_FILENAME} is not supported. Supported version: "${CONFIG_SCHEMA_VERSION}".`
    );
  }

  const projectId = resolveOptionalString(config, "projectId");
  const seed = resolveOptionalString(config, "seed");

  const visualskillsDir = resolveRequiredDir(config, "visualskillsDir", absoluteRoot);
  const catalogDir = resolveRequiredDir(config, "catalogDir", absoluteRoot);
  const publicAssetsDir = resolveRequiredDir(config, "publicAssetsDir", absoluteRoot);

  const deliveryProfile = resolveDeliveryProfile(config.deliveryProfile);
  const executionProfile = resolveExecutionProfile(config.executionProfile);

  const { available, unavailable } = resolveAudioSources(config, absoluteRoot);

  return {
    projectRoot: absoluteRoot,
    configPath,
    schemaVersion: config.schemaVersion,
    projectId,
    seed,
    visualskillsDir,
    catalogDir,
    publicAssetsDir,
    deliveryProfile,
    executionProfile,
    audioSources: available,
    unavailableAudioSources: unavailable,
    raw: config
  };
}
