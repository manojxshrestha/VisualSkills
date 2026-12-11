/**
 * VisualSkills FFmpeg/FFprobe invocation utilities.
 *
 * Provides standardized commands for video/audio analysis.
 * Does not modify input files — measurement only.
 *
 * @module scripts/qa/utils/ffmpeg
 */

import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";

export const FFMPEG_UTILS_VERSION = "1.0";

export const DEFAULT_TIMEOUT_MS = 30000;

/**
 * Run a command with timeout and capture stdout/stderr.
 * @param {string} command
 * @param {string[]} args
 * @param {Object} options
 * @returns {Promise<{ stdout: string, stderr: string, exitCode: number }>}
 */
export function runCommand(command, args, { timeout = DEFAULT_TIMEOUT_MS } = {}) {
  return new Promise((resolve, reject) => {
    let stdout = "";
    let stderr = "";
    let killed = false;

    const child = spawn(command, args, { stdio: ["ignore", "pipe", "pipe"] });

    const timer = setTimeout(() => {
      killed = true;
      child.kill("SIGKILL");
      reject(new Error(`Command timed out after ${timeout}ms: ${command} ${args.join(" ")}`));
    }, timeout);

    child.stdout.on("data", (data) => { stdout += data.toString(); });
    child.stderr.on("data", (data) => { stderr += data.toString(); });

    child.on("error", (err) => {
      clearTimeout(timer);
      if (err.code === "ENOENT") {
        reject(new Error(`Command not found: ${command}. Is FFmpeg installed and in PATH?`));
      } else {
        reject(err);
      }
    });

    child.on("close", (code) => {
      clearTimeout(timer);
      if (killed) return;
      resolve({ stdout, stderr, exitCode: code ?? 0 });
    });
  });
}

/**
 * Check if FFmpeg and FFprobe are available.
 * @returns {Promise<{ ffmpeg: boolean, ffprobe: boolean, ffmpegVersion?: string, ffprobeVersion?: string }>}
 */
export async function checkFFmpegAvailability() {
  const result = { ffmpeg: false, ffprobe: false, ffmpegVersion: null, ffprobeVersion: null };

  try {
    const { stdout } = await runCommand("ffmpeg", ["-version"], { timeout: 5000 });
    result.ffmpeg = true;
    const match = stdout.match(/ffmpeg version ([\d.]+)/);
    if (match) result.ffmpegVersion = match[1];
  } catch {}

  try {
    const { stdout } = await runCommand("ffprobe", ["-version"], { timeout: 5000 });
    result.ffprobe = true;
    const match = stdout.match(/ffprobe version ([\d.]+)/);
    if (match) result.ffprobeVersion = match[1];
  } catch {}

  return result;
}

/**
 * Get video stream info via FFprobe.
 * @param {string} videoPath
 * @returns {Promise<{ width: number, height: number, frameRate: string, codec: string, pixFmt: string }>}
 */
export async function getVideoStreamInfo(videoPath) {
  const { stdout, stderr, exitCode } = await runCommand("ffprobe", [
    "-v", "error",
    "-select_streams", "v:0",
    "-show_entries", "stream=width,height,r_frame_rate,codec_name,pix_fmt",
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

  return {
    width: s.width,
    height: s.height,
    frameRate: frameRate.toFixed(2),
    codec: s.codec_name,
    pixFmt: s.pix_fmt
  };
}

/**
 * Get audio stream info via FFprobe.
 * @param {string} videoPath
 * @returns {Promise<{ codec: string, channels: number, sampleRate: number }>}
 */
export async function getAudioStreamInfo(videoPath) {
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
export async function getFormatInfo(videoPath) {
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
 * Parse loudnorm JSON output from stderr.
 * Handles defensive parsing for -inf, inf, NaN, missing fields.
 * @param {string} stderr
 * @returns {Promise<{ input_i: number, input_tp: number, input_lra: number, input_thresh: number, target_offset: number }>}
 */
export function parseLoudnormOutput(stderr) {
  // loudnorm prints JSON on a single line at info level
  const jsonMatch = stderr.match(/\{[\s\S]*\}/);
  if (!jsonMatch) {
    throw new Error("loudnorm JSON output not found in stderr");
  }

  let data;
  try {
    data = JSON.parse(jsonMatch[0]);
  } catch (e) {
    throw new Error(`loudnorm output is not valid JSON: ${e.message}`);
  }

  const required = ["input_i", "input_tp", "input_lra"];
  for (const key of required) {
    if (data[key] === undefined || data[key] === null) {
      throw new Error(`loudnorm missing required field: ${key}`);
    }
    const val = Number(data[key]);
    if (!Number.isFinite(val)) {
      throw new Error(`loudnorm field ${key} is non-finite: ${data[key]}`);
    }
    data[key] = val;
  }

  // Optional fields
  data.input_thresh = Number(data.input_thresh) || 0;
  data.target_offset = Number(data.target_offset) || 0;

  return {
    input_i: data.input_i,
    input_tp: data.input_tp,
    input_lra: data.input_lra,
    input_thresh: data.input_thresh,
    target_offset: data.target_offset
  };
}

/**
 * Measure integrated loudness, true peak, and loudness range using loudnorm (measurement only).
 * Does NOT normalize or modify the file.
 * @param {string} videoPath
 * @param {number} targetI - Target integrated loudness (LUFS) from delivery profile
 * @param {number} targetTP - Target true peak (dBTP) from delivery profile
 * @param {number} lra - Loudness range target (default 11 per EBU R128 production default)
 * @returns {Promise<{ input_i: number, input_tp: number, input_lra: number, input_thresh: number, target_offset: number }>}
 */
export async function measureLoudness(videoPath, targetI, targetTP, lra = 11) {
  const { stderr, exitCode } = await runCommand("ffmpeg", [
    "-hide_banner",
    "-nostats",
    "-loglevel", "info",
    "-i", videoPath,
    "-af", `loudnorm=I=${targetI}:TP=${targetTP}:LRA=${lra}:print_format=json`,
    "-f", "null", "-"
  ]);

  if (exitCode !== 0) {
    throw new Error(`ffmpeg loudnorm measurement failed (exit ${exitCode}): ${stderr}`);
  }

  return parseLoudnormOutput(stderr);
}

/**
 * Compute SHA-256 hash of a file.
 * @param {string} filePath
 * @returns {Promise<string>}
 */
export async function fileSha256(filePath) {
  const data = await readFile(filePath);
  return createHash("sha256").update(data).digest("hex");
}