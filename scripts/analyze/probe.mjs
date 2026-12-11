/**
 * VisualSkills Media Probe — FFprobe-based media analysis.
 *
 * Probes media files to extract technical metadata without modifying sources.
 * Produces deterministic MediaIndex source entries.
 *
 * @module scripts/analyze/probe
 */

import { runCommand, fileSha256, checkFFmpegAvailability } from "../qa/utils/ffmpeg.mjs";
import { resolve, relative, basename, isAbsolute, join } from "node:path";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { createHash } from "node:crypto";

export const PROBE_VERSION = "1.0";
export const MEDIA_INDEX_SCHEMA_VERSION = "1.0";

const DEFAULT_TIMEOUT_MS = 60000;

/**
 * Parse frame rate string (e.g., "30000/1001") to decimal.
 * @param {string} frameRateStr
 * @returns {number}
 */
function parseFrameRate(frameRateStr) {
  if (!frameRateStr) return 0;
  const [num, den] = frameRateStr.split("/").map(Number);
  return den ? num / den : 0;
}

/**
 * Generate a deterministic mediaIndexId from the sources array.
 * @param {Array<object>} sources
 * @returns {string}
 */
export function generateMediaIndexId(sources) {
  // Create a canonical representation of sources for hashing
  const canonical = sources
    .map(s => ({
      assetId: s.assetId,
      sha256: s.sha256,
      path: s.path,
      durationSeconds: s.durationSeconds,
      frameRate: s.frameRate,
      width: s.width,
      height: s.height,
      rotation: s.rotation,
      hasAudio: s.hasAudio,
      readable: s.readable
    }))
    .sort((a, b) => a.assetId.localeCompare(b.assetId));

  const hash = createHash("sha256")
    .update(JSON.stringify(canonical))
    .digest("hex")
    .slice(0, 16);

  return `mi-${hash}`;
}

/**
 * Probe a single media file and return a MediaIndex source entry.
 * @param {string} filePath - Absolute path to media file
 * @param {string} projectRoot - Project root for relative path calculation
 * @param {string} assetId - Asset identifier (e.g., "src-01")
 * @returns {Promise<object>} Source entry
 */
export async function probeMediaFile(filePath, projectRoot, assetId) {
  const absolutePath = resolve(filePath);
  const relPath = relative(projectRoot, absolutePath);

  // Check if file exists and is readable
  let readable = true;
  let sha256 = null;
  let durationSeconds = 0;
  let frameRate = 0;
  let width = 0;
  let height = 0;
  let rotation = 0;
  let hasAudio = false;
  let warnings = [];

  try {
    // Compute SHA-256
    sha256 = await fileSha256(absolutePath);
  } catch (e) {
    readable = false;
    warnings.push(`Cannot read file for hashing: ${e.message}`);
  }

  if (readable) {
    try {
      // Check FFmpeg availability
      const avail = await checkFFmpegAvailability();
      if (!avail.ffprobe) {
        readable = false;
        warnings.push("ffprobe not available in PATH");
      } else {
        // Get format info (duration, container)
        let formatInfo;
        try {
          formatInfo = await getFormatInfo(absolutePath);
          durationSeconds = formatInfo.duration;
        } catch (e) {
          warnings.push(`Format probe failed: ${e.message}`);
        }

        // Get video stream info
        let videoInfo;
        try {
          videoInfo = await getVideoStreamInfo(absolutePath);
          frameRate = parseFloat(videoInfo.frameRate);
          width = videoInfo.width;
          height = videoInfo.height;
          rotation = videoInfo.rotation || 0;
        } catch (e) {
          warnings.push(`Video stream probe failed: ${e.message}`);
        }

        // Get audio stream info
        try {
          const audioInfo = await getAudioStreamInfo(absolutePath);
          hasAudio = true;
        } catch {
          hasAudio = false;
        }
      }
    } catch (e) {
      readable = false;
      warnings.push(`Probe failed: ${e.message}`);
    }
  }

  return {
    assetId,
    sha256: sha256 ? `sha256:${sha256}` : null,
    path: relPath,
    durationSeconds: Number(durationSeconds.toFixed(3)),
    frameRate: Number(frameRate.toFixed(2)),
    width,
    height,
    rotation,
    hasAudio,
    readable,
    warnings
  };
}

