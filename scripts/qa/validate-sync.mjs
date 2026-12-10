/**
 * VisualSkills storyboard/specification sync validator.
 *
 * Validates timing consistency between storyboard, production spec,
 * and asset references. Does NOT verify actual A/V sync in rendered media.
 *
 * @module scripts/qa/validate-sync
 */

import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import {
  sceneAbsoluteRange,
  shotAbsoluteRange,
  validateMusicCue,
  validateMusicCueOverlap,
  validateCoverage,
  validateCaptionBounds,
  validateSfxAnchor
} from "./utils/timing.mjs";

export const VALIDATE_SYNC_VERSION = "1.0";

/** Supported input schemaVersion for storyboard and production-spec documents. */
export const SYNC_INPUT_SCHEMA_VERSION = "1.0";

/**
 * Validate sync between storyboard and production spec.
 * @param {Object} options
 * @param {string} options.storyboardPath - Absolute path to storyboard.json
 * @param {string} options.productionSpecPath - Absolute path to production-spec.json
 * @param {string} [options.audioCataloguePath] - Optional: verify audio asset refs
 * @param {string} [options.visualProvenancePath] - Optional: verify visual asset refs
 * @param {number} options.videoDurationSeconds - Total video duration
 * @returns {Promise<Object>} Validation result
 */
