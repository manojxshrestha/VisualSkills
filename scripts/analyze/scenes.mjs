/**
 * VisualSkills Scene Detection — FFmpeg scdet-based shot boundary detection.
 *
 * Detects shot boundaries in media files and produces MediaIndex shot entries.
 * Does not modify source files.
 *
 * @module scripts/analyze/scenes
 */

import { runCommand, checkFFmpegAvailability } from "../qa/utils/ffmpeg.mjs";
import { resolve, relative, basename, dirname, extname } from "node:path";
import { readFile, writeFile, mkdir, rm } from "node:fs/promises";
import { createHash } from "node:crypto";
import { loadMediaIndex, validateMediaIndex, saveMediaIndex } from "./probe.mjs";

export const SCENES_VERSION = "1.0";
export const MEDIA_INDEX_SCHEMA_VERSION = "1.0";

const DEFAULT_SCENE_THRESHOLD = 0.4;
const DEFAULT_MIN_SCENE_LENGTH = 0.5; // seconds

/**
 * Generate shotId from sourceAssetId and shot index.
 * @param {string} sourceAssetId
 * @param {number} index - 1-based index
 * @returns {string}
 */
function generateShotId(sourceAssetId, index) {
  return `${sourceAssetId}#s${String(index).padStart(3, "0")}`;
}

/**
 * Generate a deterministic filename for contact sheet.
 * @param {string} shotId
 * @returns {string}
 */
function generateContactSheetName(shotId) {
  return `derived/${shotId.replace("#", "-")}.jpg`;
}

/**
 * Generate a deterministic mediaIndexId from sources + shots.
 * @param {Array<object>} sources
 * @param {Array<object>} shots
 * @returns {string}
 */
function generateMediaIndexId(sources, shots) {
  const canonicalSources = sources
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

  const canonicalShots = shots
    .map(s => ({
      shotId: s.shotId,
      sourceAssetId: s.sourceAssetId,
      startSeconds: s.startSeconds,
      endSeconds: s.endSeconds,
      startFrame: s.startFrame,
      endFrame: s.endFrame,
      detector: s.detector,
      confidence: s.confidence
    }))
    .sort((a, b) => a.shotId.localeCompare(b.shotId));

  const hash = createHash("sha256")
    .update(JSON.stringify({ sources: canonicalSources, shots: canonicalShots }))
    .digest("hex")
    .slice(0, 16);

  return `mi-${hash}`;
}

/**
 * Detect scenes in a media file using FFmpeg scdet filter.
 * @param {string} filePath - Absolute path to media file
 * @param {object} sourceInfo - Source info from MediaIndex (durationSeconds, frameRate, etc.)
 * @param {object} options - Detection options
 * @returns {Promise<Array<object>>} Array of shot objects
 */
export async function detectScenes(filePath, sourceInfo, options = {}) {
  const {
    threshold = DEFAULT_SCENE_THRESHOLD,
    minSceneLength = DEFAULT_MIN_SCENE_LENGTH
  } = options;

  // Check FFmpeg availability
  const avail = await checkFFmpegAvailability();
  if (!avail.ffmpeg) {
    throw new Error("ffmpeg not available in PATH");
  }

  const duration = sourceInfo.durationSeconds;
  const frameRate = sourceInfo.frameRate;

  // Run ffmpeg with scdet filter to detect scene changes
  // We use a two-pass approach: first detect scene timestamps, then extract keyframes
  const { stdout, stderr, exitCode } = await runCommand("ffmpeg", [
    "-hide_banner",
    "-nostats",
    "-loglevel", "error",
    "-i", filePath,
    // NOTE: do not pass min_scene_length to the scdet filter — older ffmpeg
    // builds reject the option and detection fails outright. Minimum scene
    // length is enforced in JS below when building shot entries.
    "-filter:v", `scdet=threshold=${threshold}`,
    "-f", "null", "-"
  ], { timeout: 120000 });

  if (exitCode !== 0) {
    throw new Error(`ffmpeg scdet failed (exit ${exitCode}): ${stderr}`);
  }

  // Parse scdet output from stderr
  // Format: [Parsed_scdet_0 @ 0x...] lavfi.scd.mafd=0.123456 lavfi.scd.score=0.876543 lavfi.scd.time=12.345
  const sceneChanges = [];
  const lines = stderr.split("\n");
  for (const line of lines) {
    if (line.includes("lavfi.scd.time")) {
      const timeMatch = line.match(/lavfi\.scd\.time=([\d.]+)/);
      const scoreMatch = line.match(/lavfi\.scd\.score=([\d.]+)/);
      if (timeMatch) {
        const time = parseFloat(timeMatch[1]);
        const score = scoreMatch ? parseFloat(scoreMatch[1]) : 1.0;
        sceneChanges.push({ time, score });
      }
    }
  }

  // Build shots from scene changes
  // First shot starts at 0, subsequent shots start at scene change times
  // Last shot ends at duration
  const shots = [];
  let shotIndex = 1;
  let startSeconds = 0;
  let startFrame = 0;

  for (const change of sceneChanges) {
    const endSeconds = Math.min(change.time, duration);
    const endFrame = Math.round(endSeconds * frameRate);

    if (endSeconds - startSeconds >= minSceneLength) {
      shots.push({
        shotId: generateShotId(sourceInfo.assetId, shotIndex),
        sourceAssetId: sourceInfo.assetId,
        startSeconds: Number(startSeconds.toFixed(3)),
        endSeconds: Number(endSeconds.toFixed(3)),
        startFrame,
        endFrame,
        detector: "ffmpeg.scdet",
        confidence: Number(Math.min(change.score, 1.0).toFixed(2)),
        contactSheet: generateContactSheetName(generateShotId(sourceInfo.assetId, shotIndex))
      });
      shotIndex++;
      startSeconds = endSeconds;
      startFrame = endFrame;
    }
  }

  // Add final shot if there's remaining duration
  if (duration - startSeconds >= minSceneLength) {
    const endFrame = Math.round(duration * frameRate);
    shots.push({
      shotId: generateShotId(sourceInfo.assetId, shotIndex),
      sourceAssetId: sourceInfo.assetId,
      startSeconds: Number(startSeconds.toFixed(3)),
      endSeconds: Number(duration.toFixed(3)),
      startFrame,
      endFrame,
      detector: "ffmpeg.scdet",
      confidence: 1.0,
      contactSheet: generateContactSheetName(generateShotId(sourceInfo.assetId, shotIndex))
    });
  }

  // If no scenes detected, create a single shot for the entire duration
  if (shots.length === 0) {
    shots.push({
      shotId: generateShotId(sourceInfo.assetId, 1),
      sourceAssetId: sourceInfo.assetId,
      startSeconds: 0,
      endSeconds: Number(duration.toFixed(3)),
      startFrame: 0,
      endFrame: Math.round(duration * frameRate),
      detector: "ffmpeg.scdet",
      confidence: 0.5,
      contactSheet: generateContactSheetName(generateShotId(sourceInfo.assetId, 1))
    });
  }

  return shots;
}

