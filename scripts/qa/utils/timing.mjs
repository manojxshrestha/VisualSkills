/**
 * VisualSkills shared timing utilities.
 *
 * Single source of truth for percentage ↔ absolute time conversions.
 * Used by validate-sync.mjs, render.mjs, and any component that needs
 * consistent timing semantics.
 *
 * Coordinate systems:
 * - Video: absolute seconds [0, durationSeconds]
 * - Scene: percentage of video duration [0, 100]
 * - Shot: percentage of scene duration [0, 100] (scene-relative)
 * - Caption/SFX/Music: absolute seconds [0, durationSeconds]
 *
 * @module scripts/qa/utils/timing
 */

export const TIMING_UTILS_VERSION = "1.0";

/**
 * Convert scene percentage bounds to absolute seconds.
 * @param {Object} scene - { startPercent, endPercent }
 * @param {number} videoDuration - Total video duration in seconds
 * @returns {{ start: number, end: number, duration: number }}
 */
export function sceneAbsoluteRange(scene, videoDuration) {
  if (typeof scene.startPercent !== "number" || typeof scene.endPercent !== "number") {
    throw new Error("Scene must have numeric startPercent and endPercent");
  }
  if (scene.startPercent < 0 || scene.startPercent > 100 || scene.endPercent < 0 || scene.endPercent > 100) {
    throw new Error("Scene percentages must be in [0, 100]");
  }
  if (scene.endPercent <= scene.startPercent) {
    throw new Error("Scene endPercent must be greater than startPercent");
  }
  const start = (scene.startPercent / 100) * videoDuration;
  const end = (scene.endPercent / 100) * videoDuration;
  return { start, end, duration: end - start };
}

/**
 * Convert shot percentage bounds (scene-relative) to absolute seconds.
 * @param {Object} shot - { startPercent, endPercent }
 * @param {Object} scene - { startPercent, endPercent }
 * @param {number} videoDuration - Total video duration in seconds
 * @returns {{ start: number, end: number, duration: number }}
 */
export function shotAbsoluteRange(shot, scene, videoDuration) {
  if (typeof shot.startPercent !== "number" || typeof shot.endPercent !== "number") {
    throw new Error("Shot must have numeric startPercent and endPercent");
  }
  if (shot.startPercent < 0 || shot.startPercent > 100 || shot.endPercent < 0 || shot.endPercent > 100) {
    throw new Error("Shot percentages must be in [0, 100]");
  }
  if (shot.endPercent <= shot.startPercent) {
    throw new Error("Shot endPercent must be greater than startPercent");
  }
  const sceneRange = sceneAbsoluteRange(scene, videoDuration);
  const start = sceneRange.start + (shot.startPercent / 100) * sceneRange.duration;
  const end = sceneRange.start + (shot.endPercent / 100) * sceneRange.duration;
  return { start, end, duration: end - start };
}

/**
 * Validate music cue bounds based on scope.
 * @param {Object} cue - { scope, startTime, endTime, sceneId? }
 * @param {Object[]} scenes - Array of scene objects
 * @param {number} videoDuration - Total video duration in seconds
 * @returns {{ valid: boolean, errors: string[], bounds: { start: number, end: number } }}
 */
export function validateMusicCue(cue, scenes, videoDuration) {
  const errors = [];
  const start = cue.startTime;
  const end = cue.endTime;

  if (typeof start !== "number" || typeof end !== "number") {
    errors.push("Music cue startTime and endTime must be numbers");
    return { valid: false, errors, bounds: { start: 0, end: 0 } };
  }
  if (end <= start) {
    errors.push("Music cue endTime must be greater than startTime");
  }
  if (start < 0 || end > videoDuration) {
    errors.push(`Music cue times must be within [0, ${videoDuration}]`);
  }

  if (cue.scope === "scene") {
    if (!cue.sceneId) {
      errors.push('Music cue with scope "scene" requires sceneId');
    } else {
      const scene = scenes.find(s => s.sceneId === cue.sceneId);
      if (!scene) {
        errors.push(`Music cue references unknown sceneId: ${cue.sceneId}`);
      } else {
        const sceneRange = sceneAbsoluteRange(scene, videoDuration);
        if (start < sceneRange.start - 0.001 || end > sceneRange.end + 0.001) {
          errors.push(`Music cue times must be within scene ${cue.sceneId} bounds [${sceneRange.start.toFixed(3)}, ${sceneRange.end.toFixed(3)}]`);
        }
      }
    }
  } else if (cue.scope === "timeline") {
    // Timeline scope: no additional validation beyond video bounds
  } else {
    errors.push('Music cue scope must be "timeline" or "scene"');
  }

  return { valid: errors.length === 0, errors, bounds: { start, end } };
}