/**
 * Get video stream info via FFprobe.
 * @param {string} videoPath
 * @returns {Promise<{ width: number, height: number, frameRate: string, codec: string, pixFmt: string, rotation?: number }>}
 */
async function getVideoStreamInfo(videoPath) {
  const { stdout, stderr, exitCode } = await runCommand("ffprobe", [
    "-v", "error",
    "-select_streams", "v:0",
    "-show_entries", "stream=width,height,r_frame_rate,codec_name,pix_fmt,side_data_list",
    "-of", "json",
    videoPath
  ]);

  if (exitCode !== 0) {
    throw new Error(`ffprobe video stream failed (exit ${exitCode}): ${stderr}`);
  }

  const data = JSON.parse(stdout);
  if (!data.streams || !data.streams.length) {
    throw new Error("No video stream found in file");
  }

  const s = data.streams[0];
  const [num, den] = s.r_frame_rate.split("/").map(Number);
  const frameRate = den ? num / den : 0;

  // Extract rotation from side_data_list if present
  let rotation = 0;
  if (s.side_data_list) {
    for (const sideData of s.side_data_list) {
      if (sideData.rotation !== undefined) {
        rotation = Number(sideData.rotation);
        break;
      }
    }
  }

  return {
    width: s.width,
    height: s.height,
    frameRate: frameRate.toFixed(2),
    codec: s.codec_name,
    pixFmt: s.pix_fmt,
    rotation
  };
}

/**
 * Get audio stream info via FFprobe.
 * @param {string} videoPath
 * @returns {Promise<{ codec: string, channels: number, sampleRate: number }>}
 */
async function getAudioStreamInfo(videoPath) {
  const { stdout, stderr, exitCode } = await runCommand("ffprobe", [
    "-v", "error",
    "-select_streams", "a:0",
    "-show_entries", "stream=codec_name,channels,sample_rate",
    "-of", "json",
    videoPath
  ]);

  if (exitCode !== 0) {
    throw new Error(`ffprobe audio stream failed (exit ${exitCode}): ${stderr}`);
  }

  const data = JSON.parse(stdout);
  if (!data.streams || !data.streams.length) {
    throw new Error("No audio stream found in file");
  }

  const s = data.streams[0];
  return {
    codec: s.codec_name,
    channels: s.channels,
    sampleRate: s.sample_rate
  };
}

/**
 * Get format info (container, duration) via FFprobe.
 * @param {string} videoPath
 * @returns {Promise<{ formatName: string, duration: number }>}
 */
async function getFormatInfo(videoPath) {
  const { stdout, stderr, exitCode } = await runCommand("ffprobe", [
    "-v", "error",
    "-show_entries", "format=format_name,duration",
    "-of", "json",
    videoPath
  ]);

  if (exitCode !== 0) {
    throw new Error(`ffprobe format failed (exit ${exitCode}): ${stderr}`);
  }

  const data = JSON.parse(stdout);
  if (!data.format) {
    throw new Error("No format info found");
  }

  return {
    formatName: data.format.format_name,
    duration: parseFloat(data.format.duration)
  };
}

/**
 * Probe multiple media files and build a MediaIndex.
 * @param {Array<{assetId: string, path: string}>} inputs - Array of {assetId, path}
 * @param {string} projectRoot - Project root directory
 * @returns {Promise<object>} MediaIndex object
 */
