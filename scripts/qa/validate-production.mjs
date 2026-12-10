/**
 * VisualSkills production delivery validator.
 *
 * Validates a rendered video against a delivery profile using FFprobe/FFmpeg.
 * Measures resolution, frame rate, codecs, duration, loudness, and true peak.
 * Does not modify the input file.
 *
 * @module scripts/qa/validate-production
 */

import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  checkFFmpegAvailability,
  getVideoStreamInfo,
  getAudioStreamInfo,
  getFormatInfo,
  measureLoudness
} from "./utils/ffmpeg.mjs";

const __dirname = fileURLToPath(new URL(".", import.meta.url));

export const VALIDATE_PRODUCTION_VERSION = "1.0";

/**
 * Load a delivery profile by ID.
 * @param {string} profileId
 * @returns {Promise<Object>}
 */
async function loadDeliveryProfile(profileId) {
  const configPath = resolve(__dirname, "../../config/delivery-profiles.json");
  const config = JSON.parse(await readFile(configPath, "utf8"));
  if (!config || config.schemaVersion !== "1.0") {
    throw new Error(
      `Unsupported delivery-profiles schemaVersion ${JSON.stringify(config?.schemaVersion)} in ${configPath}. Supported: "1.0".`
    );
  }
  const profile = config.profiles.find(p => p.id === profileId);
  if (!profile) {
    throw new Error(`Delivery profile not found: ${profileId}`);
  }
  return profile;
}

/**
 * Create a check result object.
 */
function makeCheck(name, expected, measured, passed, severity = "error", reason = "") {
  return { name, expected, measured, passed, severity, reason };
}

/**
 * Validate a rendered video against a delivery profile.
 * @param {Object} options
 * @param {string} options.videoPath - Absolute path to rendered video
 * @param {string} options.deliveryProfileId - Delivery profile ID (e.g., "social-vertical-1080p")
 * @param {number} options.expectedDurationSeconds - Expected duration from production spec
 * @param {number} [options.durationToleranceSeconds=0.5] - Allowed duration deviation
 * @returns {Promise<Object>} Validation result
 */
