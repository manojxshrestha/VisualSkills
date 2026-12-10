/**
 * VisualSkills audio inventory discovery.
 *
 * Deterministic, read-only discovery of audio files across the available audio
 * sources described by a resolved configuration from `loadVisualSkillsConfig()`.
 *
 * Scope boundaries (enforced by omission):
 *   - Reads directory entries and file contents only. Never writes, moves,
 *     renames, deletes or modifies anything inside an audio source. Files are
 *     opened read-only.
 *   - Never traverses symbolic links. Symbolic-link directory entries are
 *     skipped, and every file is opened with O_NOFOLLOW so a link swapped in
 *     between inspection and opening is refused rather than followed.
 *   - Verifies that the file actually opened is the same file that was
 *     inspected (device and inode), and detects a file that changes while it is
 *     being hashed. Any such change fails the whole inventory closed rather
 *     than returning a misleading hash.
 *   - Fails closed on platforms where an O_NOFOLLOW-protected open cannot be
 *     guaranteed (for example Windows, where Node does not expose an equivalent
 *     portable flag). No partially safe inventory is produced.
 *   - Never invents metadata (duration, BPM, loudness, genre, mood, etc.).
 *   - Never classifies, selects or ranks assets.
 *   - Never infers rights or permissions from a filename, extension, folder or
 *     source path. Rights belong solely to config/audio-policy.json and the
 *     catalogue tooling.
 *   - Never writes a catalogue or an inventory snapshot. Inventory is returned
 *     in memory only.
 *   - Never loads configuration. It consumes the output of config.mjs.
 *
 * Native Node.js only. No third-party dependencies.
 *
 * @module scripts/audio/inventory
 */

import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { lstat, open, readdir } from "node:fs/promises";
import path from "node:path";

/**
 * Supported audio file extensions, lowercase and without the leading dot.
 * Extension matching is case-insensitive.
 * @type {Set<string>}
 */
const SUPPORTED_EXTENSIONS = new Set([
  "wav",
  "mp3",
  "m4a",
  "aac",
  "flac",
  "ogg",
  "opus",
  "aiff",
  "aif",
  "wma"
]);

/** Streaming hash read size. Keeps memory bounded regardless of file size. */
const HASH_CHUNK_SIZE_BYTES = 64 * 1024;

/** Largest file size representable as a safe JavaScript integer. */
const MAX_SAFE_FILE_SIZE = BigInt(Number.MAX_SAFE_INTEGER);

/**
 * Platforms where an O_NOFOLLOW-protected open is guaranteed to be honoured by
 * the operating system. Windows is excluded because Node does not expose a
 * portable equivalent and a link-swap race cannot be eliminated there; the
 * inventory fails closed instead of silently following a link.
 */
const SAFE_OPEN_PLATFORMS = new Set(["linux", "darwin"]);

/** O_NOFOLLOW is required and must be a real, non-zero flag. */
const O_NOFOLLOW_FLAG = constants.O_NOFOLLOW;

/** Opening non-blocking prevents a swapped-in FIFO or device from hanging the scan. */
const O_NONBLOCK_FLAG = constants.O_NONBLOCK;

/**
 * One discovered audio file.
 * @typedef {Object} AudioInventoryRecord
 * @property {string} sourceId      The configured source id this file belongs to.
 * @property {string} relativePath  Path relative to the source root, with "/" separators.
 * @property {string} fileName      The file's base name including extension.
 * @property {string} extension     Lowercase extension without the leading dot.
 * @property {number} fileSizeBytes File size in bytes, taken from fstat on the opened handle.
 * @property {string} sha256        Lowercase hex SHA-256 of the file contents.
 */

/**
 * The result of an inventory build.
 * @typedef {Object} AudioInventory
 * @property {AudioInventoryRecord[]} records         Discovered files, deterministically sorted.
 * @property {ScannedSourceSummary[]} sourceSummaries Per-source summary of what was scanned.
 */

/**
 * Per-source summary.
 * @typedef {Object} ScannedSourceSummary
 * @property {string} sourceId    The configured source id.
 * @property {string} rootPath    Absolute source root that was scanned.
 * @property {number} fileCount   Number of audio files discovered under it.
 */

/**
 * Error thrown for any inventory problem. The `code` lets callers branch
 * without string matching; the message is actionable.
 */
