/**
 * VisualSkills Editorial — EditorialPlan validation.
 *
 * Implements EditorialPlan 1.0 schema from docs/ARCHITECTURE.md §15:
 * - Validates structure, invariants, and cross-field constraints
 * - Enforces executability rule: every shot resolves to MediaIndex sourceShotId with half-open range inside it
 * - Validates rights snapshots are non-authoritative and reference asset-provenance.json
 * - Validates continuity, coverage checks, and anchor resolution
 * - Deterministic: identical inputs → identical validation results
 *
 * @module scripts/editorial/validate-editorial
 */

import { readJSON } from "../cli/utils/paths.mjs";
import { createHash } from "node:crypto";

export const EDITORIAL_PLAN_SCHEMA_VERSION = "1.0";

// Authoritative vocabularies live in vocabulary.mjs (single source of truth).
import {
  VALID_STATUSES, VALID_PURPOSES, VALID_TECHNIQUES, VALID_NARRATIVE_FUNCTIONS,
  VALID_TRANSITION_TYPES, VALID_SOUND_CUE_TYPES, VALID_SOUND_ROLES,
  VALID_CONTINUITY_TYPES, VALID_CONTINUITY_STATUSES, VALID_MOTION_GRAPHICS_KINDS,
  VALID_EFFECT_INTENTS, VALID_COLOR_INTENTS, VALID_CONFLICT_RESOLUTION
} from "./vocabulary.mjs";

export {
  VALID_STATUSES, VALID_PURPOSES, VALID_TECHNIQUES, VALID_NARRATIVE_FUNCTIONS,
  VALID_TRANSITION_TYPES, VALID_SOUND_CUE_TYPES, VALID_SOUND_ROLES,
  VALID_CONTINUITY_TYPES, VALID_CONTINUITY_STATUSES, VALID_MOTION_GRAPHICS_KINDS,
  VALID_EFFECT_INTENTS, VALID_COLOR_INTENTS, VALID_CONFLICT_RESOLUTION
};

/**
 * Validates an EditorialPlan object against schema requirements.
 * @param {object} plan - EditorialPlan to validate
 * @param {string} planPath - Absolute plan path (for error context)
 * @returns {{valid: boolean, errors: string[]}}
 */