export async function validateSync({
  storyboardPath,
  productionSpecPath,
  audioCataloguePath,
  visualProvenancePath,
  videoDurationSeconds,
  deliveryMode,
  renderedSyncEvidence,
  expectedRenderSha256
}) {
  const result = {
    schemaVersion: VALIDATE_SYNC_VERSION,
    storyboardPath,
    productionSpecPath,
    passed: false,
    checks: {},
    summary: { errors: 0, warnings: 0 }
  };

  // Load files
  const storyboard = JSON.parse(await readFile(storyboardPath, "utf8"));
  const spec = JSON.parse(await readFile(productionSpecPath, "utf8"));
  if (!storyboard || storyboard.schemaVersion !== SYNC_INPUT_SCHEMA_VERSION) {
    throw new Error(
      `Unsupported storyboard schemaVersion ${JSON.stringify(storyboard?.schemaVersion)} in ${storyboardPath}. Supported: "${SYNC_INPUT_SCHEMA_VERSION}".`
    );
  }
  if (!spec || spec.schemaVersion !== SYNC_INPUT_SCHEMA_VERSION) {
    throw new Error(
      `Unsupported production-spec schemaVersion ${JSON.stringify(spec?.schemaVersion)} in ${productionSpecPath}. Supported: "${SYNC_INPUT_SCHEMA_VERSION}".`
    );
  }

  // Load catalogues for asset reference validation
  let audioAssetsById = new Map();
  if (audioCataloguePath) {
    const audioCatalog = JSON.parse(await readFile(audioCataloguePath, "utf8"));
    audioAssetsById = new Map(audioCatalog.assets.map(a => [a.assetId, a]));
  }

  let visualAssetsById = new Map();
  if (visualProvenancePath) {
    const visualProvenance = JSON.parse(await readFile(visualProvenancePath, "utf8"));
    visualAssetsById = new Map(visualProvenance.assets.map(a => [a.assetId, a]));
  }

  // 1. Scene coverage
  const sceneCoverage = validateCoverage(storyboard.scenes || [], { videoDuration: videoDurationSeconds });
  result.checks.sceneCoverage = makeCheck("sceneCoverage", sceneCoverage);
  result.summary.errors += sceneCoverage.errors.length;
  result.summary.warnings += sceneCoverage.warnings.length;
  const allGaps = (sceneCoverage.gaps || []).map(g => ({ level: "scene", ...g }));
  const allOverlaps = (sceneCoverage.overlaps || []).map(o => ({ level: "scene", ...o }));

  // 2. Shot coverage (per scene)
  const allShots = [];
  const shotErrors = [];
  const shotWarnings = [];
  for (const scene of storyboard.scenes || []) {
    const coverage = validateCoverage(scene.shots || [], {
      videoDuration: videoDurationSeconds,
      allowIntentionalGaps: true,
      allowIntentionalOverlaps: true
    });
    shotErrors.push(...coverage.errors.map(e => `Scene ${scene.sceneId}: ${e}`));
    shotWarnings.push(...coverage.warnings.map(w => `Scene ${scene.sceneId}: ${w}`));
    allGaps.push(...(coverage.gaps || []).map(g => ({ level: "shot", sceneId: scene.sceneId, ...g })));
    allOverlaps.push(...(coverage.overlaps || []).map(o => ({ level: "shot", sceneId: scene.sceneId, ...o })));
    allShots.push(...(scene.shots || []).map(shot => ({ ...shot, sceneId: scene.sceneId })));
  }
  result.checks.shotCoverage = makeCheck("shotCoverage", { valid: shotErrors.length === 0, errors: shotErrors, warnings: shotWarnings });
  result.summary.errors += shotErrors.length;
  result.summary.warnings += shotWarnings.length;

  // 3. Caption bounds
  const captionErrors = [];
  const captionWarnings = [];
  for (const scene of storyboard.scenes || []) {
    let sceneRange;
    try {
      sceneRange = sceneAbsoluteRange(scene, videoDurationSeconds);
    } catch (e) {
      // Scene validation already caught this in sceneCoverage
      continue;
    }
    for (const shot of scene.shots || []) {
      let shotRange;
      try {
        shotRange = shotAbsoluteRange(shot, scene, videoDurationSeconds);
      } catch (e) {
        // Shot validation already caught this in shotCoverage
        continue;
      }
      for (const caption of shot.captions || []) {
        const valid = validateCaptionBounds(caption, shotRange);
        captionErrors.push(...(valid.errors || []).map(e => `Scene ${scene.sceneId} Shot ${shot.shotId}: ${e}`));
        captionWarnings.push(...(valid.warnings || []).map(w => `Scene ${scene.sceneId} Shot ${shot.shotId}: ${w}`));
      }
    }
  }
  result.checks.captionBounds = makeCheck("captionBounds", { valid: captionErrors.length === 0, errors: captionErrors, warnings: captionWarnings });
  result.summary.errors += captionErrors.length;
  result.summary.warnings += captionWarnings.length;

  // 4. SFX anchor bounds
  const sfxErrors = [];
  for (const scene of storyboard.scenes || []) {
    for (const shot of scene.shots || []) {
      let shotRange;
      try {
        shotRange = shotAbsoluteRange(shot, scene, videoDurationSeconds);
      } catch (e) {
        continue;
      }
      for (const cue of shot.audioCues || []) {
        if (cue.type === "sfx" && cue.anchorTime !== undefined) {
          const valid = validateSfxAnchor(cue, shotRange);
          sfxErrors.push(...(valid.errors || []).map(e => `Scene ${scene.sceneId} Shot ${shot.shotId}: ${e}`));
        }
      }
    }
  }
  result.checks.sfxAnchorBounds = makeCheck("sfxAnchorBounds", { valid: sfxErrors.length === 0, errors: sfxErrors, warnings: [] });
  result.summary.errors += sfxErrors.length;

  // 5. Music cue bounds
  const musicErrors = [];
  const musicWarnings = [];
  for (const scene of storyboard.scenes || []) {
    for (const shot of (scene.shots || [])) {
      for (const cue of (shot.audioCues || [])) {
        if (cue.type === "music") {
          const valid = validateMusicCue(cue, storyboard.scenes || [], videoDurationSeconds);
          musicErrors.push(...(valid.errors || []).map(e => `Scene ${scene.sceneId} Shot ${shot.shotId}: ${e}`));
          musicWarnings.push(...(valid.warnings || []).map(w => `Scene ${scene.sceneId} Shot ${shot.shotId}: ${w}`));
        }
      }
    }
  }
  result.checks.musicCueBounds = makeCheck("musicCueBounds", { valid: musicErrors.length === 0, errors: musicErrors, warnings: musicWarnings });
  result.summary.errors += musicErrors.length;
  result.summary.warnings += musicWarnings.length;

  // 5b. Music cue overlap (half-open spans; declared crossfades only)
  const allMusicCues = [];
  for (const scene of storyboard.scenes || []) {
    for (const shot of (scene.shots || [])) {
      (shot.audioCues || []).forEach((cue, idx) => {
        if (cue.type === "music") {
          allMusicCues.push({ ...cue, cueId: cue.cueId || `${scene.sceneId}/${shot.shotId}#${idx}` });
        }
      });
    }
  }
  const overlapResult = validateMusicCueOverlap(allMusicCues);
  result.checks.musicCueOverlap = makeCheck("musicCueOverlap", {
    valid: overlapResult.valid,
    errors: overlapResult.errors,
    warnings: overlapResult.warnings,
    details: overlapResult.overlaps
  });
  result.summary.errors += overlapResult.errors.length;
  result.summary.warnings += overlapResult.warnings.length;

  // 5c. Storyboard cue asset references (only when a catalogue was supplied)
  const storyboardRefErrors = [];
  if (audioCataloguePath) {
    for (const scene of storyboard.scenes || []) {
      for (const shot of (scene.shots || [])) {
        for (const cue of (shot.audioCues || [])) {
          if (cue.assetRef && !audioAssetsById.has(cue.assetRef)) {
            storyboardRefErrors.push(`Storyboard cue assetRef ${cue.assetRef} not found in catalogue (Scene ${scene.sceneId} Shot ${shot.shotId})`);
          }
        }
      }
    }
  }
  result.checks.storyboardAssetReferences = makeCheck("storyboardAssetReferences", { valid: storyboardRefErrors.length === 0, errors: storyboardRefErrors, warnings: [] });
  result.summary.errors += storyboardRefErrors.length;

  // 6. Audio asset references
  const audioRefErrors = [];
  const specAudioAssets = spec.audioAssets || [];
  for (const assetRef of specAudioAssets) {
    if (!audioAssetsById.has(assetRef.assetId)) {
      audioRefErrors.push(`Audio asset ${assetRef.assetId} not found in catalogue`);
    }
  }
  result.checks.audioAssetReferences = makeCheck("audioAssetReferences", { valid: audioRefErrors.length === 0, errors: audioRefErrors, warnings: [] });
  result.summary.errors += audioRefErrors.length;

  // 7. Visual asset references
  const visualRefErrors = [];
  const specVisualAssets = spec.visualAssets || [];
  for (const assetRef of specVisualAssets) {
    if (!visualAssetsById.has(assetRef.assetId)) {
      visualRefErrors.push(`Visual asset ${assetRef.assetId} not found in provenance manifest`);
    }
  }
  result.checks.visualAssetReferences = makeCheck("visualAssetReferences", { valid: visualRefErrors.length === 0, errors: visualRefErrors, warnings: [] });
  result.summary.errors += visualRefErrors.length;

  // 8. Timeline bounds (all elements within video duration)
  const timelineErrors = [];
  for (const scene of storyboard.scenes || []) {
    let sceneRange;
    try {
      sceneRange = sceneAbsoluteRange(scene, videoDurationSeconds);
    } catch (e) {
      continue;
    }
    if (sceneRange.start < -0.001 || sceneRange.end > videoDurationSeconds + 0.001) {
      timelineErrors.push(`Scene ${scene.sceneId} exceeds video bounds: [${sceneRange.start.toFixed(3)}, ${sceneRange.end.toFixed(3)}] vs [0, ${videoDurationSeconds}]`);
    }
    for (const shot of scene.shots || []) {
      let shotRange;
      try {
        shotRange = shotAbsoluteRange(shot, scene, videoDurationSeconds);
      } catch (e) {
        continue;
      }
      if (shotRange.start < -0.001 || shotRange.end > videoDurationSeconds + 0.001) {
        timelineErrors.push(`Shot ${shot.shotId} in scene ${scene.sceneId} exceeds video bounds`);
      }
      for (const caption of shot.captions || []) {
        if (caption.startOffset < -0.001 || caption.endOffset > videoDurationSeconds + 0.001) {
          timelineErrors.push(`Caption in shot ${shot.shotId} exceeds video bounds`);
        }
      }
      for (const cue of shot.audioCues || []) {
        if (cue.type === "sfx" && (cue.anchorTime < -0.001 || cue.anchorTime > videoDurationSeconds + 0.001)) {
          timelineErrors.push(`SFX anchor in shot ${shot.shotId} exceeds video bounds`);
        }
        if (cue.type === "music") {
          if (cue.startTime < -0.001 || cue.endTime > videoDurationSeconds + 0.001) {
            timelineErrors.push(`Music cue in shot ${shot.shotId} exceeds video bounds`);
          }
        }
      }
    }
  }
  result.checks.timelineBounds = makeCheck("timelineBounds", { valid: timelineErrors.length === 0, errors: timelineErrors, warnings: [] });
  result.summary.errors += timelineErrors.length;

  // 9. Intentional gaps/overlaps (summary, populated from validateCoverage)
  result.checks.intentionalGaps = makeCheck("intentionalGaps", { valid: true, errors: [], warnings: [], details: allGaps });
  result.checks.intentionalOverlaps = makeCheck("intentionalOverlaps", { valid: true, errors: [], warnings: [], details: allOverlaps });

  // 10. Rendered-media synchronization (operator attestation only; never automated detection)
  const rendered = evaluateRenderedSyncEvidence(renderedSyncEvidence, { deliveryMode, expectedRenderSha256 });
  result.checks.renderedSync = {
    name: "renderedSync",
    valid: rendered.valid,
    errors: rendered.errors,
    warnings: rendered.warnings,
    details: {
      status: rendered.status,
      structuralOnly: true,
      attestationOnly: true,
      hashCrossChecked: rendered.hashCrossChecked,
      defects: rendered.defects,
      evidence: rendered.evidence
    }
  };
  result.summary.errors += rendered.errors.length;
  result.summary.warnings += rendered.warnings.length;

  result.passed = result.summary.errors === 0;
  return result;
}

