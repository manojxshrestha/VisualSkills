/**
 * VisualSkills Audio Analysis — Node.js wrapper for Python audio analysis.
 *
 * Analyzes audio tracks from media files using librosa via Python subprocess.
 * Produces deterministic AudioAnalysis JSON with stable an- IDs.
 *
 * @module scripts/analyze/audio
 */

import { resolve, relative } from "node:path";
import { readFile, writeFile, mkdir, rm } from "node:fs/promises";
import { createHash } from "node:crypto";
import { spawn } from "node:child_process";

export const AUDIO_ANALYSIS_VERSION = "1.0";
export const AUDIO_ANALYSIS_SCHEMA_VERSION = "1.0";

/**
 * Find Python executable in the VisualSkills virtual environment.
 * @param {string} projectRoot - Project root directory (unused, kept for compatibility)
 * @returns {string} Path to Python executable
 */
function getPythonPath(projectRoot) {
  // Find venv relative to this script's location (VisualSkills/scripts/analyze/)
  const scriptDir = new URL(".", import.meta.url).pathname;
  const visualskillsRoot = resolve(scriptDir, "..", "..");
  const venvPath = resolve(visualskillsRoot, ".venv", "bin", "python");
  return venvPath;
}

/**
 * Find the audio.py script path.
 * @param {string} projectRoot - Project root directory (unused, kept for compatibility)
 * @returns {string} Path to audio.py
 */
function getAudioScriptPath(projectRoot) {
  // Find audio.py relative to this script's location (VisualSkills/scripts/analyze/)
  const scriptDir = new URL(".", import.meta.url).pathname;
  const visualskillsRoot = resolve(scriptDir, "..", "..");
  return resolve(visualskillsRoot, "scripts", "analyze", "audio.py");
}

/**
 * Run Python audio analysis script.
 * @param {string} pythonPath - Path to Python executable
 * @param {string} scriptPath - Path to audio.py
 * @param {object} args - Arguments to pass to script
 * @returns {Promise<object>} Parsed JSON result
 */
function runPythonAudioAnalysis(pythonPath, scriptPath, args) {
  return new Promise((resolve, reject) => {
    const proc = spawn(pythonPath, [scriptPath, ...args], {
      stdio: ["ignore", "pipe", "pipe"]
    });

    let stdout = "";
    let stderr = "";

    proc.stdout.on("data", (data) => {
      stdout += data.toString();
    });

    proc.stderr.on("data", (data) => {
      stderr += data.toString();
    });

    proc.on("close", (code) => {
      if (code !== 0) {
        reject(new Error(`Python audio analysis failed (exit ${code}): ${stderr}`));
        return;
      }

      try {
        const result = JSON.parse(stdout.trim());
        resolve(result);
      } catch (e) {
        reject(new Error(`Failed to parse Python output: ${stdout}`));
      }
    });

    proc.on("error", (e) => {
      reject(new Error(`Failed to spawn Python process: ${e.message}`));
    });
  });
}

/**
 * Analyze audio for a single asset in a MediaIndex.
 * @param {string} mediaIndexPath - Path to MediaIndex JSON
 * @param {string} assetId - Asset ID to analyze (e.g., "src-01")
 * @param {string} projectRoot - Project root directory
 * @param {object} options - Analysis options
 * @returns {Promise<object>} AudioAnalysis result
 */
export async function analyzeAudio(mediaIndexPath, assetId, projectRoot, options = {}) {
  const { dryRun = false } = options;
  
  // Resolve paths
  const absoluteMediaIndexPath = resolve(mediaIndexPath);
  const pythonPath = getPythonPath(projectRoot);
  const scriptPath = getAudioScriptPath(projectRoot);
  
  // Build arguments
  const args = [
    "--input", absoluteMediaIndexPath,
    "--asset-id", assetId,
    "--project-root", projectRoot
  ];
  
  if (dryRun) {
    args.push("--dry-run");
  } else {
    // We need an output path for non-dry-run
    if (!options.outputPath) {
      throw new Error("outputPath required for non-dry-run analysis");
    }
    args.push("--output", resolve(options.outputPath));
  }
  
  if (options.configPath) {
    args.push("--config", resolve(options.configPath));
  }
  
  const result = await runPythonAudioAnalysis(pythonPath, scriptPath, args);
  
  if (!result.success) {
    throw new Error(result.error || "Audio analysis failed");
  }
  
  return result;
}