export function validateEditorialPlan(plan, planPath) {
  const errors = [];

  if (!plan || typeof plan !== "object") {
    errors.push("EditorialPlan must be an object");
    return { valid: false, errors };
  }

  // Schema version
  if (plan.editorialPlanSchemaVersion !== EDITORIAL_PLAN_SCHEMA_VERSION) {
    errors.push(`Invalid editorialPlanSchemaVersion: expected "${EDITORIAL_PLAN_SCHEMA_VERSION}", got "${plan.editorialPlanSchemaVersion}"`);
  }

  // Status
  if (!VALID_STATUSES.includes(plan.status)) {
    errors.push(`Invalid status: ${plan.status}. Valid: ${VALID_STATUSES.join(", ")}`);
  }

  // Project reference
  if (!plan.projectReference || typeof plan.projectReference !== "object") {
    errors.push("Missing or invalid projectReference");
  } else {
    const ref = plan.projectReference;
    if (!ref.projectId || typeof ref.projectId !== "string") {
      errors.push("projectReference: missing or invalid projectId");
    }
    if (ref.creativeDirectionSchemaVersion !== "1.0") {
      errors.push(`projectReference: creativeDirectionSchemaVersion must be "1.0", got "${ref.creativeDirectionSchemaVersion}"`);
    }
    if (!ref.mediaIndexId || typeof ref.mediaIndexId !== "string") {
      errors.push("projectReference: missing or invalid mediaIndexId");
    }
    if (!ref.audioAnalysisId || typeof ref.audioAnalysisId !== "string") {
      errors.push("projectReference: missing or invalid audioAnalysisId");
    }
    if (ref.transcriptId !== null && ref.transcriptId !== undefined && typeof ref.transcriptId !== "string") {
      errors.push("projectReference: missing or invalid transcriptId");
    }
    if (!ref.genreProfileId || typeof ref.genreProfileId !== "string") {
      errors.push("projectReference: missing or invalid genreProfileId");
    } else if (!/^[a-z0-9-]+\/[a-z0-9-]+$/.test(ref.genreProfileId)) {
      errors.push(`projectReference: genreProfileId "${ref.genreProfileId}" must be a registered genre id '<category>/<name>'`);
    }
  }

  // Genre application trace (Phase 4.1): optional for plans assembled
  // before genre integration, but when present it must agree with the
  // project reference and use valid editorial purposes.
  if (plan.genreApplication !== undefined && plan.genreApplication !== null) {
    const ga = plan.genreApplication;
    if (!ga || typeof ga !== "object") {
      errors.push("genreApplication: must be an object when present");
    } else {
      if (!ga.genreId || typeof ga.genreId !== "string") {
        errors.push("genreApplication: missing or invalid genreId");
      } else if (plan.projectReference?.genreProfileId && ga.genreId !== plan.projectReference.genreProfileId) {
        errors.push(`genreApplication: genreId "${ga.genreId}" does not match projectReference.genreProfileId "${plan.projectReference.genreProfileId}"`);
      }
      if (!ga.structureId || typeof ga.structureId !== "string") {
        errors.push("genreApplication: missing or invalid structureId");
      }
      if (!Array.isArray(ga.beats) || ga.beats.length === 0) {
        errors.push("genreApplication: beats must be a non-empty array when present");
      } else {
        ga.beats.forEach((beat, i) => {
          if (!beat || typeof beat !== "object" || !VALID_PURPOSES.includes(beat.purpose)) {
            errors.push(`genreApplication.beats[${i}]: invalid purpose "${beat?.purpose}"`);
          }
        });
      }
      const ts = ga.transitionStyle;
      if (ts !== undefined && ts !== null) {
        const values = [...(ts.primary ? [ts.primary] : []), ...(Array.isArray(ts.secondary) ? ts.secondary : []), ...(Array.isArray(ts.avoid) ? ts.avoid : [])];
        for (const t of values) {
          if (!VALID_TRANSITION_TYPES.includes(t)) {
            errors.push(`genreApplication.transitionStyle: "${t}" not in VALID_TRANSITION_TYPES`);
          }
        }
      }
      // Actual transitions applied (E5): when recorded, types must be valid
      // transition vocabulary and substitutions must reference shot/from/to.
      const ta = ga.transitionsApplied;
      if (ta !== undefined && ta !== null) {
        if (!ta || typeof ta !== "object" || !Array.isArray(ta.types)) {
          errors.push("genreApplication.transitionsApplied: must be an object with types array when present");
        } else {
          for (const t of ta.types) {
            if (!VALID_TRANSITION_TYPES.includes(t)) {
              errors.push(`genreApplication.transitionsApplied.types: "${t}" not in VALID_TRANSITION_TYPES`);
            }
          }
          if (ta.substitutions !== undefined && !Array.isArray(ta.substitutions)) {
            errors.push("genreApplication.transitionsApplied.substitutions: must be an array when present");
          } else if (Array.isArray(ta.substitutions)) {
            ta.substitutions.forEach((sub, i) => {
              if (!sub || typeof sub !== "object" || !sub.shotId || !VALID_TRANSITION_TYPES.includes(sub.from) || !VALID_TRANSITION_TYPES.includes(sub.to)) {
                errors.push(`genreApplication.transitionsApplied.substitutions[${i}]: requires shotId and valid from/to transition types`);
              }
            });
          }
        }
      }
    }
  }

  // Timeline
  if (!plan.timeline || typeof plan.timeline !== "object") {
    errors.push("Missing or invalid timeline");
  } else {
    const tl = plan.timeline;
    if (!Number.isInteger(tl.frameRate) || tl.frameRate <= 0) {
      errors.push("timeline: frameRate must be a positive integer");
    }
    if (!Number.isInteger(tl.totalFrames) || tl.totalFrames <= 0) {
      errors.push("timeline: totalFrames must be a positive integer");
    }
    if (!tl.aspect || typeof tl.aspect !== "string") {
      errors.push("timeline: missing or invalid aspect");
    }
  }

  // Sources array
  if (!Array.isArray(plan.sources)) {
    errors.push("sources must be an array");
  } else {
    for (let i = 0; i < plan.sources.length; i++) {
      const src = plan.sources[i];
      const prefix = `sources[${i}]`;
      if (!src || typeof src !== "object") {
        errors.push(`${prefix}: must be an object`);
        continue;
      }
      if (!src.assetId || typeof src.assetId !== "string") {
        errors.push(`${prefix}: missing or invalid assetId`);
      }
      if (!src.sha256 || !src.sha256.startsWith("sha256:") || src.sha256.length !== 71) {
        errors.push(`${prefix}: invalid sha256 format (must be sha256:<64 hex chars>)`);
      }
      if (!src.provenanceRef || typeof src.provenanceRef !== "object") {
        errors.push(`${prefix}: missing or invalid provenanceRef`);
      } else {
        const pr = src.provenanceRef;
        if (pr.manifest !== "asset-provenance.json") {
          errors.push(`${prefix}: provenanceRef.manifest must be "asset-provenance.json"`);
        }
        if (pr.manifestSchemaVersion !== "1.0") {
          errors.push(`${prefix}: provenanceRef.manifestSchemaVersion must be "1.0"`);
        }
        if (pr.collection !== "assets") {
          errors.push(`${prefix}: provenanceRef.collection must be "assets"`);
        }
        if (!pr.match || pr.match.field !== "assetId" || pr.match.value !== src.assetId) {
          errors.push(`${prefix}: provenanceRef.match must reference assetId matching source assetId`);
        }
      }
      if (!src.eligibility || typeof src.eligibility !== "object") {
        errors.push(`${prefix}: missing or invalid eligibility`);
      } else {
        const elig = src.eligibility;
        if (elig.nonAuthoritative !== true) {
          errors.push(`${prefix}: eligibility.nonAuthoritative must be true`);
        }
        if (elig.validator !== "scripts/qa/validate-rights.mjs") {
          errors.push(`${prefix}: eligibility.validator must be "scripts/qa/validate-rights.mjs"`);
        }
        if (elig.validatorSchemaVersion !== "1.0") {
          errors.push(`${prefix}: eligibility.validatorSchemaVersion must be "1.0"`);
        }
        if (!elig.request || typeof elig.request !== "object") {
          errors.push(`${prefix}: eligibility.request missing`);
        } else {
          const req = elig.request;
          if (!Array.isArray(req.requiredPermittedUses) || req.requiredPermittedUses.length === 0) {
            errors.push(`${prefix}: eligibility.request.requiredPermittedUses must be non-empty array`);
          }
          if (!req.deliveryMode || typeof req.deliveryMode !== "string") {
            errors.push(`${prefix}: eligibility.request.deliveryMode missing`);
          }
          if (req.productionContextRef !== null) {
            // Forward compatible field - can be null for now
          }
        }
        if (!elig.snapshot || typeof elig.snapshot !== "object") {
          errors.push(`${prefix}: eligibility.snapshot missing`);
        } else {
          const snap = elig.snapshot;
          if (typeof snap.passed !== "boolean") {
            errors.push(`${prefix}: eligibility.snapshot.passed must be boolean`);
          }
          if (typeof snap.requiredUsesSatisfied !== "boolean") {
            errors.push(`${prefix}: eligibility.snapshot.requiredUsesSatisfied must be boolean`);
          }
          if (typeof snap.inProvenance !== "boolean") {
            errors.push(`${prefix}: eligibility.snapshot.inProvenance must be boolean`);
          }
          if (typeof snap.fileAccessible !== "boolean") {
            errors.push(`${prefix}: eligibility.snapshot.fileAccessible must be boolean`);
          }
        }
        if (!elig.resultRef || typeof elig.resultRef !== "object") {
          errors.push(`${prefix}: eligibility.resultRef missing`);
        } else {
          const rr = elig.resultRef;
          if (rr.runner !== "scripts/qa/index.mjs") {
            errors.push(`${prefix}: eligibility.resultRef.runner must be "scripts/qa/index.mjs"`);
          }
          if (rr.path !== "validators.rights.visualResults") {
            errors.push(`${prefix}: eligibility.resultRef.path must be "validators.rights.visualResults"`);
          }
          if (!rr.match || rr.match.field !== "assetId" || rr.match.value !== src.assetId) {
            errors.push(`${prefix}: eligibility.resultRef.match must reference assetId`);
          }
        }
      }
    }
  }

  // Shots array
  if (!Array.isArray(plan.shots)) {
    errors.push("shots must be an array");
  } else {
    const shotIds = new Set();
    for (let i = 0; i < plan.shots.length; i++) {
      const shot = plan.shots[i];
      const prefix = `shots[${i}]`;
      if (!shot || typeof shot !== "object") {
        errors.push(`${prefix}: must be an object`);
        continue;
      }
      if (!shot.shotId || typeof shot.shotId !== "string") {
        errors.push(`${prefix}: missing or invalid shotId`);
      } else if (shotIds.has(shot.shotId)) {
        errors.push(`${prefix}: duplicate shotId: ${shot.shotId}`);
      } else {
        shotIds.add(shot.shotId);
      }
      if (!shot.sourceShotId || typeof shot.sourceShotId !== "string") {
        errors.push(`${prefix}: missing or invalid sourceShotId`);
      }
      if (!shot.sourceRange || typeof shot.sourceRange !== "object") {
        errors.push(`${prefix}: missing or invalid sourceRange`);
      } else {
        const sr = shot.sourceRange;
        if (typeof sr.inSeconds !== "number" || sr.inSeconds < 0) {
          errors.push(`${prefix}: sourceRange.inSeconds must be >= 0`);
        }
        if (typeof sr.outSeconds !== "number" || sr.outSeconds <= sr.inSeconds) {
          errors.push(`${prefix}: sourceRange.outSeconds must be > inSeconds`);
        }
      }
      if (!shot.recordRange || typeof shot.recordRange !== "object") {
        errors.push(`${prefix}: missing or invalid recordRange`);
      } else {
        const rr = shot.recordRange;
        if (!Number.isInteger(rr.inFrame) || rr.inFrame < 0) {
          errors.push(`${prefix}: recordRange.inFrame must be >= 0 integer`);
        }
        if (!Number.isInteger(rr.outFrame) || rr.outFrame <= rr.inFrame) {
          errors.push(`${prefix}: recordRange.outFrame must be > inFrame integer`);
        }
      }
      if (!Number.isInteger(shot.durationFrames) || shot.durationFrames <= 0) {
        errors.push(`${prefix}: durationFrames must be positive integer`);
      } else if (shot.recordRange && shot.durationFrames !== (shot.recordRange.outFrame - shot.recordRange.inFrame)) {
        errors.push(`${prefix}: durationFrames must equal recordRange.outFrame - recordRange.inFrame`);
      }
      if (!VALID_PURPOSES.includes(shot.purpose)) {
        errors.push(`${prefix}: invalid purpose: ${shot.purpose}. Valid: ${VALID_PURPOSES.join(", ")}`);
      }
      if (!VALID_TECHNIQUES.includes(shot.techniqueId)) {
        errors.push(`${prefix}: invalid techniqueId: ${shot.techniqueId}. Valid: ${VALID_TECHNIQUES.join(", ")}`);
      }
      if (!VALID_NARRATIVE_FUNCTIONS.includes(shot.narrativeFunction)) {
        errors.push(`${prefix}: invalid narrativeFunction: ${shot.narrativeFunction}. Valid: ${VALID_NARRATIVE_FUNCTIONS.join(", ")}`);
      }
      if (shot.musicRelation) {
        if (typeof shot.musicRelation !== "object") {
          errors.push(`${prefix}: musicRelation must be object`);
        } else {
          const mr = shot.musicRelation;
          if (!mr.analysisId || typeof mr.analysisId !== "string") {
            errors.push(`${prefix}: musicRelation.analysisId missing`);
          }
          if (!mr.sectionId || typeof mr.sectionId !== "string") {
            errors.push(`${prefix}: musicRelation.sectionId missing`);
          }
          if (!mr.anchor || typeof mr.anchor !== "object") {
            errors.push(`${prefix}: musicRelation.anchor missing`);
          } else {
            const anchor = mr.anchor;
            if (!["downbeat", "beat", "onset", "section-start", "section-end", "peak"].includes(anchor.eventType)) {
              errors.push(`${prefix}: musicRelation.anchor.eventType invalid: ${anchor.eventType}`);
            }
            if (!Number.isInteger(anchor.eventIndex) || anchor.eventIndex < 0) {
              errors.push(`${prefix}: musicRelation.anchor.eventIndex must be >= 0 integer`);
            }
            if (!Number.isInteger(anchor.resolvedFrame) || anchor.resolvedFrame < 0) {
              errors.push(`${prefix}: musicRelation.anchor.resolvedFrame must be >= 0 integer`);
            }
            if (!Number.isInteger(anchor.toleranceFrames) || anchor.toleranceFrames < 0) {
              errors.push(`${prefix}: musicRelation.anchor.toleranceFrames must be >= 0 integer`);
            }
          }
        }
      }
      if (!shot.transitionIn || typeof shot.transitionIn !== "object") {
        errors.push(`${prefix}: missing or invalid transitionIn`);
      } else {
        const ti = shot.transitionIn;
        if (!VALID_TRANSITION_TYPES.includes(ti.type)) {
          errors.push(`${prefix}: transitionIn.type invalid: ${ti.type}. Valid: ${VALID_TRANSITION_TYPES.join(", ")}`);
        }
        if (!Number.isInteger(ti.durationFrames) || ti.durationFrames < 0) {
          errors.push(`${prefix}: transitionIn.durationFrames must be >= 0 integer`);
        }
      }
      if (!Array.isArray(shot.soundCues)) {
        errors.push(`${prefix}: soundCues must be array`);
      } else {
        for (let j = 0; j < shot.soundCues.length; j++) {
          const cue = shot.soundCues[j];
          if (!cue.cueId || typeof cue.cueId !== "string") {
            errors.push(`${prefix}: soundCues[${j}].cueId missing`);
          }
          if (!VALID_SOUND_CUE_TYPES.includes(cue.type)) {
            errors.push(`${prefix}: soundCues[${j}].type invalid: ${cue.type}`);
          }
          if (!VALID_SOUND_ROLES.includes(cue.role)) {
            errors.push(`${prefix}: soundCues[${j}].role invalid: ${cue.role}`);
          }
          if (!Number.isInteger(cue.atFrame) || cue.atFrame < 0) {
            errors.push(`${prefix}: soundCues[${j}].atFrame must be >= 0 integer`);
          }
        }
      }
      if (!Array.isArray(shot.motionGraphics)) {
        errors.push(`${prefix}: motionGraphics must be array`);
      } else {
        for (let j = 0; j < shot.motionGraphics.length; j++) {
          const mg = shot.motionGraphics[j];
          if (!VALID_MOTION_GRAPHICS_KINDS.includes(mg.kind)) {
            errors.push(`${prefix}: motionGraphics[${j}].kind invalid: ${mg.kind}`);
          }
          if (!mg.intent || typeof mg.intent !== "string") {
            errors.push(`${prefix}: motionGraphics[${j}].intent missing`);
          }
          if (!mg.identity || typeof mg.identity !== "string") {
            errors.push(`${prefix}: motionGraphics[${j}].identity missing`);
          }
        }
      }
      if (!Array.isArray(shot.effects)) {
        errors.push(`${prefix}: effects must be array`);
      } else {
        for (let j = 0; j < shot.effects.length; j++) {
          const eff = shot.effects[j];
          if (!VALID_EFFECT_INTENTS.includes(eff.intent)) {
            errors.push(`${prefix}: effects[${j}].intent invalid: ${eff.intent}`);
          }
          if (!eff.resourceId || typeof eff.resourceId !== "string") {
            errors.push(`${prefix}: effects[${j}].resourceId missing`);
          }
          if (!eff.reason || typeof eff.reason !== "string") {
            errors.push(`${prefix}: effects[${j}].reason missing`);
          }
        }
      }
      if (!shot.colorDirection || typeof shot.colorDirection !== "object") {
        errors.push(`${prefix}: missing or invalid colorDirection`);
      } else {
        const cd = shot.colorDirection;
        if (!VALID_COLOR_INTENTS.includes(cd.intent)) {
          errors.push(`${prefix}: colorDirection.intent invalid: ${cd.intent}`);
        }
        if (!cd.lutCategory || typeof cd.lutCategory !== "string") {
          errors.push(`${prefix}: colorDirection.lutCategory missing`);
        }
      }
      if (shot.dialogueRef !== null && shot.dialogueRef !== undefined) {
        if (typeof shot.dialogueRef !== "string") {
          errors.push(`${prefix}: dialogueRef must be string or null`);
        }
      }
      if (!shot.rationale || typeof shot.rationale !== "string") {
        errors.push(`${prefix}: rationale missing or not string`);
      }
      if (typeof shot.confidence !== "number" || shot.confidence < 0 || shot.confidence > 1) {
        errors.push(`${prefix}: confidence must be in [0, 1]`);
      }
      if (!Array.isArray(shot.unresolved)) {
        errors.push(`${prefix}: unresolved must be array`);
      }
    }
  }

  // Rejections array
  if (!Array.isArray(plan.rejections)) {
    errors.push("rejections must be an array");
  } else {
    for (let i = 0; i < plan.rejections.length; i++) {
      const rej = plan.rejections[i];
      const prefix = `rejections[${i}]`;
      if (!rej || typeof rej !== "object") {
        errors.push(`${prefix}: must be an object`);
        continue;
      }
      if (!rej.sourceShotId || typeof rej.sourceShotId !== "string") {
        errors.push(`${prefix}: missing or invalid sourceShotId`);
      }
      if (!rej.reason || typeof rej.reason !== "string") {
        errors.push(`${prefix}: reason missing`);
      }
      if (typeof rej.score !== "number" || rej.score < 0 || rej.score > 1) {
        errors.push(`${prefix}: score must be in [0, 1]`);
      }
    }
  }

  // Continuity array
  if (!Array.isArray(plan.continuity)) {
    errors.push("continuity must be an array");
  } else {
    for (let i = 0; i < plan.continuity.length; i++) {
      const cont = plan.continuity[i];
      const prefix = `continuity[${i}]`;
      if (!cont || typeof cont !== "object") {
        errors.push(`${prefix}: must be an object`);
        continue;
      }
      if (!Array.isArray(cont.between) || cont.between.length !== 2) {
        errors.push(`${prefix}: between must be array of exactly 2 shotIds`);
      } else {
        for (const sid of cont.between) {
          if (typeof sid !== "string") {
            errors.push(`${prefix}: between entries must be strings`);
          }
        }
      }
      if (!VALID_CONTINUITY_TYPES.includes(cont.type)) {
        errors.push(`${prefix}: type invalid: ${cont.type}. Valid: ${VALID_CONTINUITY_TYPES.join(", ")}`);
      }
      if (!VALID_CONTINUITY_STATUSES.includes(cont.status)) {
        errors.push(`${prefix}: status invalid: ${cont.status}. Valid: ${VALID_CONTINUITY_STATUSES.join(", ")}`);
      }
    }
  }

  // Coverage checks
  if (!plan.coverageChecks || typeof plan.coverageChecks !== "object") {
    errors.push("Missing or invalid coverageChecks");
  } else {
    const cc = plan.coverageChecks;
    const requiredChecks = [
      "recordRangesContiguous", "recordCoversTotal", "allSourceRangesInBounds",
      "allAnchorsResolve", "noIneligibleSource", "rejectionsJustified"
    ];
    for (const check of requiredChecks) {
      if (typeof cc[check] !== "boolean") {
        errors.push(`coverageChecks.${check} must be boolean`);
      }
    }
  }

  // Assumptions
  if (!Array.isArray(plan.assumptions)) {
    errors.push("assumptions must be an array");
  } else {
    for (let i = 0; i < plan.assumptions.length; i++) {
      const a = plan.assumptions[i];
      if (!a.field || !a.assumption || !a.basis || !a.riskIfWrong) {
        errors.push(`assumptions[${i}]: missing required fields`);
      }
    }
  }

  // Open questions
  if (!Array.isArray(plan.openQuestions)) {
    errors.push("openQuestions must be an array");
  } else {
    for (let i = 0; i < plan.openQuestions.length; i++) {
      const q = plan.openQuestions[i];
      if (!q.question || typeof q.blocking !== "boolean" || !q.whyItMatters) {
        errors.push(`openQuestions[${i}]: missing required fields`);
      }
    }
  }

  // Blocking issues
  if (!Array.isArray(plan.blockingIssues)) {
    errors.push("blockingIssues must be an array");
  } else {
    for (let i = 0; i < plan.blockingIssues.length; i++) {
      const b = plan.blockingIssues[i];
      if (!b.code || !b.description || !b.requiredToProceed) {
        errors.push(`blockingIssues[${i}]: missing required fields`);
      }
    }
  }

  // Conflicts
  if (!Array.isArray(plan.conflicts)) {
    errors.push("conflicts must be an array");
  } else {
    for (let i = 0; i < plan.conflicts.length; i++) {
      const c = plan.conflicts[i];
      if (!c.between || !c.description || !VALID_CONFLICT_RESOLUTION.includes(c.resolution)) {
        errors.push(`conflicts[${i}]: missing required fields or invalid resolution`);
      }
    }
  }

  return { valid: errors.length === 0, errors };
}