export class VisualSkillsInventoryError extends Error {
  /**
   * @param {string} code    Short machine-readable code.
   * @param {string} message Actionable description.
   */
  constructor(code, message) {
    super(message);
    this.name = "VisualSkillsInventoryError";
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
 * Extract the lowercase extension (no dot) from a file name.
 * @param {string} fileName
 * @returns {string} Lowercase extension without the dot, or "" when none.
 */
function extensionOf(fileName) {
  const ext = path.extname(fileName);
  if (!ext) {
    return "";
  }
  return ext.slice(1).toLowerCase();
}

/**
 * Render an unknown thrown value as actionable text.
 * @param {unknown} err
 * @returns {string}
 */
function describeError(err) {
  return err && typeof err === "object" && "message" in err && err.message
    ? String(err.message)
    : String(err);
}

/**
 * Fail closed unless a symlink-refusing open is guaranteed to work here.
 * Called before any source is inspected.
 */
function assertSafeOpenSupported() {
  if (
    !SAFE_OPEN_PLATFORMS.has(process.platform) ||
    typeof O_NOFOLLOW_FLAG !== "number" ||
    O_NOFOLLOW_FLAG === 0 ||
    typeof O_NONBLOCK_FLAG !== "number"
  ) {
    throw new VisualSkillsInventoryError(
      "PLATFORM_UNSAFE",
      `Safe audio inventory requires an O_NOFOLLOW-protected file open, which is not guaranteed on this platform (process.platform="${process.platform}"). The inventory fails closed rather than risk following a symbolic link. Run the inventory on Linux or macOS.`
    );
  }
}

/**
 * Validate the resolved configuration enough to give clear errors, then return
 * the available audio sources to scan.
 * @param {unknown} resolvedConfig Output of loadVisualSkillsConfig().
 * @returns {{id: string, resolvedPath: string}[]}
 */
function extractAvailableSources(resolvedConfig) {
  if (!isPlainObject(resolvedConfig)) {
    throw new VisualSkillsInventoryError(
      "INVALID_CONFIG",
      "buildAudioInventory requires the object returned by loadVisualSkillsConfig(). Received a non-object."
    );
  }

  const { audioSources } = resolvedConfig;
  if (!Array.isArray(audioSources)) {
    throw new VisualSkillsInventoryError(
      "INVALID_CONFIG",
      'Resolved configuration is missing an "audioSources" array. Pass the value returned by loadVisualSkillsConfig().'
    );
  }

  const sources = [];
  const seenIds = new Set();

  audioSources.forEach((source, index) => {
    const where = `audioSources[${index}]`;
    if (!isPlainObject(source)) {
      throw new VisualSkillsInventoryError(
        "INVALID_CONFIG",
        `${where} must be an object as produced by loadVisualSkillsConfig().`
      );
    }
    if (!isNonEmptyString(source.id)) {
      throw new VisualSkillsInventoryError(
        "INVALID_CONFIG",
        `${where}.id must be a non-empty string.`
      );
    }
    if (!isNonEmptyString(source.resolvedPath)) {
      throw new VisualSkillsInventoryError(
        "INVALID_CONFIG",
        `${where}.resolvedPath must be a non-empty absolute path. Only available sources carry a resolvedPath; unavailable sources must not be passed here.`
      );
    }
    if (seenIds.has(source.id)) {
      throw new VisualSkillsInventoryError(
        "INVALID_CONFIG",
        `Duplicate source id "${source.id}" at ${where}.`
      );
    }
    seenIds.add(source.id);
    sources.push({ id: source.id, resolvedPath: path.resolve(source.resolvedPath) });
  });

  return sources;
}

/**
 * True when two fstat/lstat results identify a different file.
 * @param {import("node:fs").BigIntStats} a
 * @param {import("node:fs").BigIntStats} b
 * @returns {boolean}
 */
function identityChanged(a, b) {
  return a.dev !== b.dev || a.ino !== b.ino;
}

/**
 * True when a file's size or modification metadata changed.
 * @param {import("node:fs").BigIntStats} before
 * @param {import("node:fs").BigIntStats} after
 * @returns {boolean}
 */
function contentMetadataChanged(before, after) {
  return (
    identityChanged(before, after) ||
    before.size !== after.size ||
    before.mtimeNs !== after.mtimeNs ||
    before.ctimeNs !== after.ctimeNs
  );
}

/**
 * Inspect a directory without following a final symbolic link and require a
 * real directory.
 * @param {string} dirPath Absolute directory path.
 * @param {string} sourceId Source id, for error context.
 * @returns {Promise<import("node:fs").BigIntStats>}
 */
async function inspectDirectory(dirPath, sourceId) {
  let stats;
  try {
    stats = await lstat(dirPath, { bigint: true });
  } catch (err) {
    throw new VisualSkillsInventoryError(
      "SOURCE_UNREADABLE",
      `Could not stat directory in source "${sourceId}": ${dirPath} (${describeError(err)}).`
    );
  }
  if (stats.isSymbolicLink()) {
    throw new VisualSkillsInventoryError(
      "SYMLINK_DETECTED",
      `Refusing to traverse a symbolic link in source "${sourceId}": ${dirPath}. Symbolic links are never followed.`
    );
  }
  if (!stats.isDirectory()) {
    throw new VisualSkillsInventoryError(
      "SOURCE_CHANGED_DURING_SCAN",
      `Directory in source "${sourceId}" is no longer a directory: ${dirPath}. The source changed during the scan.`
    );
  }
  return stats;
}

/**
 * Re-inspect a directory and fail if it was replaced while the scan was using
 * it, so children cannot be read from a different directory tree.
 * @param {string} dirPath Absolute directory path.
 * @param {import("node:fs").BigIntStats} expected Identity captured earlier.
 * @param {string} sourceId Source id, for error context.
 * @returns {Promise<void>}
 */
async function assertDirectoryUnchanged(dirPath, expected, sourceId) {
  const current = await inspectDirectory(dirPath, sourceId);
  if (identityChanged(expected, current)) {
    throw new VisualSkillsInventoryError(
      "SOURCE_CHANGED_DURING_SCAN",
      `Directory in source "${sourceId}" was replaced while it was being scanned: ${dirPath}. Re-run the inventory against a stable source tree.`
    );
  }
}

/**
 * Open one regular file without following a final symbolic link, confirm it is
 * the file that was inspected, hash it from that same handle while reading in
 * bounded chunks, and confirm it did not change during hashing.
 *
 * The handle is always closed, including on failure. A close failure is
 * reported when it is the only failure; otherwise the original failure wins.
 *
 * @param {string} absolutePath Absolute file path.
 * @param {string} sourceId     Source id, for error context.
 * @param {string} relativePath Relative path, for error context.
 * @returns {Promise<{sha256: string, fileSizeBytes: number}>}
 */
async function hashFileSafely(absolutePath, sourceId, relativePath) {
  let inspected;
  try {
    inspected = await lstat(absolutePath, { bigint: true });
  } catch (err) {
    if (err && typeof err === "object" && "code" in err && err.code === "ENOENT") {
      throw new VisualSkillsInventoryError(
        "FILE_CHANGED_DURING_SCAN",
        `Audio file disappeared before it could be opened in source "${sourceId}": ${relativePath}. The source changed during the scan.`
      );
    }
    throw new VisualSkillsInventoryError(
      "FILE_UNREADABLE",
      `Could not stat audio file in source "${sourceId}": ${relativePath} (${describeError(err)}).`
    );
  }

  if (inspected.isSymbolicLink()) {
    throw new VisualSkillsInventoryError(
      "SYMLINK_DETECTED",
      `Refusing to hash a symbolic link in source "${sourceId}": ${relativePath}. A regular file was replaced by a symbolic link during the scan.`
    );
  }
  if (!inspected.isFile()) {
    throw new VisualSkillsInventoryError(
      "FILE_CHANGED_DURING_SCAN",
      `Audio entry is no longer a regular file in source "${sourceId}": ${relativePath}. The source changed during the scan.`
    );
  }

  const openFlags = constants.O_RDONLY | O_NONBLOCK_FLAG | O_NOFOLLOW_FLAG;

  let handle;
  let failure = null;
  let result = null;

  try {
    try {
      handle = await open(absolutePath, openFlags);
    } catch (err) {
      if (err && typeof err === "object" && "code" in err && err.code === "ELOOP") {
        throw new VisualSkillsInventoryError(
          "SYMLINK_DETECTED",
          `Refusing to open a symbolic link in source "${sourceId}": ${relativePath}. A regular file was replaced by a symbolic link between inspection and opening.`
        );
      }
      if (err && typeof err === "object" && "code" in err && err.code === "ENOENT") {
        throw new VisualSkillsInventoryError(
          "FILE_CHANGED_DURING_SCAN",
          `Audio file disappeared before it could be opened in source "${sourceId}": ${relativePath}. The source changed during the scan.`
        );
      }
      throw new VisualSkillsInventoryError(
        "FILE_UNREADABLE",
        `Could not open audio file for hashing in source "${sourceId}": ${relativePath} (${describeError(err)}).`
      );
    }

    let opened;
    try {
      opened = await handle.stat({ bigint: true });
    } catch (err) {
      throw new VisualSkillsInventoryError(
        "FILE_UNREADABLE",
        `Could not read metadata from the opened audio file in source "${sourceId}": ${relativePath} (${describeError(err)}).`
      );
    }

    if (!opened.isFile()) {
      throw new VisualSkillsInventoryError(
        "FILE_CHANGED_DURING_SCAN",
        `Opened audio entry is not a regular file in source "${sourceId}": ${relativePath}. The source changed during the scan.`
      );
    }
    if (identityChanged(inspected, opened)) {
      throw new VisualSkillsInventoryError(
        "FILE_CHANGED_DURING_SCAN",
        `Audio file was replaced between inspection and opening in source "${sourceId}": ${relativePath}. Re-run the inventory against a stable source tree.`
      );
    }
    if (opened.size > MAX_SAFE_FILE_SIZE) {
      throw new VisualSkillsInventoryError(
        "FILE_TOO_LARGE",
        `Audio file is too large to inventory in source "${sourceId}": ${relativePath} (${opened.size.toString()} bytes, limit ${MAX_SAFE_FILE_SIZE.toString()}).`
      );
    }

    const expectedSize = Number(opened.size);
    const hash = createHash("sha256");
    const buffer = Buffer.allocUnsafe(HASH_CHUNK_SIZE_BYTES);
    let position = 0;

    while (position < expectedSize) {
      const length = Math.min(HASH_CHUNK_SIZE_BYTES, expectedSize - position);
      let bytesRead;
      try {
        ({ bytesRead } = await handle.read(buffer, 0, length, position));
      } catch (err) {
        throw new VisualSkillsInventoryError(
          "FILE_UNREADABLE",
          `Could not read audio file while hashing in source "${sourceId}": ${relativePath} (${describeError(err)}).`
        );
      }
      if (bytesRead === 0) {
        break;
      }
      hash.update(buffer.subarray(0, bytesRead));
      position += bytesRead;
    }

    let after;
    try {
      after = await handle.stat({ bigint: true });
    } catch (err) {
      throw new VisualSkillsInventoryError(
        "FILE_UNREADABLE",
        `Could not re-read metadata after hashing in source "${sourceId}": ${relativePath} (${describeError(err)}).`
      );
    }

    if (position !== expectedSize || contentMetadataChanged(opened, after)) {
      throw new VisualSkillsInventoryError(
        "FILE_CHANGED_DURING_HASH",
        `Audio file changed while it was being hashed in source "${sourceId}": ${relativePath}. No inventory was produced; re-run the scan against a stable source tree.`
      );
    }

    result = { sha256: hash.digest("hex"), fileSizeBytes: expectedSize };
  } catch (err) {
    failure = err;
  }

  if (handle !== undefined) {
    try {
      await handle.close();
    } catch (err) {
      if (failure === null) {
        failure = new VisualSkillsInventoryError(
          "FILE_CLOSE_FAILED",
          `Could not close the audio file handle for source "${sourceId}": ${relativePath} (${describeError(err)}).`
        );
      }
    }
  }

  if (failure !== null) {
    throw failure;
  }
  return result;
}

/**
 * Recursively collect audio files under one directory, depth-first, without
 * following symbolic links.
 * @param {string} currentDir   Absolute directory to read.
 * @param {string} rootPath     Absolute source root (for relative paths).
 * @param {string} sourceId     Source id (for records and errors).
 * @param {AudioInventoryRecord[]} out Accumulator for records.
 * @returns {Promise<void>}
 */
async function scanDirectory(currentDir, rootPath, sourceId, out) {
  const directoryIdentity = await inspectDirectory(currentDir, sourceId);

  let names;
  try {
    names = await readdir(currentDir);
  } catch (err) {
    throw new VisualSkillsInventoryError(
      "SOURCE_UNREADABLE",
      `Could not read directory in source "${sourceId}": ${currentDir} (${describeError(err)}).`
    );
  }

  // The listing is only trusted for the directory instance inspected above.
  await assertDirectoryUnchanged(currentDir, directoryIdentity, sourceId);

  // Sort names by code unit for stable traversal; final records are sorted again.
  names.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));

