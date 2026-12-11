/**
 * VisualSkills CLI — EditorialPlan operations.
 *
 * Implements EditorialPlan 1.0 schema from docs/ARCHITECTURE.md §15:
 * - createEditorialPlan: creates editorial-plan.json from structured input
 * - loadEditorialPlan: reads and validates existing editorial plan
 * - saveEditorialPlan: atomic write with validation
 * - validateEditorialPlan: validates plan structure and invariants
 *
 * Invariants enforced:
 * - Schema version 1.0
 * - Required fields present
 * - Enum values valid per vocabulary
 * - Cross-reference integrity with MediaIndex and AudioAnalysis
 * - Coverage checks derived from actual records, not asserted
 * - Deterministic serialization (sorted keys, stable ordering)
 *
 * @module scripts/cli/editorial
 */

import { readJSON, writeJSON, validateContainment } from "./utils/paths.mjs";
import { resolve, join } from "node:path";
import { ERROR_CODES } from "./utils/errors.mjs";
import {
  EDITORIAL_PLAN_SCHEMA_VERSION,
  validateEditorialPlan,
  validateEditorialPlanAgainstMediaIndex,
  validateEditorialPlanAgainstAudioAnalysis,
  loadEditorialPlan,
  saveEditorialPlan
} from "../editorial/validate-editorial.mjs";
import { assembleEditorialPlan } from "../editorial/intelligence.mjs";
import { validateBrief } from "./brief.mjs";
import { validateClaimsRegister } from "./claims.mjs";
import { getGenreProfile, validateGenreProfile } from "../genre/registry.mjs";

export { EDITORIAL_PLAN_SCHEMA_VERSION, validateEditorialPlan, validateEditorialPlanAgainstMediaIndex, validateEditorialPlanAgainstAudioAnalysis, loadEditorialPlan, saveEditorialPlan } from "../editorial/validate-editorial.mjs";
export { assembleEditorialPlan } from "../editorial/intelligence.mjs";

/**
 * Creates a new editorial plan from structured input (full EditorialPlan object).
 * @param {object} input - Structured input matching EditorialPlan shape
 * @param {string} planPath - Absolute plan path
 * @param {boolean} dryRun - If true, skip actual write
 * @returns {Promise<object>} Created editorial plan object
 */
export async function createEditorialPlan(input, planPath, dryRun = false) {
  // Validate input before writing
  const validated = validateEditorialPlan(input, planPath);
  if (!validated.valid) {
    const err = new Error(`Invalid EditorialPlan: ${validated.errors.join("; ")}`);
    err.code = ERROR_CODES.INVALID_ARGUMENT;
    err.details = { planPath, errors: validated.errors };
    throw err;
  }

  await writeJSON(planPath, input, { dryRun });

  return input;
}

/**
 * Creates an editorial plan by assembling from input artifacts (brief, claims, mediaIndex, audioAnalysis, transcript).
 * This is the primary Phase 3 entry point for editorial intelligence.
 * @param {object} options - Assembly options
 * @param {string} options.briefPath - Path to intake.json
 * @param {string} options.claimsPath - Path to claims-register.json
 * @param {string} options.mediaIndexPath - Path to media-index.json
 * @param {string} options.audioAnalysisPath - Path to audio-analysis.json
 * @param {string} [options.transcriptPath] - Path to transcript.json (optional)
 * @param {string} options.planPath - Output path for editorial-plan.json
 * @param {object} [options.config] - Project config for frameRate, duration, seed
 * @param {boolean} dryRun - If true, skip actual write
 * @returns {Promise<object>} Created editorial plan object
 */
function invalidInput(message, details = {}) {
  const err = new Error(message);
  err.code = ERROR_CODES.INVALID_ARGUMENT;
  err.details = details;
  return err;
}