/**
 * Analyze audio for all readable assets with audio in a MediaIndex.
 * @param {string} mediaIndexPath - Path to MediaIndex JSON
 * @param {string} projectRoot - Project root directory
 * @param {object} options - Analysis options
 * @returns {Promise<Array<object>>} Array of AudioAnalysis results
 */
export async function analyzeAllAudio(mediaIndexPath, projectRoot, options = {}) {
  // Load MediaIndex
  const { loadMediaIndex } = await import("./probe.mjs");
  const mediaIndex = await loadMediaIndex(mediaIndexPath);
  
  const results = [];
  
  for (const source of mediaIndex.sources) {
    if (!source.readable) continue;
    if (!source.hasAudio) continue;
    
    try {
      const outputPath = options.outputDir 
        ? resolve(options.outputDir, `audio-analysis-${source.assetId}.json`)
        : null;
      
      const result = await analyzeAudio(mediaIndexPath, source.assetId, projectRoot, {
        ...options,
        outputPath
      });
      
      results.push(result);
    } catch (e) {
      console.warn(`Warning: Audio analysis failed for ${source.assetId}: ${e.message}`);
    }
  }
  
  return results;
}

/**
 * Validate an AudioAnalysis object against schema requirements.
 * @param {object} audioAnalysis - AudioAnalysis to validate
 * @returns {{valid: boolean, errors: string[]}}
 */
export function validateAudioAnalysis(audioAnalysis) {
  const errors = [];
  
  if (!audioAnalysis) {
    errors.push("AudioAnalysis is null or undefined");
    return { valid: false, errors };
  }
  
  // Schema version
  if (audioAnalysis.audioAnalysisSchemaVersion !== AUDIO_ANALYSIS_SCHEMA_VERSION) {
    errors.push(`Invalid audioAnalysisSchemaVersion: expected "${AUDIO_ANALYSIS_SCHEMA_VERSION}", got "${audioAnalysis.audioAnalysisSchemaVersion}"`);
  }
  
  // analysisId format
  if (!audioAnalysis.analysisId || !audioAnalysis.analysisId.startsWith("an-")) {
    errors.push("analysisId must start with 'an-'");
  }
  
  // Source
  const source = audioAnalysis.source;
  if (!source) {
    errors.push("Missing source");
  } else {
    if (!source.assetId) {
      errors.push("source: missing assetId");
    }
    if (!source.sha256 || !source.sha256.startsWith("sha256:")) {
      errors.push("source: invalid sha256");
    }
  }
  
  // Payload
  const payload = audioAnalysis.payload;
  if (!payload) {
    errors.push("Missing payload");
  } else {
    // Required payload fields
    const required = [
      "duration", "sampleRate", "tempo", "beats", "downbeats", 
      "sections", "onsets", "spectral", "energyCurve", 
      "dialogueIntervals", "silenceIntervals", "events", "musicalKey"
    ];
    for (const field of required) {
      if (!(field in payload)) {
        errors.push(`payload: missing ${field}`);
      }
    }
    
    // Tempo validation
    if ("tempo" in payload) {
      const tempo = payload.tempo;
      if (typeof tempo.value !== "number" || tempo.value <= 0) {
        errors.push("tempo.value must be positive number");
      }
      if (tempo.confidence !== null && (typeof tempo.confidence !== "number" || tempo.confidence < 0 || tempo.confidence > 1)) {
        errors.push("tempo.confidence must be in [0, 1] or null");
      }
      if (!tempo.confidenceSource) {
        errors.push("tempo.confidenceSource required");
      }
      if (!tempo.method) {
        errors.push("tempo.method required");
      }
      if (!tempo.stability) {
        errors.push("tempo.stability required");
      }
    }
    
    // Beats validation
    if (Array.isArray(payload.beats)) {
      for (let i = 0; i < payload.beats.length; i++) {
        const beat = payload.beats[i];
        if (typeof beat.t !== "number" || beat.t < 0) {
          errors.push(`beats[${i}].t must be >= 0`);
        }
        if (beat.confidence !== null && (typeof beat.confidence !== "number" || beat.confidence < 0 || beat.confidence > 1)) {
          errors.push(`beats[${i}].confidence must be in [0, 1] or null`);
        }
      }
    }
    
    // Sections validation
    if (Array.isArray(payload.sections)) {
      for (let i = 0; i < payload.sections.length; i++) {
        const sec = payload.sections[i];
        if (typeof sec.start !== "number" || sec.start < 0) {
          errors.push(`sections[${i}].start must be >= 0`);
        }
        if (typeof sec.end !== "number" || sec.end <= sec.start) {
          errors.push(`sections[${i}].end must be > start`);
        }
      }
    }
    
    // Onsets validation
    if (Array.isArray(payload.onsets)) {
      for (let i = 0; i < payload.onsets.length; i++) {
        const onset = payload.onsets[i];
        if (typeof onset.t !== "number" || onset.t < 0) {
          errors.push(`onsets[${i}].t must be >= 0`);
        }
        if (typeof onset.strength !== "number") {
          errors.push(`onsets[${i}].strength required`);
        }
      }
    }
    
    // Musical key validation
    if ("musicalKey" in payload) {
      const mk = payload.musicalKey;
      if (!mk.key) {
        errors.push("musicalKey.key required");
      }
      if (!mk.mode) {
        errors.push("musicalKey.mode required");
      }
      if (mk.confidence !== null && (typeof mk.confidence !== "number" || mk.confidence < 0 || mk.confidence > 1)) {
        errors.push("musicalKey.confidence must be in [0, 1] or null");
      }
    }
  }
  
  // Payload SHA256
  if (!audioAnalysis.payloadSha256 || !audioAnalysis.payloadSha256.startsWith("sha256:")) {
    errors.push("Invalid payloadSha256");
  }
  
  // Config
  if (!audioAnalysis.config) {
    errors.push("Missing config");
  }
  
  // Execution
  const execution = audioAnalysis.execution;
  if (!execution) {
    errors.push("Missing execution");
  } else {
    const requiredExec = ["analyzedAt", "host", "tool", "toolVersion", "pythonVersion"];
    for (const field of requiredExec) {
      if (!(field in execution)) {
        errors.push(`execution: missing ${field}`);
      }
    }
  }
  
  return { valid: errors.length === 0, errors };
}