/**
 * Validate pairwise overlap of music cues (half-open [startTime, endTime) spans).
 * Adjacent cues (end === start) do not overlap. An overlap is valid only as a
 * declared crossfade: crossfade === true (strict boolean) on BOTH cues and the
 * same non-empty assetRef. A non-boolean crossfade flag anywhere is malformed.
 * @param {Object[]} cues - [{ cueId?, assetRef, startTime, endTime, crossfade? }]
 * @returns {{ valid: boolean, errors: string[], warnings: string[], overlaps: Array }}
 */
export function validateMusicCueOverlap(cues) {
  const errors = [];
  const warnings = [];
  const overlaps = [];
  const usable = [];
  (cues || []).forEach((cue, i) => {
    const id = cue.cueId || cue.assetRef || `cue-${i}`;
    if (cue.crossfade !== undefined && typeof cue.crossfade !== "boolean") {
      errors.push(`Music cue ${id}: crossfade must be a boolean when present`);
      return;
    }
    if (typeof cue.startTime !== "number" || typeof cue.endTime !== "number" || cue.endTime <= cue.startTime) {
      return; // bounds problems are reported by validateMusicCue
    }
    usable.push({ ...cue, _id: id });
  });
  const sorted = [...usable].sort((a, b) => a.startTime - b.startTime);
  for (let i = 0; i < sorted.length; i++) {
    for (let j = i + 1; j < sorted.length; j++) {
      const a = sorted[i], b = sorted[j];
      // Half-open overlap test; adjacent (b.start === a.end) is not an overlap.
      if (!(a.startTime < b.endTime && b.startTime < a.endTime)) continue;
      const span = [Math.max(a.startTime, b.startTime), Math.min(a.endTime, b.endTime)];
      const sameAsset = typeof a.assetRef === "string" && a.assetRef !== "" && a.assetRef === b.assetRef;
      const bothFlagged = a.crossfade === true && b.crossfade === true;
      if (sameAsset && bothFlagged) {
        overlaps.push({ between: [a._id, b._id], span, kind: "crossfade" });
        warnings.push(`Declared crossfade between music cues ${a._id} and ${b._id} (${a.assetRef}) over [${span[0]}, ${span[1]})`);
      } else {
        const reasons = [];
        if (!sameAsset) reasons.push(`different assetRefs (${String(a.assetRef)} vs ${String(b.assetRef)})`);
        if (!bothFlagged) reasons.push("crossfade not declared on both cues");
        const err = `Music cues ${a._id} and ${b._id} overlap over [${span[0]}, ${span[1]}): ${reasons.join("; ")}`;
        errors.push(err);
        overlaps.push({ between: [a._id, b._id], span, kind: "undeclared-overlap", error: err });
      }
    }
  }
  return { valid: errors.length === 0, errors, warnings, overlaps };
}

/**
 * Check coverage of ordered segments (scenes or shots).
 * Segments must have startPercent/endPercent (for scenes) or startPercent/endPercent (for shots, scene-relative).
 * For shots, pass the parent scene to compute absolute bounds.
 * @param {Object[]} segments - Array of { startPercent, endPercent, intentional?, id? }
 * @param {Object} options - { parentScene?, videoDuration?, allowIntentionalGaps?, allowIntentionalOverlaps? }
 * @returns {{ valid: boolean, errors: string[], warnings: string[], gaps: Array, overlaps: Array }}
 */