/**
 * Validates cross-reference integrity: every shot's sourceShotId exists in MediaIndex
 * and sourceRange is within the shot's boundaries.
 * This requires loading the referenced MediaIndex.
 * @param {object} plan - Validated EditorialPlan
 * @param {object} mediaIndex - MediaIndex object (from probe.mjs)
 * @returns {{valid: boolean, errors: string[]}}
 */
export function validateEditorialPlanAgainstMediaIndex(plan, mediaIndex) {
  const errors = [];

  if (!mediaIndex || !mediaIndex.shots) {
    errors.push("MediaIndex missing or has no shots");
    return { valid: false, errors };
  }

  // Build lookup maps
  const shotsById = new Map();
  const shotsBySource = new Map();
  const planShotIds = new Set();
  for (const shot of mediaIndex.shots) {
    shotsById.set(shot.shotId, shot);
    if (!shotsBySource.has(shot.sourceAssetId)) {
      shotsBySource.set(shot.sourceAssetId, []);
    }
    shotsBySource.get(shot.sourceAssetId).push(shot);
  }
  for (const shot of plan.shots) {
    planShotIds.add(shot.shotId);
  }

  const sourceDurations = new Map();
  for (const source of mediaIndex.sources) {
    // Probe writes durationSeconds (production MediaIndex shape).
    sourceDurations.set(source.assetId, source.durationSeconds ?? source.duration);
  }

  // Validate each shot
  for (const shot of plan.shots) {
    const prefix = `shot ${shot.shotId}`;

    // Check sourceShotId exists in MediaIndex
    const sourceShot = shotsById.get(shot.sourceShotId);
    if (!sourceShot) {
      errors.push(`${prefix}: sourceShotId "${shot.sourceShotId}" not found in MediaIndex`);
      continue;
    }

    // Check sourceRange is within source shot boundaries
    const sourceDuration = sourceDurations.get(sourceShot.sourceAssetId) || 0;
    if (shot.sourceRange.inSeconds < sourceShot.startSeconds - 0.001) {
      errors.push(`${prefix}: sourceRange.inSeconds (${shot.sourceRange.inSeconds}) before source shot start (${sourceShot.startSeconds})`);
    }
    if (shot.sourceRange.outSeconds > sourceShot.endSeconds + 0.001) {
      errors.push(`${prefix}: sourceRange.outSeconds (${shot.sourceRange.outSeconds}) after source shot end (${sourceShot.endSeconds})`);
    }
    if (shot.sourceRange.outSeconds > sourceDuration + 0.001) {
      errors.push(`${prefix}: sourceRange.outSeconds (${shot.sourceRange.outSeconds}) exceeds source duration (${sourceDuration})`);
    }

    // Check recordRange is within timeline totalFrames
    if (shot.recordRange.outFrame > plan.timeline.totalFrames) {
      errors.push(`${prefix}: recordRange.outFrame (${shot.recordRange.outFrame}) exceeds timeline totalFrames (${plan.timeline.totalFrames})`);
    }
  }

  // Validate continuity references
  for (const cont of plan.continuity) {
    for (const sid of cont.between) {
      if (!planShotIds.has(sid)) {
        errors.push(`continuity: references unknown shotId "${sid}"`);
      }
    }
  }

  // Validate coverage checks against actual data
  if (plan.coverageChecks) {
    const cc = plan.coverageChecks;

    // recordRangesContiguous: check shots are contiguous in recordRange
    if (plan.shots.length > 1) {
      const sortedShots = [...plan.shots].sort((a, b) => a.recordRange.inFrame - b.recordRange.inFrame);
      let contiguous = true;
      for (let i = 1; i < sortedShots.length; i++) {
        if (sortedShots[i].recordRange.inFrame !== sortedShots[i - 1].recordRange.outFrame) {
          contiguous = false;
          break;
        }
      }
      if (contiguous !== cc.recordRangesContiguous) {
        errors.push(`coverageChecks.recordRangesContiguous mismatch: computed ${contiguous}, declared ${cc.recordRangesContiguous}`);
      }
    }

    // recordCoversTotal: first shot starts at 0, last ends at totalFrames
    if (plan.shots.length > 0) {
      const sortedShots = [...plan.shots].sort((a, b) => a.recordRange.inFrame - b.recordRange.inFrame);
      const coversTotal = sortedShots[0].recordRange.inFrame === 0 &&
                          sortedShots[sortedShots.length - 1].recordRange.outFrame === plan.timeline.totalFrames;
      if (coversTotal !== cc.recordCoversTotal) {
        errors.push(`coverageChecks.recordCoversTotal mismatch: computed ${coversTotal}, declared ${cc.recordCoversTotal}`);
      }
    }

    // allSourceRangesInBounds: validated above per-shot
    // allAnchorsResolve: would need AudioAnalysis to verify
    // noIneligibleSource: would need rights validation
    // rejectionsJustified: every rejection has a reason and score < threshold
    if (plan.rejections.length > 0) {
      const allJustified = plan.rejections.every(r => r.reason && typeof r.reason === "string" && r.reason.length > 0 && typeof r.score === "number");
      if (allJustified !== cc.rejectionsJustified) {
        errors.push(`coverageChecks.rejectionsJustified mismatch: computed ${allJustified}, declared ${cc.rejectionsJustified}`);
      }
    }
  }

  return { valid: errors.length === 0, errors };
}