export async function buildMediaIndex(inputs, projectRoot) {
  const sources = [];
  const allWarnings = [];

  for (const input of inputs) {
    // Probe inputs use project-relative paths; probeMediaFile expects an
    // absolute path. Resolve here (the caller boundary) instead of
    // silently resolving against the process cwd.
    const absoluteInputPath = isAbsolute(input.path) ? input.path : join(projectRoot, input.path);
    const source = await probeMediaFile(absoluteInputPath, projectRoot, input.assetId);
    sources.push(source);
    if (source.warnings && source.warnings.length > 0) {
      allWarnings.push({ assetId: input.assetId, warnings: source.warnings });
    }
  }

  // Generate mediaIndexId from sources
  const mediaIndexId = generateMediaIndexId(sources);

  // Generate deterministic timestamp
  const timestamp = generateDeterministicTimestamp(mediaIndexId);

  // Get FFmpeg version for execution metadata
  const avail = await checkFFmpegAvailability();
  const ffmpegVersion = avail.ffmpegVersion || "unknown";

  return {
    mediaIndexSchemaVersion: MEDIA_INDEX_SCHEMA_VERSION,
    mediaIndexId,
    sources: sources.map(s => {
      const { warnings, ...sourceEntry } = s;
      return sourceEntry;
    }),
    shots: [],
    signals: [],
    execution: {
      probedAt: timestamp,
      host: process.platform,
      ffmpeg: ffmpegVersion
    },
    warnings: allWarnings
  };
}

/**
 * Generate a deterministic ISO timestamp from a seed string.
 * @param {string} seed - Seed string
 * @returns {string} ISO timestamp
 */
function generateDeterministicTimestamp(seed) {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = ((hash << 5) - hash) + seed.charCodeAt(i);
    hash |= 0;
  }
  const baseTime = 1700000000000; // Fixed base: 2023-11-14
  const offset = Math.abs(hash) % 86400000; // Within one day
  return new Date(baseTime + offset).toISOString();
}

/**
 * Validate a MediaIndex object against schema requirements.
 * @param {object} mediaIndex - MediaIndex to validate
 * @returns {{valid: boolean, errors: string[]}}
 */