const INSPECTED_AT_PATTERN = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(\.\d{1,9})?(Z|[+-]\d{2}:\d{2})$/;
const RENDER_SHA256_PATTERN = /^[0-9a-fA-F]{64}$/;

function daysInMonthFor(year, month) {
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  return [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1];
}

/**
 * Complete ISO 8601 timestamp validation for inspectedAt:
 * YYYY-MM-DDTHH:MM:SS[.1-9 digits](Z|±HH:MM), mandatory timezone,
 * offset magnitude at most 14:00 (-00:00 rejected), real calendar/time components.
 */
export function isValidInspectedAt(value) {
  if (typeof value !== "string") return false;
  const m = INSPECTED_AT_PATTERN.exec(value.trim());
  if (!m) return false;
  const year = Number(m[1]), month = Number(m[2]), day = Number(m[3]);
  const hour = Number(m[4]), minute = Number(m[5]), second = Number(m[6]);
  const tz = m[8];
  if (year < 1 || month < 1 || month > 12) return false;
  if (day < 1 || day > daysInMonthFor(year, month)) return false;
  if (hour > 23 || minute > 59 || second > 59) return false;
  if (tz !== "Z") {
    if (tz === "-00:00") return false;
    const oh = Number(tz.slice(1, 3)), om = Number(tz.slice(4, 6));
    if (oh > 14 || om > 59) return false;
    if (oh === 14 && om !== 0) return false;
  }
  // Round-trip: components must reconstruct exactly (no rollover).
  const reconstructed = `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}`;
  return reconstructed === value.trim().slice(0, 19);
}