export async function validateProduction({ videoPath, deliveryProfileId, expectedDurationSeconds, durationToleranceSeconds = 0.5 }) {
  const result = {
    schemaVersion: VALIDATE_PRODUCTION_VERSION,
    videoPath,
    deliveryProfileId,
    passed: false,
    checks: {},
    summary: { errors: 0, warnings: 0 }
  };

  // Load delivery profile
  let profile;
  try {
    profile = await loadDeliveryProfile(deliveryProfileId);
  } catch (e) {
    result.checks.profile = makeCheck("deliveryProfile", deliveryProfileId, null, false, "error", e.message);
    result.summary.errors++;
    return finalizeResult(result);
  }

  // Check FFmpeg availability
  const ffmpegAvail = await checkFFmpegAvailability();
  if (!ffmpegAvail.ffmpeg || !ffmpegAvail.ffprobe) {
    result.checks.ffmpeg = makeCheck("ffmpeg", "available", ffmpegAvail.ffmpeg && ffmpegAvail.ffprobe ? "yes" : "no", false, "error", "FFmpeg and/or FFprobe not found in PATH");
    result.summary.errors++;
    return finalizeResult(result);
  }

  // Video stream checks
  let videoInfo;
  try {
    videoInfo = await getVideoStreamInfo(videoPath);
  } catch (e) {
    result.checks.videoStream = makeCheck("videoStream", "readable", "failed", false, "error", e.message);
    result.summary.errors++;
    return finalizeResult(result);
  }

  // Resolution
  const expectedW = profile.dimensions.width;
  const expectedH = profile.dimensions.height;
  const resPassed = videoInfo.width === expectedW && videoInfo.height === expectedH;
  result.checks.resolution = makeCheck(
    "resolution",
    `${expectedW}x${expectedH}`,
    `${videoInfo.width}x${videoInfo.height}`,
    resPassed,
    resPassed ? "info" : "error",
    resPassed ? "" : `Expected ${expectedW}x${expectedH}, got ${videoInfo.width}x${videoInfo.height}`
  );
  if (!resPassed) result.summary.errors++;

  // Frame rate
  const expectedFps = profile.frameRate.value;
  const measuredFps = parseFloat(videoInfo.frameRate);
  const fpsPassed = Math.abs(measuredFps - expectedFps) < 0.01;
  result.checks.frameRate = makeCheck(
    "frameRate",
    `${expectedFps} fps`,
    `${measuredFps.toFixed(2)} fps`,
    fpsPassed,
    fpsPassed ? "info" : "error",
    fpsPassed ? "" : `Expected ${expectedFps} fps, got ${measuredFps.toFixed(2)} fps`
  );
  if (!fpsPassed) result.summary.errors++;

  // Video codec
  const expectedVCodec = profile.videoCodec;
  const vCodecPassed = videoInfo.codec === expectedVCodec;
  result.checks.videoCodec = makeCheck(
    "videoCodec",
    expectedVCodec,
    videoInfo.codec,
    vCodecPassed,
    vCodecPassed ? "info" : "error",
    vCodecPassed ? "" : `Expected ${expectedVCodec}, got ${videoInfo.codec}`
  );
  if (!vCodecPassed) result.summary.errors++;

  // Pixel format
  const expectedPixFmt = profile.pixelFormat;
  const pixFmtPassed = videoInfo.pixFmt === expectedPixFmt;
  result.checks.pixelFormat = makeCheck(
    "pixelFormat",
    expectedPixFmt,
    videoInfo.pixFmt,
    pixFmtPassed,
    pixFmtPassed ? "info" : "error",
    pixFmtPassed ? "" : `Expected ${expectedPixFmt}, got ${videoInfo.pixFmt}`
  );
  if (!pixFmtPassed) result.summary.errors++;

  // Format/container - exact match on format_name components
  let formatInfo;
  try {
    formatInfo = await getFormatInfo(videoPath);
  } catch (e) {
    result.checks.container = makeCheck("container", profile.container, "failed", false, "error", e.message);
    result.summary.errors++;
    return finalizeResult(result);
  }

  const containerPassed = formatInfo.formatName.split(",").map(s => s.trim()).includes(profile.container);
  result.checks.container = makeCheck(
    "container",
    profile.container,
    formatInfo.formatName,
    containerPassed,
    containerPassed ? "info" : "error",
    containerPassed ? "" : `Expected container ${profile.container}, got ${formatInfo.formatName}`
  );
  if (!containerPassed) result.summary.errors++;

  // Duration
  const durationPassed = Math.abs(formatInfo.duration - expectedDurationSeconds) <= durationToleranceSeconds;
  result.checks.duration = makeCheck(
    "duration",
    `${expectedDurationSeconds}s ±${durationToleranceSeconds}s`,
    `${formatInfo.duration.toFixed(3)}s`,
    durationPassed,
    durationPassed ? "info" : "error",
    durationPassed ? "" : `Duration ${formatInfo.duration.toFixed(3)}s outside tolerance`
  );
  if (!durationPassed) result.summary.errors++;

  // Audio stream checks
  let audioInfo;
  try {
    audioInfo = await getAudioStreamInfo(videoPath);
  } catch (e) {
    result.checks.audioStream = makeCheck("audioStream", "readable", "failed", false, "error", e.message);
    result.summary.errors++;
    return finalizeResult(result);
  }

  // Audio codec
  const expectedACodec = profile.audioCodec;
  const aCodecPassed = audioInfo.codec === expectedACodec;
  result.checks.audioCodec = makeCheck(
    "audioCodec",
    expectedACodec,
    audioInfo.codec,
    aCodecPassed,
    aCodecPassed ? "info" : "error",
    aCodecPassed ? "" : `Expected ${expectedACodec}, got ${audioInfo.codec}`
  );
  if (!aCodecPassed) result.summary.errors++;

  // Audio channels
  const expectedChannels = profile.audio.channels;
  const channelsPassed = audioInfo.channels === expectedChannels;
  result.checks.audioChannels = makeCheck(
    "audioChannels",
    expectedChannels,
    audioInfo.channels,
    channelsPassed,
    channelsPassed ? "info" : "error",
    channelsPassed ? "" : `Expected ${expectedChannels} channels, got ${audioInfo.channels}`
  );
  if (!channelsPassed) result.summary.errors++;

  // Audio sample rate
  const expectedSampleRate = profile.audio.sampleRate.value;
  const actualSampleRate = Number(audioInfo.sampleRate);
  const sampleRatePassed = actualSampleRate === expectedSampleRate;
  result.checks.audioSampleRate = makeCheck(
    "audioSampleRate",
    `${expectedSampleRate} Hz`,
    `${actualSampleRate} Hz`,
    sampleRatePassed,
    sampleRatePassed ? "info" : "error",
    sampleRatePassed ? "" : `Expected ${expectedSampleRate} Hz, got ${actualSampleRate} Hz`
  );
  if (!sampleRatePassed) result.summary.errors++;

  // Loudness and true peak measurement
  const targetI = profile.audio.integratedLoudnessTarget.value;
  const tolerance = profile.audio.integratedLoudnessTarget.tolerance.value;
  const targetTP = profile.audio.truePeakLimit.value;
  // LRA target from delivery profile (default 11 if not specified)
  const targetLRA = profile.audio.loudnessRangeTarget?.value ?? 11;

  let loudnessData;
  try {
    loudnessData = await measureLoudness(videoPath, targetI, targetTP, targetLRA);
  } catch (e) {
    result.checks.integratedLoudness = makeCheck("integratedLoudness", `${targetI} LUFS ±${tolerance} LU`, "measurement failed", false, "error", e.message);
    result.checks.truePeak = makeCheck("truePeak", `≤${targetTP} dBTP`, "measurement failed", false, "error", e.message);
    result.summary.errors += 2;
    return finalizeResult(result);
  }

  // Integrated loudness
  const loudnessDiff = Math.abs(loudnessData.input_i - targetI);
  const loudnessPassed = loudnessDiff <= tolerance;
  result.checks.integratedLoudness = makeCheck(
    "integratedLoudness",
    `${targetI} LUFS ±${tolerance} LU`,
    `${loudnessData.input_i.toFixed(1)} LUFS`,
    loudnessPassed,
    loudnessPassed ? "info" : "error",
    loudnessPassed ? "" : `Loudness ${loudnessData.input_i.toFixed(1)} LUFS differs from target ${targetI} LUFS by ${loudnessDiff.toFixed(1)} LU (tolerance ${tolerance} LU)`
  );
  if (!loudnessPassed) result.summary.errors++;

  // True peak
  const tpPassed = loudnessData.input_tp <= targetTP;
  result.checks.truePeak = makeCheck(
    "truePeak",
    `≤${targetTP} dBTP`,
    `${loudnessData.input_tp.toFixed(1)} dBTP`,
    tpPassed,
    tpPassed ? "info" : "error",
    tpPassed ? "" : `True peak ${loudnessData.input_tp.toFixed(1)} dBTP exceeds limit ${targetTP} dBTP`
  );
  if (!tpPassed) result.summary.errors++;

  // Loudness range (informational only - not a pass/fail gate)
  const lraDiff = Math.abs(loudnessData.input_lra - targetLRA);
  result.checks.loudnessRange = makeCheck(
    "loudnessRange",
    `${targetLRA} LU (production default, reference: ${profile.audio.loudnessRangeTarget?.reference || "not specified"})`,
    `${loudnessData.input_lra.toFixed(1)} LU`,
    true, // LRA is informational, not a hard gate
    "info",
    `Loudness range ${loudnessData.input_lra.toFixed(1)} LU differs from production default ${targetLRA} LU by ${lraDiff.toFixed(1)} LU`
  );
  // Don't count LRA in errors

  return finalizeResult(result);
}

function finalizeResult(result) {
  result.passed = result.summary.errors === 0;
  return result;
}

/**
 * CLI entry point.
 * Usage: node validate-production.mjs <videoPath> <deliveryProfileId> <expectedDurationSeconds> [tolerance]
 */
async function main() {
  const args = process.argv.slice(2);
  if (args.length < 3) {
    console.error("Usage: node validate-production.mjs <videoPath> <deliveryProfileId> <expectedDurationSeconds> [durationToleranceSeconds]");
    process.exit(1);
  }

  const [videoPath, deliveryProfileId, expectedDurationSeconds, durationToleranceSeconds] = args;
  const result = await validateProduction({
    videoPath: resolve(videoPath),
    deliveryProfileId,
    expectedDurationSeconds: parseFloat(expectedDurationSeconds),
    durationToleranceSeconds: durationToleranceSeconds ? parseFloat(durationToleranceSeconds) : 0.5
  });

  console.log(JSON.stringify(result, null, 2));
  process.exit(result.passed ? 0 : 1);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch(e => {
    console.error(e);
    process.exit(1);
  });
}