export function validateMediaIndex(mediaIndex) {
  const errors = [];

  if (!mediaIndex) {
    errors.push("MediaIndex is null or undefined");
    return { valid: false, errors };
  }

  // Schema version
  if (mediaIndex.mediaIndexSchemaVersion !== MEDIA_INDEX_SCHEMA_VERSION) {
    errors.push(`Invalid mediaIndexSchemaVersion: expected "${MEDIA_INDEX_SCHEMA_VERSION}", got "${mediaIndex.mediaIndexSchemaVersion}"`);
  }

  // mediaIndexId format
  if (!mediaIndex.mediaIndexId || !mediaIndex.mediaIndexId.startsWith("mi-")) {
    errors.push("mediaIndexId must start with 'mi-'");
  }

  // Sources array
  if (!Array.isArray(mediaIndex.sources)) {
    errors.push("sources must be an array");
  } else {
    const assetIds = new Set();
    for (let i = 0; i < mediaIndex.sources.length; i++) {
      const s = mediaIndex.sources[i];
      if (!s.assetId) {
        errors.push(`sources[${i}]: missing assetId`);
      } else if (assetIds.has(s.assetId)) {
        errors.push(`sources[${i}]: duplicate assetId: ${s.assetId}`);
      } else {
        assetIds.add(s.assetId);
      }

      if (s.readable === false && s.sha256 !== null) {
        errors.push(`sources[${i}]: readable=false but sha256 is present`);
      }

      if (s.readable === true) {
        if (!s.sha256 || !s.sha256.startsWith("sha256:")) {
          errors.push(`sources[${i}]: readable=true requires valid sha256`);
        }
        if (typeof s.durationSeconds !== "number" || s.durationSeconds <= 0) {
          errors.push(`sources[${i}]: durationSeconds must be positive number`);
        }
        if (typeof s.frameRate !== "number" || s.frameRate <= 0) {
          errors.push(`sources[${i}]: frameRate must be positive number`);
        }
        if (typeof s.width !== "number" || s.width <= 0) {
          errors.push(`sources[${i}]: width must be positive number`);
        }
        if (typeof s.height !== "number" || s.height <= 0) {
          errors.push(`sources[${i}]: height must be positive number`);
        }
        if (typeof s.rotation !== "number") {
          errors.push(`sources[${i}]: rotation must be a number`);
        }
        if (typeof s.hasAudio !== "boolean") {
          errors.push(`sources[${i}]: hasAudio must be boolean`);
        }
      }
    }
  }

  // Shots array (optional but if present, validate)
  if (mediaIndex.shots && Array.isArray(mediaIndex.shots)) {
    const shotIds = new Set();
    for (let i = 0; i < mediaIndex.shots.length; i++) {
      const shot = mediaIndex.shots[i];
      if (!shot.shotId) {
        errors.push(`shots[${i}]: missing shotId`);
      } else if (shotIds.has(shot.shotId)) {
        errors.push(`shots[${i}]: duplicate shotId: ${shot.shotId}`);
      } else {
        shotIds.add(shot.shotId);
      }

      if (!shot.sourceAssetId) {
        errors.push(`shots[${i}]: missing sourceAssetId`);
      }

      if (typeof shot.startSeconds !== "number" || shot.startSeconds < 0) {
        errors.push(`shots[${i}]: startSeconds must be >= 0`);
      }
      if (typeof shot.endSeconds !== "number" || shot.endSeconds <= shot.startSeconds) {
        errors.push(`shots[${i}]: endSeconds must be > startSeconds`);
      }
      if (typeof shot.startFrame !== "number" || shot.startFrame < 0) {
        errors.push(`shots[${i}]: startFrame must be >= 0`);
      }
      if (typeof shot.endFrame !== "number" || shot.endFrame <= shot.startFrame) {
        errors.push(`shots[${i}]: endFrame must be > startFrame`);
      }
      if (!shot.detector) {
        errors.push(`shots[${i}]: missing detector`);
      }
      if (typeof shot.confidence !== "number" || shot.confidence < 0 || shot.confidence > 1) {
        errors.push(`shots[${i}]: confidence must be in [0, 1]`);
      }
    }
  }

  // Signals array (optional but if present, validate)
  if (mediaIndex.signals && Array.isArray(mediaIndex.signals)) {
    for (let i = 0; i < mediaIndex.signals.length; i++) {
      const signal = mediaIndex.signals[i];
      if (!signal.shotId) {
        errors.push(`signals[${i}]: missing shotId`);
      }
      if (!signal.metric) {
        errors.push(`signals[${i}]: missing metric`);
      }
      if (typeof signal.value !== "number") {
        errors.push(`signals[${i}]: value must be a number`);
      }
      if (!signal.source) {
        errors.push(`signals[${i}]: missing source`);
      }
      if (!signal.method) {
        errors.push(`signals[${i}]: missing method`);
      }
      if (signal.confidence !== null && (typeof signal.confidence !== "number" || signal.confidence < 0 || signal.confidence > 1)) {
        errors.push(`signals[${i}]: confidence must be in [0, 1] or null`);
      }
    }
  }

  // Execution metadata
  if (!mediaIndex.execution || !mediaIndex.execution.probedAt || !mediaIndex.execution.host || !mediaIndex.execution.ffmpeg) {
    errors.push("execution must contain probedAt, host, and ffmpeg");
  }

  return { valid: errors.length === 0, errors };
}

/**
 * Save MediaIndex to file with atomic write.
 * @param {object} mediaIndex - MediaIndex object
 * @param {string} outputPath - Output file path
 * @returns {Promise<void>}
 */
export async function saveMediaIndex(mediaIndex, outputPath) {
  const { validateMediaIndex } = await import("./probe.mjs");
  const validation = validateMediaIndex(mediaIndex);
  if (!validation.valid) {
    throw new Error(`Invalid MediaIndex: ${validation.errors.join("; ")}`);
  }

  const content = JSON.stringify(mediaIndex, null, 2);
  const tempPath = outputPath + ".tmp";
  await writeFile(tempPath, content, "utf8");
  await import("node:fs/promises").then(fs => fs.rename(tempPath, outputPath));
}

/**
 * Load MediaIndex from file.
 * @param {string} filePath - Path to MediaIndex file
 * @returns {Promise<object>} MediaIndex object
 */
export async function loadMediaIndex(filePath) {
  const { readJSON } = await import("../cli/utils/paths.mjs");
  return readJSON(filePath);
}