  for (const name of names) {
    const absoluteEntry = path.join(currentDir, name);

    // Classify with lstat rather than the directory entry type: some file
    // systems report an unknown type, and a swapped entry must never be
    // mistaken for a regular file. lstat never follows a final symlink.
    let entryStats;
    try {
      entryStats = await lstat(absoluteEntry, { bigint: true });
    } catch (err) {
      if (err && typeof err === "object" && "code" in err && err.code === "ENOENT") {
        throw new VisualSkillsInventoryError(
          "SOURCE_CHANGED_DURING_SCAN",
          `Entry disappeared while scanning source "${sourceId}": ${absoluteEntry}. The source changed during the scan.`
        );
      }
      throw new VisualSkillsInventoryError(
        "SOURCE_UNREADABLE",
        `Could not stat entry in source "${sourceId}": ${absoluteEntry} (${describeError(err)}).`
      );
    }

    // Never follow symlinks, as directories or as files.
    if (entryStats.isSymbolicLink()) {
      continue;
    }

    if (entryStats.isDirectory()) {
      await scanDirectory(absoluteEntry, rootPath, sourceId, out);
      continue;
    }

    if (!entryStats.isFile()) {
      // Skip sockets, FIFOs, block/char devices and anything non-regular.
      continue;
    }

    const extension = extensionOf(name);
    if (!SUPPORTED_EXTENSIONS.has(extension)) {
      continue;
    }

    // Re-confirm the parent directory immediately before opening the file, so a
    // directory replaced mid-scan cannot redirect this file to another tree.
    await assertDirectoryUnchanged(currentDir, directoryIdentity, sourceId);

    const relativePath = path
      .relative(rootPath, absoluteEntry)
      .split(path.sep)
      .join("/");

    const hashed = await hashFileSafely(absoluteEntry, sourceId, relativePath);

    out.push({
      sourceId,
      relativePath,
      fileName: name,
      extension,
      fileSizeBytes: hashed.fileSizeBytes,
      sha256: hashed.sha256
    });
  }
}