/**
 * Validates cross-reference integrity against AudioAnalysis.
 * @param {object} plan - Validated EditorialPlan
 * @param {object} audioAnalysis - AudioAnalysis object (from audio.mjs)
 * @returns {{valid: boolean, errors: string[]}}
 */
export function validateEditorialPlanAgainstAudioAnalysis(plan, audioAnalysis) {
  const errors = [];

  if (!audioAnalysis || !audioAnalysis.payload) {
    errors.push("AudioAnalysis missing or has no payload");
    return { valid: false, errors };
  }

  const payload = audioAnalysis.payload;

  // Validate musicRelation anchors resolve to actual events
  for (const shot of plan.shots) {
    if (shot.musicRelation) {
      const mr = shot.musicRelation;
      const prefix = `shot ${shot.shotId} musicRelation`;

      if (mr.analysisId !== audioAnalysis.analysisId) {
        errors.push(`${prefix}: analysisId mismatch (${mr.analysisId} vs ${audioAnalysis.analysisId})`);
        continue;
      }

      const anchor = mr.anchor;
      let events = [];
      switch (anchor.eventType) {
        case "downbeat":
          events = payload.downbeats;
          break;
        case "beat":
          events = payload.beats;
          break;
        case "onset":
          events = payload.onsets;
          break;
        case "section-start":
          events = payload.sections.map(s => ({ t: s.start }));
          break;
        case "section-end":
          events = payload.sections.map(s => ({ t: s.end }));
          break;
        case "peak":
          // Peak events from energy curve
          events = payload.events || [];
          break;
      }

      if (!events[anchor.eventIndex]) {
        errors.push(`${prefix}: ${anchor.eventType} eventIndex ${anchor.eventIndex} out of bounds (${events.length} events)`);
      } else {
        const event = events[anchor.eventIndex];
        const eventTime = event.t || event.start || event.end;
        if (typeof eventTime === "number") {
          // Check if resolvedFrame matches eventTime at timeline frameRate
          const expectedFrame = Math.round(eventTime * plan.timeline.frameRate);
          if (Math.abs(anchor.resolvedFrame - expectedFrame) > anchor.toleranceFrames) {
            errors.push(`${prefix}: resolvedFrame ${anchor.resolvedFrame} deviates from event time ${eventTime}s (expected frame ${expectedFrame}) beyond tolerance ${anchor.toleranceFrames}`);
          }
        }
      }
    }
  }

  return { valid: errors.length === 0, errors };
}

/**
 * Loads and validates an EditorialPlan from file.
 * @param {string} filePath - Absolute path to EditorialPlan JSON
 * @returns {Promise<object>} Validated EditorialPlan object
 */
export async function loadEditorialPlan(filePath) {
  const plan = await readJSON(filePath);
  const validation = validateEditorialPlan(plan, filePath);
  if (!validation.valid) {
    const err = new Error(`Invalid EditorialPlan: ${validation.errors.join("; ")}`);
    err.code = "EDITORIAL_PLAN_INVALID";
    err.details = { filePath, errors: validation.errors };
    throw err;
  }
  return plan;
}

/**
 * Saves an EditorialPlan to file with atomic write.
 * @param {object} plan - EditorialPlan object
 * @param {string} outputPath - Output file path
 * @returns {Promise<void>}
 */
export async function saveEditorialPlan(plan, outputPath) {
  const validation = validateEditorialPlan(plan, outputPath);
  if (!validation.valid) {
    throw new Error(`Invalid EditorialPlan: ${validation.errors.join("; ")}`);
  }

  const { writeJSON } = await import("../cli/utils/paths.mjs");
  await writeJSON(outputPath, plan, { dryRun: false });
}