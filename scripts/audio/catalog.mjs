/**
 * VisualSkills audio catalogue record generation.
 *
 * Builds deterministic, in-memory catalogue records from the inventory returned
 * by `buildAudioInventory()` in ./inventory.mjs.
 *
 * Scope boundaries (enforced by omission):
 *   - Consumes inventory records only. Never scans directories, never reads or
 *     re-hashes audio files, never touches an audio source.
 *   - Never writes files. Catalogue data is returned in memory only.
 *   - Never infers classification, licensing or permissions from a filename,
 *     relative path, extension, folder name or source id.
 *   - Never evaluates rights declarations and never overrides policy decisions.
 *     Every record carries the conservative defaults required by
 *     config/audio-policy.json and is explicitly marked as not rights-evaluated.
 *   - Never invents media metadata such as duration, BPM, loudness, genre or mood.
 *   - Never removes duplicates. Files with identical content are kept as separate
 *     assets and reported in `duplicateGroups` for review.
 *
 * The four licensing-related concepts stay separate on every record:
 *   - classification   what the asset is (unclassified at this stage)
 *   - selectionStatus  workflow eligibility only, never a licence
 *   - rightsStatus     rights resolution state, "unknown" until declarations are evaluated
 *   - permittedUses    explicit granted uses, empty until declarations are evaluated
 *
 * Asset ids:
 *   - Derived only from sourceId and relativePath, so the same file at the same
 *     location always gets the same id. No randomness, no timestamps.
 *   - Both inputs are Unicode NFC-normalised before hashing, so a library copied
 *     between macOS (often NFD filenames) and Linux or Windows keeps its ids.
 *     The stored relativePath is left exactly as the inventory reported it.
 *   - Two inventory records that normalise to the same identity are rejected,
 *     not silently merged.
 *
 * Options:
 *   - No options are currently supported. `options` must be omitted or an empty
 *     object. Unknown keys are rejected so a misspelt or speculative option is
 *     never silently ignored.
 *
 * Native Node.js only. No third-party dependencies.
 *
 * @module scripts/audio/catalog
 */

import { createHash } from "node:crypto";
import path from "node:path";

/** Version of the in-memory catalogue structure returned by buildAudioCatalog. */
export const CATALOG_SCHEMA_VERSION = "1.0";

/** Prefix for generated asset ids. */
const ASSET_ID_PREFIX = "vsa-";

/** Number of hexadecimal characters of the identity hash kept in an asset id (128 bits). */
const ASSET_ID_HEX_LENGTH = 32;

/** Accepts upper or lower case; values are normalised to lowercase. */
const SHA256_PATTERN = /^[A-Fa-f0-9]{64}$/;

/** Option keys accepted by buildAudioCatalog. Intentionally empty. */
const SUPPORTED_OPTIONS = new Set();

/**
 * Conservative defaults applied to every new asset. They match the global
 * defaults in config/audio-policy.json and grant nothing.
 */
const DEFAULT_SELECTION_STATUS = "candidate";
const DEFAULT_RIGHTS_STATUS = "unknown";

/**
 * Classification of an asset. At this stage nothing is classified: no value is
 * inferred from paths or filenames. A later, explicit classification step may
 * populate these fields with a recorded method.
 * @typedef {Object} AssetClassification
 * @property {null|string} kind         For example "music" or "sfx". null until classified.
 * @property {null|string} category     Taxonomy category id. null until classified.
 * @property {null|string} subcategory  Taxonomy subcategory id. null until classified.
 * @property {string[]} tags            Descriptive tags. Empty until classified.
 * @property {"unclassified"} method    How the classification was produced.
 */

/**
 * Rights-resolution provenance. Records that rights have NOT been evaluated, so
 * rightsStatus "unknown" here is a default, not a resolved finding.
 * @typedef {Object} RightsResolution
 * @property {false} evaluated              Always false in this module.
 * @property {string[]} declarationIds      Covering declaration ids. Empty here.
 * @property {null} verificationBasis       Set only by rights evaluation. null here.
 */