/**
 * Build a deterministic, in-memory audio inventory from the available sources
 * of a resolved configuration.
 *
 * Scans each available source root recursively, discovers supported audio files
 * (case-insensitive extension match), hashes each with streaming SHA-256, and
 * returns sorted records under `records` plus per-source summaries under
 * `sourceSummaries`. It performs no writes, follows no symbolic links, refuses
 * to open a file that was swapped for a link, fails if a file changes during
 * hashing, invents no metadata, and makes no classification or rights decisions.
 *
 * On a platform where a symlink-refusing open cannot be guaranteed, the whole
 * build fails closed with `PLATFORM_UNSAFE`.
 *
 * @param {ReturnType<import("./config.mjs").loadVisualSkillsConfig>} resolvedConfig
 *   The object returned by loadVisualSkillsConfig(). Only its available
 *   `audioSources` (each with `id` and `resolvedPath`) are scanned.
 * @returns {Promise<AudioInventory>}
 * @throws {VisualSkillsInventoryError} For an invalid config object, an
 *   unsupported platform, an unreadable source directory, a symbolic link where
 *   a real file or directory was expected, or a file that changes while it is
 *   being opened or hashed.
 */
export async function buildAudioInventory(resolvedConfig) {
  assertSafeOpenSupported();

  const sources = extractAvailableSources(resolvedConfig);

  /** @type {AudioInventoryRecord[]} */
  const records = [];
  /** @type {ScannedSourceSummary[]} */
  const summaries = [];

  for (const source of sources) {
    // Confirm the source root is a real, non-symlinked directory before scanning.
    let rootStats;
    try {
      rootStats = await lstat(source.resolvedPath, { bigint: true });
    } catch (err) {
      throw new VisualSkillsInventoryError(
        "SOURCE_UNREADABLE",
        `Audio source "${source.id}" root is not accessible: ${source.resolvedPath} (${describeError(err)}). An available source must point at a readable directory.`
      );
    }
    if (rootStats.isSymbolicLink()) {
      throw new VisualSkillsInventoryError(
        "SOURCE_IS_SYMLINK",
        `Audio source "${source.id}" root is a symbolic link: ${source.resolvedPath}. Symbolic links are not followed. Point the source at a real directory.`
      );
    }
    if (!rootStats.isDirectory()) {
      throw new VisualSkillsInventoryError(
        "SOURCE_NOT_A_DIRECTORY",
        `Audio source "${source.id}" root is not a directory: ${source.resolvedPath}.`
      );
    }

    const before = records.length;
    await scanDirectory(source.resolvedPath, source.resolvedPath, source.id, records);
    summaries.push({
      sourceId: source.id,
      rootPath: source.resolvedPath,
      fileCount: records.length - before
    });
  }

  // Deterministic order: sourceId, then relativePath.
  records.sort((a, b) => {
    if (a.sourceId !== b.sourceId) {
      return a.sourceId < b.sourceId ? -1 : 1;
    }
    if (a.relativePath !== b.relativePath) {
      return a.relativePath < b.relativePath ? -1 : 1;
    }
    return 0;
  });

  summaries.sort((a, b) => (a.sourceId < b.sourceId ? -1 : a.sourceId > b.sourceId ? 1 : 0));

  return { records, sourceSummaries: summaries };
}