export async function createEditorialPlanFromArtifacts(options, dryRun = false) {
  const { briefPath, claimsPath, mediaIndexPath, audioAnalysisPath, transcriptPath, planPath, config, genreId, durationSeconds, frameRate, projectRoot } = options;

  if (!genreId) {
    throw invalidInput("--genre-id is required for editorial create (artifact mode): genre-driven planning is mandatory; no silent genre default exists");
  }

  // Load all input artifacts
  const brief = await readJSON(briefPath);
  const claims = await readJSON(claimsPath);
  const mediaIndex = await readJSON(mediaIndexPath);
  const audioAnalysis = await readJSON(audioAnalysisPath);
  const transcript = transcriptPath ? await readJSON(transcriptPath) : null;

  // Validate every input with its production validator BEFORE assembly.
  // validateBrief / validateClaimsRegister throw coded errors on failure.
  validateBrief(brief, briefPath);
  validateClaimsRegister(claims, claimsPath);

  const { validateMediaIndex } = await import("../analyze/probe.mjs");
  const mediaIndexValidation = validateMediaIndex(mediaIndex);
  if (!mediaIndexValidation.valid) {
    throw invalidInput(`Invalid MediaIndex: ${mediaIndexValidation.errors.join("; ")}`, { errors: mediaIndexValidation.errors });
  }

  const { loadAudioAnalysis, validateAudioAnalysis } = await import("../analyze/audio.mjs");
  const audioValidation = validateAudioAnalysis(audioAnalysis);
  if (!audioValidation.valid) {
    throw invalidInput(`Invalid AudioAnalysis: ${audioValidation.errors.join("; ")}`, { errors: audioValidation.errors });
  }

  // Audio ↔ media identity join: the analysis must describe an asset that
  // exists in this MediaIndex, with matching SHA-256 when both are known.
  // Timing from an unrelated analysis is never used silently.
  const audioSource = audioAnalysis.source || {};
  const mediaSource = (mediaIndex.sources || []).find(s => s.assetId === audioSource.assetId);
  if (!audioSource.assetId || !mediaSource) {
    throw invalidInput(
      `AudioAnalysis source asset "${audioSource.assetId}" is not present in MediaIndex sources ` +
      `[${(mediaIndex.sources || []).map(s => s.assetId).join(", ")}]; refusing cross-asset timing. ` +
      `Run analyze audio against this MediaIndex asset.`
    );
  }
  if (audioSource.sha256 && mediaSource.sha256 && audioSource.sha256 !== mediaSource.sha256) {
    throw invalidInput(
      `AudioAnalysis source sha256 (${audioSource.sha256}) does not match MediaIndex source sha256 ` +
      `(${mediaSource.sha256}) for asset "${audioSource.assetId}"; refusing mismatched timing evidence.`
    );
  }

  // Genre: load only registered taxonomy profiles (hardened loader) and
  // validate vocabulary conformance before assembly.
  const genreProfile = await getGenreProfile(genreId);
  const genreValidation = validateGenreProfile(genreProfile);
  if (!genreValidation.valid) {
    throw invalidInput(
      `Genre profile ${genreId} failed validation: ${genreValidation.errors.join("; ")}`,
      { genreId, errors: genreValidation.errors }
    );
  }

  // Provenance awareness for accurate rights snapshots: asset IDs present
  // in the project's asset-provenance.json (existence only — QA is the
  // authority on evidence quality).
  let provenanceAssetIds = null;
  if (projectRoot) {
    try {
      const provDoc = await readJSON(join(projectRoot, "asset-provenance.json"));
      if (Array.isArray(provDoc.assets)) {
        provenanceAssetIds = provDoc.assets.map(a => a.assetId).filter(Boolean);
      }
    } catch { provenanceAssetIds = null; }
  }

  // Assemble editorial plan using intelligence module (genre-driven).
  const plan = await assembleEditorialPlan(
    { brief, claims, mediaIndex, audioAnalysis, transcript },
    {
      seed: config?.seed || "default-seed",
      projectId: config?.projectId || "project-001",
      // Resolve provenance BEFORE defaulting the value (D7): a CLI-defaulted
      // 30fps must be labelled assumed, never explicit.
      frameRate: frameRate || config?.frameRate || 30,
      frameRateSource: frameRate ? "explicit --frame-rate" : (config?.frameRate ? "explicit config.frameRate" : "assumed-default-30"),
      durationSeconds,
      genreId,
      genreProfile,
      projectRoot,
      provenanceAssetIds
    }
  );

  // Full gate before writing: structural + cross-reference validation,
  // identical to editorial resolve. Invalid assemblies are never written.
  const validated = validateEditorialPlan(plan, planPath);
  const mediaCross = validateEditorialPlanAgainstMediaIndex(plan, mediaIndex);
  const audioCross = validateEditorialPlanAgainstAudioAnalysis(plan, audioAnalysis);
  const allErrors = [
    ...(validated.valid ? [] : validated.errors),
    ...(mediaCross.valid ? [] : mediaCross.errors),
    ...(audioCross.valid ? [] : audioCross.errors)
  ];
  if (allErrors.length > 0) {
    throw invalidInput(`Assembled EditorialPlan failed validation: ${allErrors.join("; ")}`, { errors: allErrors });
  }

  await writeJSON(planPath, plan, { dryRun });

  return plan;
}

/**
 * Validates an existing editorial plan, optionally against MediaIndex and AudioAnalysis.
 * @param {string} planPath - Path to editorial-plan.json
 * @param {object} options - Validation options
 * @param {string} [options.mediaIndexPath] - Path to MediaIndex for cross-reference validation
 * @param {string} [options.audioAnalysisPath] - Path to AudioAnalysis for anchor validation
 * @returns {Promise<{valid: boolean, errors: string[], plan: object}>}
 */
export async function validateEditorialPlanFull(planPath, options = {}) {
  const plan = await loadEditorialPlan(planPath);
  let allErrors = [];

  if (options.mediaIndexPath) {
    const { loadMediaIndex } = await import("../analyze/probe.mjs");
    const mediaIndex = await loadMediaIndex(options.mediaIndexPath);
    const crossValidation = validateEditorialPlanAgainstMediaIndex(plan, mediaIndex);
    if (!crossValidation.valid) {
      allErrors.push(...crossValidation.errors);
    }
  }

  if (options.audioAnalysisPath) {
    const { loadAudioAnalysis } = await import("../analyze/audio.mjs");
    const audioAnalysis = await loadAudioAnalysis(options.audioAnalysisPath);
    const crossValidation = validateEditorialPlanAgainstAudioAnalysis(plan, audioAnalysis);
    if (!crossValidation.valid) {
      allErrors.push(...crossValidation.errors);
    }
  }

  return {
    valid: allErrors.length === 0,
    errors: allErrors,
    plan
  };
}