/**
 * Evaluate operator-attested rendered-sync evidence.
 * Attestation only: this validates form/consistency/hash binding, never that
 * an inspection actually occurred, and claims no automated A/V detection.
 * Final mode: expectedRenderSha256 is mandatory and must match.
 */
export function evaluateRenderedSyncEvidence(evidence, { deliveryMode, expectedRenderSha256 } = {}) {
  const isFinal = deliveryMode === "final";
  const defects = [];
  let hashCrossChecked = false;
  let normalised = null;

  const expectedValid = typeof expectedRenderSha256 === "string" && RENDER_SHA256_PATTERN.test(expectedRenderSha256.trim());
  if (isFinal && !expectedValid) {
    defects.push("expectedRenderSha256 is mandatory and must be a 64-hex SHA-256 in final mode");
  }

  if (evidence === undefined || evidence === null) {
    return finish("manual-required");
  }
  if (typeof evidence !== "object" || Array.isArray(evidence)) {
    defects.push("renderedSyncEvidence must be an object");
    return finish("invalid-evidence");
  }
  const REQUIRED_FIELDS = ["outcome", "inspector", "inspectedAt", "renderSha256", "inspectionScope", "evidenceReference"];
  for (const k of Object.keys(evidence)) {
    if (!REQUIRED_FIELDS.includes(k)) defects.push(`unknown field: ${k}`);
  }
  for (const k of REQUIRED_FIELDS) {
    if (!Object.prototype.hasOwnProperty.call(evidence, k)) defects.push(`missing field: ${k}`);
  }
  if (defects.length === 0 || true) {
    if (evidence.outcome !== undefined && evidence.outcome !== "passed" && evidence.outcome !== "failed") {
      defects.push('outcome must be "passed" or "failed"');
    }
    if (typeof evidence.inspector !== "string" || evidence.inspector.trim() === "") {
      if (evidence.inspector !== undefined) defects.push("inspector must be a non-empty string");
    }
    if (evidence.inspectedAt !== undefined && !isValidInspectedAt(evidence.inspectedAt)) {
      defects.push("inspectedAt must be a valid ISO 8601 datetime with mandatory timezone");
    }
    if (typeof evidence.renderSha256 !== "string" || !RENDER_SHA256_PATTERN.test(evidence.renderSha256.trim())) {
      if (evidence.renderSha256 !== undefined) defects.push("renderSha256 must be 64 hex characters");
    }
    if (evidence.inspectionScope !== undefined && evidence.inspectionScope !== "full-render" && evidence.inspectionScope !== "partial") {
      defects.push('inspectionScope must be "full-render" or "partial"');
    }
    if (typeof evidence.evidenceReference !== "string" || evidence.evidenceReference.trim() === "") {
      if (evidence.evidenceReference !== undefined) defects.push("evidenceReference must be a non-empty string");
    }
  }
  if (typeof evidence.renderSha256 === "string" && RENDER_SHA256_PATTERN.test(evidence.renderSha256.trim())) {
    normalised = evidence.renderSha256.trim().toLowerCase();
  }
  if (expectedValid && normalised) {
    hashCrossChecked = true;
    if (normalised !== expectedRenderSha256.trim().toLowerCase()) {
      defects.push("renderSha256 does not match expectedRenderSha256");
    }
  } else if (expectedValid && !normalised && evidence.renderSha256 !== undefined) {
    // malformed evidence hash already recorded as defect
  }

  if (defects.length > 0) return finish("invalid-evidence");
  if (evidence.outcome === "failed") return finish("failed");
  if (evidence.inspectionScope === "partial") return finish("manual-required");
  return finish("satisfied");

  function finish(status) {
    const errors = [];
    const warnings = [];
    if (status === "failed") {
      errors.push("Rendered-media synchronization inspection failed (operator attestation)");
    } else if (status !== "satisfied") {
      const msg = status === "invalid-evidence"
        ? `Rendered-sync evidence invalid: ${defects.join("; ")}`
        : "Rendered-media synchronization not automatically verified — manual inspection required";
      if (isFinal) errors.push(msg);
      else warnings.push(msg);
    }
    const evidenceOut = (status === "satisfied" || status === "failed") && evidence && typeof evidence === "object"
      ? {
          outcome: evidence.outcome,
          inspector: typeof evidence.inspector === "string" ? evidence.inspector.trim() : evidence.inspector,
          inspectedAt: typeof evidence.inspectedAt === "string" ? evidence.inspectedAt.trim() : evidence.inspectedAt,
          renderSha256: normalised,
          inspectionScope: evidence.inspectionScope,
          evidenceReference: typeof evidence.evidenceReference === "string" ? evidence.evidenceReference.trim() : evidence.evidenceReference
        }
      : null;
    return {
      status,
      valid: status === "satisfied",
      errors,
      warnings,
      defects,
      hashCrossChecked,
      evidence: evidenceOut
    };
  }
}