/**
 * Save AudioAnalysis to file with atomic write.
 * @param {object} audioAnalysis - AudioAnalysis object
 * @param {string} outputPath - Output file path
 * @returns {Promise<void>}
 */
export async function saveAudioAnalysis(audioAnalysis, outputPath) {
  const { validateAudioAnalysis } = await import("./audio.mjs");
  const validation = validateAudioAnalysis(audioAnalysis);
  if (!validation.valid) {
    throw new Error(`Invalid AudioAnalysis: ${validation.errors.join("; ")}`);
  }

  const content = JSON.stringify(audioAnalysis, null, 2);
  const tempPath = outputPath + ".tmp";
  await writeFile(tempPath, content, "utf8");
  await import("node:fs/promises").then(fs => fs.rename(tempPath, outputPath));
}

/**
 * Load AudioAnalysis from file.
 * @param {string} filePath - Path to AudioAnalysis file
 * @returns {Promise<object>} AudioAnalysis object
 */
export async function loadAudioAnalysis(filePath) {
  const { readJSON } = await import("../cli/utils/paths.mjs");
  return readJSON(filePath);
}

/**
 * Generate a deterministic analysisId for a given source and parameters.
 * @param {string} sourceSha256 - Source file SHA256
 * @param {string} toolVersion - Tool version string
 * @param {object} params - Analysis parameters
 * @param {string} payloadSha256 - Payload SHA256
 * @returns {string} analysisId (an- prefix)
 */
export function generateAnalysisId(sourceSha256, toolVersion, params, payloadSha256) {
  const content = `${sourceSha256}${toolVersion}${JSON.stringify(params, null, 0)}${payloadSha256}`;
  const hash = createHash("sha256").update(content).digest("hex").slice(0, 16);
  return `an-${hash}`;
}