/**
 * One catalogue record.
 * @typedef {Object} AudioCatalogRecord
 * @property {string} assetId               Stable id derived from sourceId and relativePath.
 * @property {string} sourceId              Configured source id.
 * @property {string} relativePath          Path relative to the source root, "/" separators.
 * @property {string} fileName              Base name including extension.
 * @property {string} extension             Lowercase extension without the dot.
 * @property {number} fileSizeBytes         File size in bytes.
 * @property {string} sha256                Lowercase hex SHA-256 of the file contents.
 * @property {AssetClassification} classification
 * @property {"candidate"} selectionStatus  Workflow status only. Never a licence.
 * @property {"unknown"} rightsStatus       Default until rights declarations are evaluated.
 * @property {string[]} permittedUses       Always empty here. Grants nothing.
 * @property {RightsResolution} rightsResolution
 */

/**
 * A set of assets whose file contents are byte-identical.
 * @typedef {Object} DuplicateGroup
 * @property {string} sha256      Shared content hash.
 * @property {string[]} assetIds  Asset ids sharing that hash, sorted.
 */

/**
 * The in-memory catalogue.
 * @typedef {Object} AudioCatalog
 * @property {string} catalogSchemaVersion   Version of this structure.
 * @property {number} assetCount             Number of records.
 * @property {string[]} sourceIds            Distinct source ids present, sorted.
 * @property {AudioCatalogRecord[]} assets   Records sorted by assetId.
 * @property {DuplicateGroup[]} duplicateGroups Content duplicates, sorted by sha256.
 */

/**
 * Error thrown for any catalogue-building problem. The `code` lets callers
 * branch without string matching; the message is actionable.
 */
