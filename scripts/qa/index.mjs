/**
 * VisualSkills QA runner — aggregates all validators.
 *
 * Runs validate-production, validate-rights, validate-claims, validate-sync
 * and produces a unified QA report.
 *
 * @module scripts/qa/index
 */

import { readFile } from "node:fs/promises";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { validateProduction } from "./validate-production.mjs";
import { validateRights } from "./validate-rights.mjs";
import { validateClaims } from "./validate-claims.mjs";
import { validateSync } from "./validate-sync.mjs";
import { fileSha256 } from "./utils/ffmpeg.mjs";

export const QA_RUNNER_VERSION = "1.0";

/**
 * Resolve a path relative to a base directory.
 * @param {string} baseDir - Base directory (absolute)
 * @param {string} relativePath - Path that may be relative or absolute
 * @returns {string} Absolute path
 */
function resolveFromBase(baseDir, relativePath) {
  if (relativePath.startsWith("/") || relativePath.match(/^[A-Za-z]:/)) {
    return resolve(relativePath);
  }
  return resolve(baseDir, relativePath);
}

/**
 * Run all QA validators.
 * @param {Object} options
 * @param {string} options.videoPath - Rendered video file
 * @param {string} options.deliveryProfileId - Delivery profile ID
 * @param {number} options.expectedDurationSeconds - Expected duration
 * @param {number} [options.durationToleranceSeconds=0.5]
 * @param {string} options.productionSpecPath - Production spec
 * @param {string} options.audioCataloguePath - Rights-evaluated audio catalogue
 * @param {string} options.visualProvenancePath - Visual asset provenance
 * @param {string[]} options.requiredPermittedUses - Required uses for rights
 * @param {string[]} [options.allowedSelectionStatuses=["approved"]] - Audio selection statuses
 * @param {"preview"|"final"} options.deliveryMode - Delivery mode
 * @param {boolean} [options.developmentOverride=false]
 * @param {string} options.claimRegistryPath - Claim registry
 * @param {string} options.storyboardPath - Storyboard
 * @param {boolean} [options.allowSampleClaims=false] - Allow sample claims
 * @param {boolean} [options.requireSampleProjectConfirmation=false]
 * @param {Object} [options._resolvedPaths] - Internal: pre-resolved paths (for testing)
 * @returns {Promise<Object>} Aggregated QA result
 */
