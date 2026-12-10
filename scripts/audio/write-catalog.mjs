/**
 * VisualSkills deterministic audio catalogue writer.
 *
 * Orchestrates the read-only configuration, inventory, and catalogue modules
 * to produce a deterministic on-disk catalogue at the project-local catalogDir.
 *
 * Scope boundaries (enforced by omission):
 *   - Reads configuration and audio sources only via the existing module APIs.
 *   - Never reads, writes, moves, renames, deletes or modifies source audio files.
 *   - Never invents catalogue fields, policy rules, or permitted-use values.
 *   - Writes only to the configured catalogDir; validates output stays within it.
 *   - Uses atomic writes (temp file + rename) to avoid partial catalogue files.
 *   - Preserves deterministic output: identical sources + config + seed = identical catalogue.
 *
 * Native Node.js only. No third-party dependencies.
 *
 * @module scripts/audio/write-catalog
 */

import { readFile, writeFile, mkdir, rm, rename } from "fs/promises";
import { join, resolve, relative, dirname } from "path";
import { fileURLToPath } from "url";

import { loadVisualSkillsConfig } from "./config.mjs";
import { buildAudioInventory } from "./inventory.mjs";
import { buildAudioCatalog, CATALOG_SCHEMA_VERSION } from "./catalog.mjs";

const __dirname = fileURLToPath(new URL(".", import.meta.url));
const VISUALSKILLS_ROOT = resolve(__dirname, "../..");
const AUDIO_POLICY_PATH = join(VISUALSKILLS_ROOT, "config", "audio-policy.json");

/** Version of the on-disk catalogue format. Alias of the authoritative CATALOG_SCHEMA_VERSION in catalog.mjs (kept for existing consumers). */
export const WRITE_CATALOG_SCHEMA_VERSION = CATALOG_SCHEMA_VERSION;

/** Catalogue schema versions this module can read. */
export const SUPPORTED_CATALOG_SCHEMA_VERSIONS = Object.freeze([CATALOG_SCHEMA_VERSION]);

/** Error thrown for any catalogue writing problem. */
export class VisualSkillsWriteCatalogError extends Error {
  /**
   * @param {string} code    Short machine-readable code.
   * @param {string} message Actionable description.
   */
  constructor(code, message) {
    super(message);
    this.name = "VisualSkillsWriteCatalogError";
    this.code = code;
  }
}

/** Supported top-level keys in the written catalogue file. */
const CATALOG_TOP_KEYS = new Set([
  "catalogSchemaVersion",
  "assetCount",
  "sourceIds",
  "assets",
  "duplicateGroups",
  "rightsEvaluation"
]);

/**
 * Validate that the output path is inside the allowed directory.
 * @param {string} outputPath  Absolute path to the file to be written.
 * @param {string} allowedDir  Absolute path to the allowed directory.
 */
function validateOutputPath(outputPath, allowedDir) {
  const resolvedOutput = resolve(outputPath);
  const resolvedAllowed = resolve(allowedDir);
  const rel = relative(resolvedAllowed, resolvedOutput);
  if (rel.startsWith("..") || rel === "") {
    throw new VisualSkillsWriteCatalogError(
      "OUTPUT_PATH_ESCAPES_ALLOWED_DIR",
      `Output path "${resolvedOutput}" is not inside the allowed catalogue directory "${resolvedAllowed}".`
    );
  }
}

/**
 * Write JSON to a file atomically using a temporary file + rename.
 * @param {string} filePath  Target file path.
 * @param {unknown} data     Data to serialise as JSON.
 * @param {Object} [options={}]
 * @param {boolean} [options.createDirs=true]  Create parent directories if missing.
 */
async function writeJsonAtomic(filePath, data, { createDirs = true } = {}) {
  const dir = dirname(filePath);
  if (createDirs) {
    await mkdir(dir, { recursive: true });
  }
  const json = JSON.stringify(data, null, 2);
  const tempPath = `${filePath}.tmp.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 8)}`;
  try {
    await writeFile(tempPath, json, "utf8");
    await rename(tempPath, filePath);
  } catch (e) {
    await rm(tempPath, { force: true });
    throw e;
  }
}

/**
 * Build the production context for rights evaluation from the config and options.
 * @param {Object} config  Resolved config from loadVisualSkillsConfig().
 * @param {Object} options Writer options.
 * @returns {Object} Production context for evaluateAudioRights().
 */