/**
 * Generate contact sheet frames for shots.
 * @param {string} filePath - Absolute path to media file
 * @param {Array<object>} shots - Shot objects with startSeconds, endSeconds
 * @param {string} outputDir - Output directory for contact sheets
 * @returns {Promise<void>}
 */
export async function generateContactSheets(filePath, shots, outputDir) {
  const avail = await checkFFmpegAvailability();
  if (!avail.ffmpeg) {
    throw new Error("ffmpeg not available in PATH");
  }

  // Ensure output directory exists
  await mkdir(outputDir, { recursive: true });

  for (const shot of shots) {
    const midTime = (shot.startSeconds + shot.endSeconds) / 2;
    const outputPath = resolve(outputDir, shot.contactSheet);

    try {
      await runCommand("ffmpeg", [
        "-hide_banner",
        "-nostats",
        "-loglevel", "error",
        "-ss", midTime.toFixed(3),
        "-i", filePath,
        "-frames:v", "1",
        "-q:v", "2",
        "-y",
        outputPath
      ], { timeout: 30000 });
    } catch (e) {
      // Contact sheet generation is best-effort; don't fail the whole process
      console.warn(`Warning: Failed to generate contact sheet for ${shot.shotId}: ${e.message}`);
    }
  }
}

/**
 * Process a MediaIndex to add shot detection for all readable sources.
 * @param {object} mediaIndex - MediaIndex object
 * @param {string} projectRoot - Project root directory
 * @param {object} options - Detection options
 * @returns {Promise<object>} Updated MediaIndex with shots
 */
export async function processMediaIndex(mediaIndex, projectRoot, options = {}) {
  // Validate input MediaIndex
  const validation = validateMediaIndex(mediaIndex);
  if (!validation.valid) {
    throw new Error(`Invalid input MediaIndex: ${validation.errors.join("; ")}`);
  }

  const allShots = [];
  const allSignals = [];

  for (const source of mediaIndex.sources) {
    if (!source.readable) {
      continue;
    }

    const absolutePath = resolve(projectRoot, source.path);

    try {
      const shots = await detectScenes(absolutePath, source, options);
      allShots.push(...shots);
    } catch (e) {
      console.warn(`Warning: Scene detection failed for ${source.assetId}: ${e.message}`);
    }
  }

  // Generate updated mediaIndexId
  const mediaIndexId = generateMediaIndexId(mediaIndex.sources, allShots);

  // Update execution timestamp
  const timestamp = generateDeterministicTimestamp(mediaIndexId + "-scenes");

  return {
    ...mediaIndex,
    mediaIndexId,
    shots: allShots,
    signals: allSignals, // Signals are added in a separate pass
    execution: {
      ...mediaIndex.execution,
      probedAt: timestamp
    }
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
  const baseTime = 1700000000000;
  const offset = Math.abs(hash) % 86400000;
  return new Date(baseTime + offset).toISOString();
}

/**
 * Run scene detection on input files and produce a MediaIndex.
 * @param {Array<{assetId: string, path: string}>} inputs - Array of {assetId, path}
 * @param {string} projectRoot - Project root directory
 * @param {object} options - Detection options
 * @returns {Promise<object>} MediaIndex with shots
 */
export async function analyzeScenes(inputs, projectRoot, options = {}) {
  // First probe the media files
  const { buildMediaIndex } = await import("./probe.mjs");
  const mediaIndex = await buildMediaIndex(inputs, projectRoot);

  // Then detect scenes
  return processMediaIndex(mediaIndex, projectRoot, options);
}

/**
 * CLI handler for scene detection.
 * @param {object} argv - Parsed command line arguments
 * @returns {Promise<object>} Result object
 */
export async function handleScenesCommand(argv) {
  const { projectRoot, inputs, output, threshold, minSceneLength, dryRun } = argv;

  const mediaIndex = await analyzeScenes(inputs, projectRoot, { threshold, minSceneLength });

  if (!dryRun) {
    await saveMediaIndex(mediaIndex, output);
  }

  return {
    success: true,
    mediaIndexId: mediaIndex.mediaIndexId,
    sourcesCount: mediaIndex.sources.length,
    shotsCount: mediaIndex.shots.length,
    outputPath: dryRun ? null : output,
    dryRun
  };
}