function makeCheck(name, data) {
  return {
    name,
    valid: data.valid,
    errors: data.errors || [],
    warnings: data.warnings || [],
    details: data.details || data.gaps || data.overlaps || null
  };
}

/**
 * CLI entry point.
 */
async function main() {
  const args = process.argv.slice(2);
  if (args.length < 4) {
    console.error("Usage: node validate-sync.mjs <storyboard> <productionSpec> <videoDurationSeconds> [--audio-catalogue=<path>] [--visual-provenance=<path>] [--delivery-mode=<preview|final>] [--rendered-sync-evidence=<path>] [--expected-render-sha256=<hex>]");
    process.exit(1);
  }

  const [storyboardPath, productionSpecPath, videoDurationSeconds, ...rest] = args;
  let audioCataloguePath = null;
  let visualProvenancePath = null;
  let deliveryMode;
  let renderedSyncEvidence;
  let expectedRenderSha256;

  for (const arg of rest) {
    if (arg.startsWith("--audio-catalogue=")) audioCataloguePath = resolve(arg.split("=")[1]);
    else if (arg.startsWith("--visual-provenance=")) visualProvenancePath = resolve(arg.split("=")[1]);
    else if (arg.startsWith("--delivery-mode=")) deliveryMode = arg.split("=")[1];
    else if (arg.startsWith("--rendered-sync-evidence=")) renderedSyncEvidence = resolve(arg.split("=")[1]);
    else if (arg.startsWith("--expected-render-sha256=")) expectedRenderSha256 = arg.split("=")[1];
  }
  if (renderedSyncEvidence) {
    renderedSyncEvidence = JSON.parse(await readFile(renderedSyncEvidence, "utf8"));
  }

  const result = await validateSync({
    storyboardPath: resolve(storyboardPath),
    productionSpecPath: resolve(productionSpecPath),
    audioCataloguePath,
    visualProvenancePath,
    videoDurationSeconds: parseFloat(videoDurationSeconds),
    deliveryMode,
    renderedSyncEvidence,
    expectedRenderSha256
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