function buildProductionContext(config, options) {
  return {
    requestedUses: options.requestedUses || ["internal-testing"],
    clientId: options.clientId || null,
    territories: options.territories || null,
    platforms: options.platforms || null,
    distributionChannels: options.distributionChannels || null,
    productionDate: options.productionDate || null,
    distributionStartDate: options.distributionStartDate || null,
    distributionEndDate: options.distributionEndDate || null,
    attributionConfirmed: options.attributionConfirmed || null,
    attributionText: options.attributionText || null,
    developmentContext: options.developmentContext || "internal-testing",
    rightsDeclarations: options.rightsDeclarations || [],
    assetGroupsByAssetId: options.assetGroupsByAssetId || undefined
  };
}

/**
 * Write the audio catalogue to the project-local catalogDir.
 *
 * Pipeline:
 *   1. Load and validate config (reads visualskills.config.json from projectRoot).
 *   2. Build audio inventory (read-only directory scan + hashing).
 *   3. Build catalogue records (deterministic in-memory transformation).
 *   4. Optionally evaluate rights if a production context is provided.
 *   5. Write the final catalogue to catalogDir/catalog.json atomically.
 *
 * @param {Object} options
 * @param {string} [options.projectRoot]       Project root directory containing visualskills.config.json (default: process.cwd()).
 * @param {string[]} [options.requestedUses]   Permitted uses for rights evaluation.
 * @param {string} [options.clientId]          Client identifier for rights evaluation.
 * @param {string[]} [options.territories]     ISO alpha-2 codes or WORLDWIDE.
 * @param {string[]} [options.platforms]       Target platforms.
 * @param {string[]} [options.distributionChannels] Distribution channels.
 * @param {string} [options.productionDate]    YYYY-MM-DD.
 * @param {string} [options.distributionStartDate] YYYY-MM-DD.
 * @param {string} [options.distributionEndDate] YYYY-MM-DD.
 * @param {boolean} [options.attributionConfirmed] Attribution confirmed flag.
 * @param {string} [options.attributionText]   Attribution text.
 * @param {"internal-testing"|"development-preview"} [options.developmentContext] Development context for rights.
 * @param {Array<Object>} [options.rightsDeclarations] Project-local rights declarations.
 * @param {Object<string, string[]>} [options.assetGroupsByAssetId] Asset-to-group mapping.
 * @param {boolean} [options.evaluateRights=true]  Whether to run rights evaluation.
 * @param {boolean} [options.dryRun=false]     If true, return the catalogue without writing.
 * @returns {Promise<{catalog: AudioCatalog, catalogPath: string, written: boolean}>}
 *   - catalog: The built (and optionally rights-evaluated) catalogue.
 *   - catalogPath: Absolute path to the catalogue file.
 *   - written: Whether the file was actually written (false on dryRun).
 * @throws {VisualSkillsWriteCatalogError} For config, inventory, catalogue, rights, or write failures.
 */
export async function writeAudioCatalog(options = {}) {
  const {
    projectRoot = process.cwd(),
    requestedUses,
    clientId,
    territories,
    platforms,
    distributionChannels,
    productionDate,
    distributionStartDate,
    distributionEndDate,
    attributionConfirmed,
    attributionText,
    developmentContext,
    rightsDeclarations,
    assetGroupsByAssetId,
    evaluateRights = true,
    dryRun = false
  } = options;

  // 1. Load and validate config
  let config;
  try {
    config = await loadVisualSkillsConfig(projectRoot);
  } catch (e) {
    if (e instanceof Error && "code" in e) {
      throw new VisualSkillsWriteCatalogError(e.code, `Config load failed: ${e.message}`);
    }
    throw new VisualSkillsWriteCatalogError("CONFIG_LOAD_FAILED", `Config load failed: ${e.message}`);
  }

  const catalogDir = config.catalogDir;
  if (!catalogDir) {
    throw new VisualSkillsWriteCatalogError(
      "MISSING_CATALOG_DIR",
      "visualskills.config.json must define a catalogDir for catalogue output."
    );
  }

  // 2. Build audio inventory
  let inventory;
  try {
    inventory = await buildAudioInventory(config);
  } catch (e) {
    if (e instanceof Error && "code" in e) {
      throw new VisualSkillsWriteCatalogError(e.code, `Inventory build failed: ${e.message}`);
    }
    throw new VisualSkillsWriteCatalogError("INVENTORY_BUILD_FAILED", `Inventory build failed: ${e.message}`);
  }

  // 3. Build catalogue records
  let catalog;
  try {
    catalog = buildAudioCatalog(inventory);
  } catch (e) {
    if (e instanceof Error && "code" in e) {
      throw new VisualSkillsWriteCatalogError(e.code, `Catalog build failed: ${e.message}`);
    }
    throw new VisualSkillsWriteCatalogError("CATALOG_BUILD_FAILED", `Catalog build failed: ${e.message}`);
  }

  // 4. Optionally evaluate rights
  if (evaluateRights) {
    // Load audio policy from VisualSkills installation
    let policy;
    try {
      const policyRaw = await readFile(AUDIO_POLICY_PATH, "utf8");
      policy = JSON.parse(policyRaw);
    } catch (e) {
      throw new VisualSkillsWriteCatalogError(
        "POLICY_LOAD_FAILED",
        `Failed to load audio policy from ${AUDIO_POLICY_PATH}: ${e.message}`
      );
    }

    // Dynamic import to avoid circular dependency if rights.mjs imports this
    const { evaluateAudioRights } = await import("./rights.mjs");
    const productionContext = buildProductionContext(config, {
      requestedUses,
      clientId,
      territories,
      platforms,
      distributionChannels,
      productionDate,
      distributionStartDate,
      distributionEndDate,
      attributionConfirmed,
      attributionText,
      developmentContext,
      rightsDeclarations,
      assetGroupsByAssetId
    });
    try {
      catalog = evaluateAudioRights(catalog, policy, productionContext);
    } catch (e) {
      if (e instanceof Error && "code" in e) {
        throw new VisualSkillsWriteCatalogError(e.code, `Rights evaluation failed: ${e.message}`);
      }
      throw new VisualSkillsWriteCatalogError("RIGHTS_EVALUATION_FAILED", `Rights evaluation failed: ${e.message}`);
    }
  }

  // 5. Validate catalogue structure before writing
  for (const key of Object.keys(catalog)) {
    if (!CATALOG_TOP_KEYS.has(key)) {
      throw new VisualSkillsWriteCatalogError(
        "CATALOG_EXTRA_KEY",
        `Catalogue contains unexpected top-level key: "${key}". Expected only: ${Array.from(CATALOG_TOP_KEYS).join(", ")}.`
      );
    }
  }

  // 6. Write to catalogDir/catalog.json
  const catalogFileName = "catalog.json";
  const catalogPath = resolve(catalogDir, catalogFileName);
  validateOutputPath(catalogPath, catalogDir);

  if (!dryRun) {
    await writeJsonAtomic(catalogPath, catalog);
  }

  return {
    catalog,
    catalogPath,
    written: !dryRun
  };
}