export async function runQA({
  videoPath,
  deliveryProfileId,
  expectedDurationSeconds,
  durationToleranceSeconds = 0.5,
  productionSpecPath,
  audioCataloguePath,
  visualProvenancePath,
  requiredPermittedUses,
  allowedSelectionStatuses = ["approved"],
  deliveryMode,
  developmentOverride = false,
  productionContext,
  renderedSyncEvidence,
  claimRegistryPath,
  storyboardPath,
  allowSampleClaims = false,
  requireSampleProjectConfirmation = false,
  trustedSampleRegistryPath,
  _resolvedPaths = null
}) {
  const results = {
    schemaVersion: QA_RUNNER_VERSION,
    timestamp: new Date().toISOString(),
    videoPath: _resolvedPaths?.videoPath || videoPath,
    deliveryProfileId,
    deliveryMode,
    passed: false,
    validators: {}
  };

  // 1. Production delivery validation
  try {
    results.validators.production = await validateProduction({
      videoPath: _resolvedPaths?.videoPath || videoPath,
      deliveryProfileId,
      expectedDurationSeconds,
      durationToleranceSeconds
    });
  } catch (e) {
    results.validators.production = {
      schemaVersion: "1.0",
      passed: false,
      error: e.message,
      summary: { errors: 1, warnings: 0 }
    };
  }

  // 2. Rights validation
  try {
    results.validators.rights = await validateRights({
      productionSpecPath: _resolvedPaths?.productionSpecPath || productionSpecPath,
      audioCataloguePath: _resolvedPaths?.audioCataloguePath || audioCataloguePath,
      visualProvenancePath: _resolvedPaths?.visualProvenancePath || visualProvenancePath,
      requiredPermittedUses,
      allowedSelectionStatuses,
      deliveryMode,
      developmentOverride,
      productionContext
    });
  } catch (e) {
    results.validators.rights = {
      schemaVersion: "1.0",
      passed: false,
      error: e.message,
      summary: { audio: { total: 0, passed: 0, failed: 0 }, visual: { total: 0, passed: 0, failed: 0 } }
    };
  }

  // 3. Claims validation
  // In final delivery mode, sample claims are NEVER permitted regardless of config
  const effectiveAllowSampleClaims = deliveryMode === "final" ? false : allowSampleClaims;
  try {
    results.validators.claims = await validateClaims({
      claimRegistryPath: _resolvedPaths?.claimRegistryPath || claimRegistryPath,
      productionSpecPath: _resolvedPaths?.productionSpecPath || productionSpecPath,
      allowSampleClaims: effectiveAllowSampleClaims,
      requireSampleProjectConfirmation,
      trustedSampleRegistryPath: _resolvedPaths?.trustedSampleRegistryPath ?? trustedSampleRegistryPath
    });
  } catch (e) {
    results.validators.claims = {
      schemaVersion: "1.0",
      passed: false,
      error: e.message,
      summary: { claims: { total: 0, verified: 0, unverified: 0 }, evidence: { total: 0, reviewed: 0, unreviewed: 0 } }
    };
  }

  // 4. Sync validation
  try {
    let expectedRenderSha256 = null;
    try {
      expectedRenderSha256 = await fileSha256(_resolvedPaths?.videoPath || videoPath);
    } catch {
      expectedRenderSha256 = null; // final mode fails closed in validateSync
    }
    results.validators.sync = await validateSync({
      storyboardPath: _resolvedPaths?.storyboardPath || storyboardPath,
      productionSpecPath: _resolvedPaths?.productionSpecPath || productionSpecPath,
      audioCataloguePath: _resolvedPaths?.audioCataloguePath || audioCataloguePath,
      visualProvenancePath: _resolvedPaths?.visualProvenancePath || visualProvenancePath,
      videoDurationSeconds: expectedDurationSeconds,
      deliveryMode,
      renderedSyncEvidence: renderedSyncEvidence ?? null,
      expectedRenderSha256
    });
  } catch (e) {
    results.validators.sync = {
      schemaVersion: "1.0",
      passed: false,
      error: e.message,
      summary: { errors: 1, warnings: 0 }
    };
  }

  // Aggregate pass/fail
  results.passed = Object.values(results.validators).every(v => v.passed === true);

  return results;
}

/**
 * CLI entry point.
 * Expects a JSON config file with all options.
 * Usage: node index.mjs <config.json>
 */
async function main() {
  const args = process.argv.slice(2);
  if (args.length < 1) {
    console.error("Usage: node index.mjs <config.json>");
    process.exit(1);
  }

  const configPath = resolve(args[0]);
  const configDir = dirname(configPath);
  const config = JSON.parse(await readFile(configPath, "utf8"));

  // Resolve all file paths relative to the config file's directory
  const resolvedPaths = {
    videoPath: resolveFromBase(configDir, config.videoPath),
    productionSpecPath: resolveFromBase(configDir, config.productionSpecPath),
    audioCataloguePath: resolveFromBase(configDir, config.audioCataloguePath),
    visualProvenancePath: resolveFromBase(configDir, config.visualProvenancePath),
    claimRegistryPath: resolveFromBase(configDir, config.claimRegistryPath),
    storyboardPath: resolveFromBase(configDir, config.storyboardPath),
    trustedSampleRegistryPath: config.trustedSampleRegistryPath
      ? resolveFromBase(configDir, config.trustedSampleRegistryPath)
      : null
  };

  const result = await runQA({
    ...config,
    _resolvedPaths: resolvedPaths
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