export function validateCoverage(segments, options = {}) {
  const {
    parentScene = null,
    videoDuration = null,
    allowIntentionalGaps = false,
    allowIntentionalOverlaps = false
  } = options;

  const errors = [];
  const warnings = [];
  const gaps = [];
  const overlaps = [];

  if (!segments.length) {
    return { valid: true, errors: [], warnings: [], gaps: [], overlaps: [] };
  }

  // Sort by startPercent
  const sorted = [...segments].sort((a, b) => a.startPercent - b.startPercent);

  for (let i = 0; i < sorted.length; i++) {
    const seg = sorted[i];
    const id = seg.shotId || seg.sceneId || seg.id || `segment-${i}`;

    // Validate percentages
    if (typeof seg.startPercent !== "number" || typeof seg.endPercent !== "number") {
      errors.push(`${id}: startPercent and endPercent must be numbers`);
      continue;
    }
    if (seg.startPercent < 0 || seg.startPercent > 100 || seg.endPercent < 0 || seg.endPercent > 100) {
      errors.push(`${id}: percentages must be in [0, 100]`);
      continue;
    }
    if (seg.endPercent <= seg.startPercent) {
      errors.push(`${id}: endPercent must be greater than startPercent`);
      continue;
    }

    // Check gaps/overlaps with previous segment
    if (i > 0) {
      const prev = sorted[i - 1];
      const prevId = prev.shotId || prev.sceneId || prev.id || `segment-${i-1}`;
      const gap = seg.startPercent - prev.endPercent;

      if (gap > 0.001) { // Gap detected
        const intentional = seg.intentional === true || prev.intentional === true;
        if (intentional && allowIntentionalGaps) {
          warnings.push(`Intentional gap between ${prevId} (ends ${prev.endPercent}%) and ${id} (starts ${seg.startPercent}%): ${gap.toFixed(2)}%`);
          gaps.push({ between: [prevId, id], gapPercent: gap, intentional: true });
        } else {
          errors.push(`Gap between ${prevId} (ends ${prev.endPercent}%) and ${id} (starts ${seg.startPercent}%): ${gap.toFixed(2)}%`);
          gaps.push({ between: [prevId, id], gapPercent: gap, intentional: false });
        }
      } else if (gap < -0.001) { // Overlap detected
        const intentional = seg.intentional === true || prev.intentional === true;
        if (intentional && allowIntentionalOverlaps) {
          warnings.push(`Intentional overlap between ${prevId} (ends ${prev.endPercent}%) and ${id} (starts ${seg.startPercent}%): ${(-gap).toFixed(2)}%`);
          overlaps.push({ between: [prevId, id], overlapPercent: -gap, intentional: true });
        } else {
          errors.push(`Overlap between ${prevId} (ends ${prev.endPercent}%) and ${id} (starts ${seg.startPercent}%): ${(-gap).toFixed(2)}%`);
          overlaps.push({ between: [prevId, id], overlapPercent: -gap, intentional: false });
        }
      }
    }
  }

  // Check first segment starts at 0%
  if (sorted[0].startPercent > 0.001) {
    errors.push(`First segment ${sorted[0].shotId || sorted[0].sceneId || sorted[0].id || "segment-0"} starts at ${sorted[0].startPercent}%, expected 0%`);
  }

  // Check last segment ends at 100%
  const last = sorted[sorted.length - 1];
  if (last.endPercent < 99.999) {
    errors.push(`Last segment ${last.shotId || last.sceneId || last.id || `segment-${sorted.length-1}`} ends at ${last.endPercent}%, expected 100%`);
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
    gaps,
    overlaps
  };
}

/**
 * Validate caption bounds within a shot.
 * @param {Object} caption - { startOffset, endOffset, intentional? }
 * @param {Object} shotRange - { start, end } in absolute seconds
 * @returns {{ valid: boolean, errors: string[], warnings: string[] }}
 */
export function validateCaptionBounds(caption, shotRange) {
  const errors = [];
  const warnings = [];

  if (typeof caption.startOffset !== "number" || typeof caption.endOffset !== "number") {
    errors.push("Caption startOffset and endOffset must be numbers");
    return { valid: false, errors, warnings };
  }
  if (caption.endOffset <= caption.startOffset) {
    errors.push("Caption endOffset must be greater than startOffset");
  }
  if (caption.startOffset < shotRange.start - 0.001 || caption.endOffset > shotRange.end + 0.001) {
    errors.push(`Caption [${caption.startOffset.toFixed(3)}, ${caption.endOffset.toFixed(3)}] exceeds shot bounds [${shotRange.start.toFixed(3)}, ${shotRange.end.toFixed(3)}]`);
  }

  return { valid: errors.length === 0, errors, warnings };
}

/**
 * Validate SFX anchor within a shot.
 * @param {Object} sfx - { anchorTime }
 * @param {Object} shotRange - { start, end } in absolute seconds
 * @returns {{ valid: boolean, errors: string[] }}
 */
export function validateSfxAnchor(sfx, shotRange) {
  const errors = [];

  if (typeof sfx.anchorTime !== "number") {
    errors.push("SFX anchorTime must be a number");
    return { valid: false, errors };
  }
  if (sfx.anchorTime < shotRange.start - 0.001 || sfx.anchorTime > shotRange.end + 0.001) {
    errors.push(`SFX anchor ${sfx.anchorTime.toFixed(3)} outside shot bounds [${shotRange.start.toFixed(3)}, ${shotRange.end.toFixed(3)}]`);
  }

  return { valid: errors.length === 0, errors };
}