/**
 * Read an existing catalogue from the configured catalogDir.
 * @param {Object} options
 * @param {string} [options.projectRoot] Project root directory containing visualskills.config.json.
 * @returns {Promise<{catalog: AudioCatalog, catalogPath: string}>}
 */
export async function readAudioCatalog(options = {}) {
  const { projectRoot = process.cwd() } = options;
  let config;
  try {
    config = await loadVisualSkillsConfig(projectRoot);
  } catch (e) {
    if (e instanceof Error && "code" in e) {
      throw new VisualSkillsWriteCatalogError(e.code, `Config load failed: ${e.message}`);
    }
    throw new VisualSkillsWriteCatalogError("CONFIG_LOAD_FAILED", `Config load failed: ${e.message}`);
  }

  const catalogDir = config.catalogDir;
  if (!catalogDir) {
    throw new VisualSkillsWriteCatalogError(
      "MISSING_CATALOG_DIR",
      "visualskills.config.json must define a catalogDir for catalogue output."
    );
  }

  const catalogPath = resolve(catalogDir, "catalog.json");
  validateOutputPath(catalogPath, catalogDir);

  let raw;
  try {
    raw = await readFile(catalogPath, "utf8");
  } catch (e) {
    if (e.code === "ENOENT") {
      throw new VisualSkillsWriteCatalogError(
        "CATALOG_NOT_FOUND",
        `Catalogue not found at ${catalogPath}. Run writeAudioCatalog() first.`
      );
    }
    throw new VisualSkillsWriteCatalogError("CATALOG_READ_FAILED", `Failed to read catalogue: ${e.message}`);
  }

  let catalog;
  try {
    catalog = JSON.parse(raw);
  } catch (e) {
    throw new VisualSkillsWriteCatalogError("CATALOG_PARSE_FAILED", `Catalogue JSON parse failed: ${e.message}`);
  }

  // Basic structural validation
  if (!isPlainObject(catalog) || !Array.isArray(catalog.assets)) {
    throw new VisualSkillsWriteCatalogError(
      "CATALOG_INVALID_STRUCTURE",
      "Catalogue file does not contain a valid AudioCatalog structure."
    );
  }

  if (!SUPPORTED_CATALOG_SCHEMA_VERSIONS.includes(catalog.catalogSchemaVersion)) {
    throw new VisualSkillsWriteCatalogError(
      "CATALOG_SCHEMA_UNSUPPORTED",
      `Catalogue catalogSchemaVersion ${JSON.stringify(catalog.catalogSchemaVersion)} is not supported. Supported: ${SUPPORTED_CATALOG_SCHEMA_VERSIONS.join(", ")}.`
    );
  }

  return { catalog, catalogPath };
}

function isPlainObject(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}