export class VisualSkillsCatalogError extends Error {
  /**
   * @param {string} code    Short machine-readable code.
   * @param {string} message Actionable description.
   */
  constructor(code, message) {
    super(message);
    this.name = "VisualSkillsCatalogError";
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
 * Locale-independent comparison by UTF-16 code units. Used for every sort so
 * ordering never depends on the machine's locale settings.
 * @param {string} a
 * @param {string} b
 * @returns {number}
 */
function compareCodeUnits(a, b) {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

/**
 * Compute the stable asset id for a source id and relative path.
 *
 * The identity key is the JSON encoding of [sourceId, relativePath] after NFC
 * normalisation, which is unambiguous for any characters either value contains.
 *
 * @param {string} sourceId      Configured source id.
 * @param {string} relativePath  Path relative to the source root, "/" separators.
 * @returns {string} Asset id, for example "vsa-0123...".
 * @throws {VisualSkillsCatalogError} When either argument is not a non-empty string.
 */
export function computeAssetId(sourceId, relativePath) {
  if (!isNonEmptyString(sourceId) || !isNonEmptyString(relativePath)) {
    throw new VisualSkillsCatalogError(
      "INVALID_ASSET_IDENTITY",
      "computeAssetId requires a non-empty sourceId and a non-empty relativePath."
    );
  }
  const identityKey = JSON.stringify([sourceId.normalize("NFC"), relativePath.normalize("NFC")]);
  const digest = createHash("sha256").update(identityKey, "utf8").digest("hex");
  return ASSET_ID_PREFIX + digest.slice(0, ASSET_ID_HEX_LENGTH);
}

/**
 * Validate that a relative path is portable, relative and confined to its source.
 * @param {string} relativePath
 * @param {string} where Context for error messages.
 */
function validateRelativePath(relativePath, where) {
  if (relativePath.includes("\\")) {
    throw new VisualSkillsCatalogError(
      "INVALID_INVENTORY_RECORD",
      `${where}.relativePath must use "/" separators, found "\\": ${relativePath}. Pass records produced by buildAudioInventory().`
    );
  }
  if (relativePath.startsWith("/") || /^[A-Za-z]:/.test(relativePath)) {
    throw new VisualSkillsCatalogError(
      "INVALID_INVENTORY_RECORD",
      `${where}.relativePath must be relative to the source root, but looks absolute: ${relativePath}.`
    );
  }
  const segments = relativePath.split("/");
  for (const segment of segments) {
    if (segment === "" || segment === "." || segment === "..") {
      throw new VisualSkillsCatalogError(
        "INVALID_INVENTORY_RECORD",
        `${where}.relativePath contains an empty, "." or ".." segment: ${relativePath}. Paths must stay inside the source root.`
      );
    }
  }
}

/**
 * Validate one inventory record and return a normalised copy of its fields.
 * @param {unknown} record
 * @param {number} index
 * @returns {{sourceId: string, relativePath: string, fileName: string, extension: string, fileSizeBytes: number, sha256: string}}
 */
function validateInventoryRecord(record, index) {
  const where = `inventory.records[${index}]`;

  if (!isPlainObject(record)) {
    throw new VisualSkillsCatalogError(
      "INVALID_INVENTORY_RECORD",
      `${where} must be an object as produced by buildAudioInventory().`
    );
  }

  const { sourceId, relativePath, fileName, extension, fileSizeBytes, sha256 } = record;

  if (!isNonEmptyString(sourceId)) {
    throw new VisualSkillsCatalogError(
      "INVALID_INVENTORY_RECORD",
      `${where}.sourceId must be a non-empty string.`
    );
  }
  if (!isNonEmptyString(relativePath)) {
    throw new VisualSkillsCatalogError(
      "INVALID_INVENTORY_RECORD",
      `${where}.relativePath must be a non-empty string.`
    );
  }
  validateRelativePath(relativePath, where);

  if (!isNonEmptyString(fileName)) {
    throw new VisualSkillsCatalogError(
      "INVALID_INVENTORY_RECORD",
      `${where}.fileName must be a non-empty string.`
    );
  }
  const lastSegment = relativePath.slice(relativePath.lastIndexOf("/") + 1);
  if (fileName !== lastSegment) {
    throw new VisualSkillsCatalogError(
      "INVALID_INVENTORY_RECORD",
      `${where}.fileName "${fileName}" does not match the last segment of relativePath "${relativePath}".`
    );
  }

  if (typeof extension !== "string" || extension.length === 0) {
    throw new VisualSkillsCatalogError(
      "INVALID_INVENTORY_RECORD",
      `${where}.extension must be a non-empty string.`
    );
  }
  const derivedExtension = path.posix.extname(fileName).slice(1).toLowerCase();
  if (extension !== derivedExtension) {
    throw new VisualSkillsCatalogError(
      "INVALID_INVENTORY_RECORD",
      `${where}.extension "${extension}" must be the lowercase extension of fileName "${fileName}" (expected "${derivedExtension}").`
    );
  }

  if (!Number.isSafeInteger(fileSizeBytes) || fileSizeBytes < 0) {
    throw new VisualSkillsCatalogError(
      "INVALID_INVENTORY_RECORD",
      `${where}.fileSizeBytes must be a non-negative integer.`
    );
  }

  if (typeof sha256 !== "string" || !SHA256_PATTERN.test(sha256)) {
    throw new VisualSkillsCatalogError(
      "INVALID_INVENTORY_RECORD",
      `${where}.sha256 must be a 64-character hexadecimal SHA-256 value.`
    );
  }

  return {
    sourceId,
    relativePath,
    fileName,
    extension,
    fileSizeBytes,
    sha256: sha256.toLowerCase()
  };
}

/**
 * Validate the options argument. No options are currently supported.
 * @param {unknown} options
 */
function validateOptions(options) {
  if (options === undefined) {
    return;
  }
  if (!isPlainObject(options)) {
    throw new VisualSkillsCatalogError(
      "INVALID_OPTIONS",
      "buildAudioCatalog options must be a plain object when provided."
    );
  }
  for (const key of Object.keys(options)) {
    if (!SUPPORTED_OPTIONS.has(key)) {
      throw new VisualSkillsCatalogError(
        "UNSUPPORTED_OPTION",
        `buildAudioCatalog does not support option "${key}". No options are currently supported; remove it.`
      );
    }
  }
}

/**
 * Create one catalogue record with conservative defaults. Every array and
 * object is freshly allocated so records never share mutable state.
 * @param {ReturnType<typeof validateInventoryRecord>} fields
 * @param {string} assetId
 * @returns {AudioCatalogRecord}
 */
function createRecord(fields, assetId) {
  return {
    assetId,
    sourceId: fields.sourceId,
    relativePath: fields.relativePath,
    fileName: fields.fileName,
    extension: fields.extension,
    fileSizeBytes: fields.fileSizeBytes,
    sha256: fields.sha256,
    classification: {
      kind: null,
      category: null,
      subcategory: null,
      tags: [],
      method: "unclassified"
    },
    selectionStatus: DEFAULT_SELECTION_STATUS,
    rightsStatus: DEFAULT_RIGHTS_STATUS,
    permittedUses: [],
    rightsResolution: {
      evaluated: false,
      declarationIds: [],
      verificationBasis: null
    }
  };
}

/**
 * Build deterministic, in-memory catalogue records from an audio inventory.
 *
 * Each inventory record becomes one catalogue record that keeps its source id,
 * relative path, filename, extension, file size and SHA-256 hash, plus a stable
 * asset id and the conservative defaults: unclassified, selectionStatus
 * "candidate", rightsStatus "unknown", permittedUses []. Rights are explicitly
 * marked as not evaluated. Records are sorted by assetId. Byte-identical files
 * are kept and listed in duplicateGroups.
 *
 * @param {{records: Array<import("./inventory.mjs").AudioInventoryRecord>}} inventory
 *   The object returned by buildAudioInventory(). Only `records` is read.
 * @param {Object} [options={}] Reserved. No options are currently supported.
 * @returns {AudioCatalog}
 * @throws {VisualSkillsCatalogError} For an invalid inventory or record, an
 *   unsupported option, a repeated sourceId and relativePath, or an asset id collision.
 */
export function buildAudioCatalog(inventory, options = {}) {
  validateOptions(options);

  if (!isPlainObject(inventory)) {
    throw new VisualSkillsCatalogError(
      "INVALID_INVENTORY",
      "buildAudioCatalog requires the object returned by buildAudioInventory(). Received a non-object."
    );
  }
  if (!Array.isArray(inventory.records)) {
    throw new VisualSkillsCatalogError(
      "INVALID_INVENTORY",
      'Inventory is missing a "records" array. Pass the value returned by buildAudioInventory().'
    );
  }

  /** @type {AudioCatalogRecord[]} */
  const assets = [];
  /** @type {Map<string, string>} assetId -> "sourceId/relativePath" for collision reporting */
  const identityByAssetId = new Map();
  /** @type {Map<string, string[]>} sha256 -> assetIds */
  const assetIdsBySha = new Map();
  /** @type {Set<string>} */
  const sourceIds = new Set();

  inventory.records.forEach((record, index) => {
    const fields = validateInventoryRecord(record, index);
    const assetId = computeAssetId(fields.sourceId, fields.relativePath);
    const identity = `${fields.sourceId}/${fields.relativePath}`;

    const existing = identityByAssetId.get(assetId);
    if (existing !== undefined) {
      const sameIdentity =
        existing.normalize("NFC") === identity.normalize("NFC");
      throw new VisualSkillsCatalogError(
        sameIdentity ? "DUPLICATE_INVENTORY_RECORD" : "ASSET_ID_COLLISION",
        sameIdentity
          ? `inventory.records[${index}] repeats an asset already in the inventory ("${identity}", NFC-equivalent to "${existing}"). Each sourceId and relativePath must appear once. Rebuild the inventory.`
          : `Asset id ${assetId} was generated for both "${existing}" and "${identity}". This should not happen; report it rather than renaming files.`
      );
    }
    identityByAssetId.set(assetId, identity);

    assets.push(createRecord(fields, assetId));
    sourceIds.add(fields.sourceId);

    const group = assetIdsBySha.get(fields.sha256);
    if (group) {
      group.push(assetId);
    } else {
      assetIdsBySha.set(fields.sha256, [assetId]);
    }
  });

  assets.sort((a, b) => compareCodeUnits(a.assetId, b.assetId));

  /** @type {DuplicateGroup[]} */
  const duplicateGroups = [];
  for (const [sha256, assetIds] of assetIdsBySha) {
    if (assetIds.length > 1) {
      duplicateGroups.push({ sha256, assetIds: assetIds.slice().sort(compareCodeUnits) });
    }
  }
  duplicateGroups.sort((a, b) => compareCodeUnits(a.sha256, b.sha256));

  return {
    catalogSchemaVersion: CATALOG_SCHEMA_VERSION,
    assetCount: assets.length,
    sourceIds: Array.from(sourceIds).sort(compareCodeUnits),
    assets,
    duplicateGroups
  };
}
