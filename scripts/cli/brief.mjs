/**
 * VisualSkills CLI — Brief intake operations.
 *
 * Implements IntakeBrief 1.0 schema from prompts/01-intake.md:
 * - createBrief: creates intake.json from structured input
 * - loadBrief: reads and validates existing brief
 * - saveBrief: atomic write with validation
 * - validateBrief: validates brief structure and invariants
 *
 * Invariants enforced:
 * - Schema version 1.0
 * - Required fields present
 * - Enum values valid per vocabulary
 * - Delivery profiles reference config/delivery-profiles.json
 * - Aspects reference profiles/aspects.json
 * - Palette IDs reference audio/palettes.json
 * - Permitted uses reference config/audio-policy.json
 * - Deterministic serialization (sorted keys, stable ordering)
 *
 * @module scripts/cli/brief
 */

import { readJSON, writeJSON, fileExists } from "./utils/paths.mjs";
import { resolve } from "node:path";
import { ERROR_CODES } from "./utils/errors.mjs";

export const BRIEF_SCHEMA_VERSION = "1.0";

// Valid enum values from architecture vocabularies
const VALID_STATUSES = ["complete", "complete-with-assumptions", "blocked"];
const VALID_WORKING_MODES = ["autonomous", "assisted"];
const VALID_SOURCE_TYPES = ["brief", "call", "website", "deck", "conversation", "other"];
const VALID_CLAIM_STATUS = ["unverified"];
const VALID_DELIVERY_CLASS = ["final"];
const VALID_PREVIEW_CLASS = ["preview"];
const VALID_ASSET_KINDS = ["footage", "ui-capture", "photo", "logo", "font", "audio", "document", "other"];
const VALID_RIGHTS_INFO = ["none-provided", "stated-by-requester", "documentation-supplied"];
const VALID_VOICEOVER = ["none", "supplied-recording", "requested-tts", "undecided"];
const VALID_BLOCKING = [true, false];
const VALID_CONFLICT_RESOLUTION = ["unresolved", "resolved"];

// Valid aspect ratio IDs from profiles/aspects.json
const VALID_ASPECTS = ["16:9", "9:16", "1:1", "4:5", "21:9", "4:3"];

// Valid style IDs from profiles/styles.json
const VALID_STYLES = [
  "clean-minimal", "modern-technology", "corporate-professional", "energetic-bold",
  "cinematic-story", "documentary-authentic", "playful-approachable"
];

// Valid palette IDs from audio/palettes.json
const VALID_PALETTES = [
  "premium-luxury", "modern-technology", "corporate-trustworthy", "energetic-high-impact",
  "cinematic-dramatic", "minimal-elegant", "playful-upbeat", "documentary-authentic",
  "calm-wellness", "suspense-tension"
];

// Valid permitted uses from config/audio-policy.json
const VALID_PERMITTED_USES = [
  "internal-testing", "development-preview", "personal", "editorial", "organic-social",
  "commercial-content", "commercial-advertising", "paid-social-advertising",
  "broadcast-advertising", "client-work", "redistribution", "modification", "synchronisation"
];

// Valid delivery profile IDs from config/delivery-profiles.json
const VALID_DELIVERY_PROFILES = [
  "social-vertical-1080p", "social-landscape-1080p", "broadcast-landscape-1080p",
  "preview-vertical-720p", "preview-landscape-720p"
];

/**
 * Validates brief structure and invariants.
 * @param {object} brief - Parsed brief object
 * @param {string} briefPath - Absolute brief path (for error context)
 * @returns {object} Validated brief (may be normalized)
 * @throws {Error} With appropriate error code
 */
export function validateBrief(brief, briefPath) {
  if (!brief || typeof brief !== "object") {
    const err = new Error("Brief must be an object");
    err.code = ERROR_CODES.MANIFEST_INVALID; // Reuse existing code for invalid structure
    err.details = { briefPath, reason: "not-an-object" };
    throw err;
  }

  if (brief.intakeSchemaVersion !== BRIEF_SCHEMA_VERSION) {
    const err = new Error(`Unsupported brief schemaVersion: ${brief.intakeSchemaVersion}. Expected ${BRIEF_SCHEMA_VERSION}`);
    err.code = ERROR_CODES.MANIFEST_INVALID;
    err.details = { briefPath, found: brief.intakeSchemaVersion, expected: BRIEF_SCHEMA_VERSION };
    throw err;
  }

  // Required top-level fields
  if (!VALID_STATUSES.includes(brief.status)) {
    const err = new Error(`Invalid status: ${brief.status}. Valid: ${VALID_STATUSES.join(", ")}`);
    err.code = ERROR_CODES.MANIFEST_INVALID;
    err.details = { briefPath, field: "status", value: brief.status };
    throw err;
  }

  // Validate project
  if (!brief.project || typeof brief.project !== "object") {
    const err = new Error("Brief missing or invalid project");
    err.code = ERROR_CODES.MANIFEST_INVALID;
    err.details = { briefPath, reason: "missing-project" };
    throw err;
  }
  if (!VALID_WORKING_MODES.includes(brief.project.workingMode)) {
    const err = new Error(`Invalid workingMode: ${brief.project.workingMode}. Valid: ${VALID_WORKING_MODES.join(", ")}`);
    err.code = ERROR_CODES.MANIFEST_INVALID;
    err.details = { briefPath, field: "project.workingMode", value: brief.project.workingMode };
    throw err;
  }

  // Validate client
  if (!brief.client || typeof brief.client !== "object") {
    const err = new Error("Brief missing or invalid client");
    err.code = ERROR_CODES.MANIFEST_INVALID;
    err.details = { briefPath, reason: "missing-client" };
    throw err;
  }

  // Validate product
  if (!brief.product || typeof brief.product !== "object") {
    const err = new Error("Brief missing or invalid product");
    err.code = ERROR_CODES.MANIFEST_INVALID;
    err.details = { briefPath, reason: "missing-product" };
    throw err;
  }
  if (typeof brief.product.isPlaceholder !== "boolean") {
    const err = new Error("product.isPlaceholder must be boolean");
    err.code = ERROR_CODES.MANIFEST_INVALID;
    err.details = { briefPath, field: "product.isPlaceholder", value: brief.product.isPlaceholder };
    throw err;
  }

  // Validate objective
  if (!brief.objective || typeof brief.objective !== "object") {
    const err = new Error("Brief missing or invalid objective");
    err.code = ERROR_CODES.MANIFEST_INVALID;
    err.details = { briefPath, reason: "missing-objective" };
    throw err;
  }

  // Validate audience
  if (!brief.audience || typeof brief.audience !== "object") {
    const err = new Error("Brief missing or invalid audience");
    err.code = ERROR_CODES.MANIFEST_INVALID;
    err.details = { briefPath, reason: "missing-audience" };
    throw err;
  }

  // Validate message
  if (!brief.message || typeof brief.message !== "object") {
    const err = new Error("Brief missing or invalid message");
    err.code = ERROR_CODES.MANIFEST_INVALID;
    err.details = { briefPath, reason: "missing-message" };
    throw err;
  }

  // Validate claimCandidates
  if (!Array.isArray(brief.claimCandidates)) {
    const err = new Error("claimCandidates must be an array");
    err.code = ERROR_CODES.MANIFEST_INVALID;
    err.details = { briefPath, reason: "claimCandidates-not-array" };
    throw err;
  }
  for (let i = 0; i < brief.claimCandidates.length; i++) {
    const claim = brief.claimCandidates[i];
    if (!claim || typeof claim !== "object") {
      const err = new Error(`claimCandidates[${i}] must be an object`);
      err.code = ERROR_CODES.MANIFEST_INVALID;
      err.details = { briefPath, index: i, reason: "not-an-object" };
      throw err;
    }
    if (!claim.id || typeof claim.id !== "string") {
      const err = new Error(`claimCandidates[${i}] missing or invalid id`);
      err.code = ERROR_CODES.MANIFEST_INVALID;
      err.details = { briefPath, index: i, field: "id" };
      throw err;
    }
    if (!VALID_SOURCE_TYPES.includes(claim.sourceType)) {
      const err = new Error(`claimCandidates[${i}] invalid sourceType: ${claim.sourceType}. Valid: ${VALID_SOURCE_TYPES.join(", ")}`);
      err.code = ERROR_CODES.MANIFEST_INVALID;
      err.details = { briefPath, index: i, field: "sourceType", value: claim.sourceType };
      throw err;
    }
    if (claim.status !== "unverified") {
      const err = new Error(`claimCandidates[${i}] status must be "unverified"`);
      err.code = ERROR_CODES.MANIFEST_INVALID;
      err.details = { briefPath, index: i, field: "status", value: claim.status };
      throw err;
    }
  }

  // Validate production
  if (!brief.production || typeof brief.production !== "object") {
    const err = new Error("Brief missing or invalid production");
    err.code = ERROR_CODES.MANIFEST_INVALID;
    err.details = { briefPath, reason: "missing-production" };
    throw err;
  }

  // Validate aspects
  if (!Array.isArray(brief.production.aspects)) {
    const err = new Error("production.aspects must be an array");
    err.code = ERROR_CODES.MANIFEST_INVALID;
    err.details = { briefPath, reason: "aspects-not-array" };
    throw err;
  }
  for (const aspect of brief.production.aspects) {
    if (!VALID_ASPECTS.includes(aspect)) {
      const err = new Error(`Invalid aspect: ${aspect}. Valid: ${VALID_ASPECTS.join(", ")}`);
      err.code = ERROR_CODES.MANIFEST_INVALID;
      err.details = { briefPath, field: "production.aspects", value: aspect };
      throw err;
    }
  }

  // Validate styleHints
  if (!Array.isArray(brief.production.styleHints)) {
    const err = new Error("production.styleHints must be an array");
    err.code = ERROR_CODES.MANIFEST_INVALID;
    err.details = { briefPath, reason: "styleHints-not-array" };
    throw err;
  }
  for (const style of brief.production.styleHints) {
    if (!VALID_STYLES.includes(style)) {
      const err = new Error(`Invalid styleHint: ${style}. Valid: ${VALID_STYLES.join(", ")}`);
      err.code = ERROR_CODES.MANIFEST_INVALID;
      err.details = { briefPath, field: "production.styleHints", value: style };
      throw err;
    }
  }

  // Validate deliverables
  if (!Array.isArray(brief.deliverables)) {
    const err = new Error("deliverables must be an array");
    err.code = ERROR_CODES.MANIFEST_INVALID;
    err.details = { briefPath, reason: "deliverables-not-array" };
    throw err;
  }
  for (let i = 0; i < brief.deliverables.length; i++) {
    const d = brief.deliverables[i];
    if (!d || typeof d !== "object") {
      const err = new Error(`deliverables[${i}] must be an object`);
      err.code = ERROR_CODES.MANIFEST_INVALID;
      err.details = { briefPath, index: i, reason: "not-an-object" };
      throw err;
    }
    if (!VALID_ASPECTS.includes(d.aspect)) {
      const err = new Error(`deliverables[${i}] invalid aspect: ${d.aspect}. Valid: ${VALID_ASPECTS.join(", ")}`);
      err.code = ERROR_CODES.MANIFEST_INVALID;
      err.details = { briefPath, index: i, field: "aspect", value: d.aspect };
      throw err;
    }
    if (!VALID_DELIVERY_PROFILES.includes(d.deliveryProfileId)) {
      const err = new Error(`deliverables[${i}] invalid deliveryProfileId: ${d.deliveryProfileId}. Valid: ${VALID_DELIVERY_PROFILES.join(", ")}`);
      err.code = ERROR_CODES.MANIFEST_INVALID;
      err.details = { briefPath, index: i, field: "deliveryProfileId", value: d.deliveryProfileId };
      throw err;
    }
    if (d.deliveryClass !== "final") {
      const err = new Error(`deliverables[${i}] deliveryClass must be "final"`);
      err.code = ERROR_CODES.MANIFEST_INVALID;
      err.details = { briefPath, index: i, field: "deliveryClass", value: d.deliveryClass };
      throw err;
    }
  }

  // Validate previewProfiles
  if (!Array.isArray(brief.previewProfiles)) {
    const err = new Error("previewProfiles must be an array");
    err.code = ERROR_CODES.MANIFEST_INVALID;
    err.details = { briefPath, reason: "previewProfiles-not-array" };
    throw err;
  }
  for (let i = 0; i < brief.previewProfiles.length; i++) {
    const p = brief.previewProfiles[i];
    if (!p || typeof p !== "object") {
      const err = new Error(`previewProfiles[${i}] must be an object`);
      err.code = ERROR_CODES.MANIFEST_INVALID;
      err.details = { briefPath, index: i, reason: "not-an-object" };
      throw err;
    }
    if (!VALID_ASPECTS.includes(p.aspect)) {
      const err = new Error(`previewProfiles[${i}] invalid aspect: ${p.aspect}. Valid: ${VALID_ASPECTS.join(", ")}`);
      err.code = ERROR_CODES.MANIFEST_INVALID;
      err.details = { briefPath, index: i, field: "aspect", value: p.aspect };
      throw err;
    }
    if (!VALID_DELIVERY_PROFILES.includes(p.deliveryProfileId)) {
      const err = new Error(`previewProfiles[${i}] invalid deliveryProfileId: ${p.deliveryProfileId}. Valid: ${VALID_DELIVERY_PROFILES.join(", ")}`);
      err.code = ERROR_CODES.MANIFEST_INVALID;
      err.details = { briefPath, index: i, field: "deliveryProfileId", value: p.deliveryProfileId };
      throw err;
    }
    if (p.deliveryClass !== "preview") {
      const err = new Error(`previewProfiles[${i}] deliveryClass must be "preview"`);
      err.code = ERROR_CODES.MANIFEST_INVALID;
      err.details = { briefPath, index: i, field: "deliveryClass", value: p.deliveryClass };
      throw err;
    }
  }

  // Validate brandAssets
  if (!brief.brandAssets || typeof brief.brandAssets !== "object") {
    const err = new Error("Brief missing or invalid brandAssets");
    err.code = ERROR_CODES.MANIFEST_INVALID;
    err.details = { briefPath, reason: "missing-brandAssets" };
    throw err;
  }

  // Validate suppliedAssets
  if (!Array.isArray(brief.suppliedAssets)) {
    const err = new Error("suppliedAssets must be an array");
    err.code = ERROR_CODES.MANIFEST_INVALID;
    err.details = { briefPath, reason: "suppliedAssets-not-array" };
    throw err;
  }
  for (let i = 0; i < brief.suppliedAssets.length; i++) {
    const a = brief.suppliedAssets[i];
    if (!a || typeof a !== "object") {
      const err = new Error(`suppliedAssets[${i}] must be an object`);
      err.code = ERROR_CODES.MANIFEST_INVALID;
      err.details = { briefPath, index: i, reason: "not-an-object" };
      throw err;
    }
    if (!VALID_ASSET_KINDS.includes(a.kind)) {
      const err = new Error(`suppliedAssets[${i}] invalid kind: ${a.kind}. Valid: ${VALID_ASSET_KINDS.join(", ")}`);
      err.code = ERROR_CODES.MANIFEST_INVALID;
      err.details = { briefPath, index: i, field: "kind", value: a.kind };
      throw err
    }
    if (!VALID_RIGHTS_INFO.includes(a.rightsInformation)) {
      const err = new Error(`suppliedAssets[${i}] invalid rightsInformation: ${a.rightsInformation}. Valid: ${VALID_RIGHTS_INFO.join(", ")}`);
      err.code = ERROR_CODES.MANIFEST_INVALID;
      err.details = { briefPath, index: i, field: "rightsInformation", value: a.rightsInformation };
      throw err;
    }
  }

  // Validate audioIntent
  if (!brief.audioIntent || typeof brief.audioIntent !== "object") {
    const err = new Error("Brief missing or invalid audioIntent");
    err.code = ERROR_CODES.MANIFEST_INVALID;
    err.details = { briefPath, reason: "missing-audioIntent" };
    throw err;
  }
  if (brief.audioIntent.candidatePaletteId !== null && brief.audioIntent.candidatePaletteId !== undefined) {
    if (!VALID_PALETTES.includes(brief.audioIntent.candidatePaletteId)) {
      const err = new Error(`audioIntent.candidatePaletteId invalid: ${brief.audioIntent.candidatePaletteId}. Valid: ${VALID_PALETTES.join(", ")}`);
      err.code = ERROR_CODES.MANIFEST_INVALID;
      err.details = { briefPath, field: "audioIntent.candidatePaletteId", value: brief.audioIntent.candidatePaletteId };
      throw err;
    }
  }
  if (!VALID_VOICEOVER.includes(brief.audioIntent.voiceover)) {
    const err = new Error(`audioIntent.voiceover invalid: ${brief.audioIntent.voiceover}. Valid: ${VALID_VOICEOVER.join(", ")}`);
    err.code = ERROR_CODES.MANIFEST_INVALID;
    err.details = { briefPath, field: "audioIntent.voiceover", value: brief.audioIntent.voiceover };
    throw err;
  }

  // Validate rightsContextDraft
  if (!brief.rightsContextDraft || typeof brief.rightsContextDraft !== "object") {
    const err = new Error("Brief missing or invalid rightsContextDraft");
    err.code = ERROR_CODES.MANIFEST_INVALID;
    err.details = { briefPath, reason: "missing-rightsContextDraft" };
    throw err;
  }
  if (!Array.isArray(brief.rightsContextDraft.intendedUses)) {
    const err = new Error("rightsContextDraft.intendedUses must be an array");
    err.code = ERROR_CODES.MANIFEST_INVALID;
    err.details = { briefPath, reason: "intendedUses-not-array" };
    throw err;
  }
  for (const use of brief.rightsContextDraft.intendedUses) {
    if (!VALID_PERMITTED_USES.includes(use)) {
      const err = new Error(`rightsContextDraft.intendedUses invalid value: ${use}. Valid: ${VALID_PERMITTED_USES.join(", ")}`);
      err.code = ERROR_CODES.MANIFEST_INVALID;
      err.details = { briefPath, field: "rightsContextDraft.intendedUses", value: use };
      throw err;
    }
  }
  if (!Array.isArray(brief.rightsContextDraft.territories)) {
    const err = new Error("rightsContextDraft.territories must be an array");
    err.code = ERROR_CODES.MANIFEST_INVALID;
    err.details = { briefPath, reason: "territories-not-array" };
    throw err;
  }
  if (!Array.isArray(brief.rightsContextDraft.platforms)) {
    const err = new Error("rightsContextDraft.platforms must be an array");
    err.code = ERROR_CODES.MANIFEST_INVALID;
    err.details = { briefPath, reason: "platforms-not-array" };
    throw err;
  }
  if (!Array.isArray(brief.rightsContextDraft.distributionChannels)) {
    const err = new Error("rightsContextDraft.distributionChannels must be an array");
    err.code = ERROR_CODES.MANIFEST_INVALID;
    err.details = { briefPath, reason: "distributionChannels-not-array" };
    throw err;
  }

  // Validate constraints
  if (!brief.constraints || typeof brief.constraints !== "object") {
    const err = new Error("Brief missing or invalid constraints");
    err.code = ERROR_CODES.MANIFEST_INVALID;
    err.details = { briefPath, reason: "missing-constraints" };
    throw err;
  }
  if (!Array.isArray(brief.constraints.legalOrRegulatory)) {
    const err = new Error("constraints.legalOrRegulatory must be an array");
    err.code = ERROR_CODES.MANIFEST_INVALID;
    err.details = { briefPath, reason: "legalOrRegulatory-not-array" };
    throw err;
  }
  if (!Array.isArray(brief.constraints.mandatories)) {
    const err = new Error("constraints.mandatories must be an array");
    err.code = ERROR_CODES.MANIFEST_INVALID;
    err.details = { briefPath, reason: "mandatories-not-array" };
    throw err;
  }
  if (!Array.isArray(brief.constraints.exclusions)) {
    const err = new Error("constraints.exclusions must be an array");
    err.code = ERROR_CODES.MANIFEST_INVALID
    err.details = { briefPath, reason: "exclusions-not-array" };
    throw err;
  }
  if (!Array.isArray(brief.constraints.accessibility)) {
    const err = new Error("constraints.accessibility must be an array");
    err.code = ERROR_CODES.MANIFEST_INVALID;
    err.details = { briefPath, reason: "accessibility-not-array" };
    throw err;
  }

  // Validate references
  if (!Array.isArray(brief.references)) {
    const err = new Error("references must be an array");
    err.code = ERROR_CODES.MANIFEST_INVALID;
    err.details = { briefPath, reason: "references-not-array" };
    throw err;
  }
  for (let i = 0; i < brief.references.length; i++) {
    const r = brief.references[i];
    if (!r || typeof r !== "object") {
      const err = new Error(`references[${i}] must be an object`);
      err.code = ERROR_CODES.MANIFEST_INVALID;
      err.details = { briefPath, index: i, reason: "not-an-object" };
      throw err;
    }
    if (r.copyFootageOrAssets !== false) {
      const err = new Error(`references[${i}].copyFootageOrAssets must be false`);
      err.code = ERROR_CODES.MANIFEST_INVALID;
      err.details = { briefPath, index: i, field: "copyFootageOrAssets", value: r.copyFootageOrAssets };
      throw err;
    }
  }

  // Validate assumptions
  if (!Array.isArray(brief.assumptions)) {
    const err = new Error("assumptions must be an array");
    err.code = ERROR_CODES.MANIFEST_INVALID;
    err.details = { briefPath, reason: "assumptions-not-array" };
    throw err;
  }
  for (let i = 0; i < brief.assumptions.length; i++) {
    const a = brief.assumptions[i];
    if (!a || typeof a !== "object") {
      const err = new Error(`assumptions[${i}] must be an object`);
      err.code = ERROR_CODES.MANIFEST_INVALID;
      err.details = { briefPath, index: i, reason: "not-an-object" };
      throw err;
    }
    if (!a.field || !a.assumption || !a.basis || !a.riskIfWrong) {
      const err = new Error(`assumptions[${i}] missing required fields: field, assumption, basis, riskIfWrong`);
      err.code = ERROR_CODES.MANIFEST_INVALID;
      err.details = { briefPath, index: i };
      throw err;
    }
  }

  // Validate openQuestions
  if (!Array.isArray(brief.openQuestions)) {
    const err = new Error("openQuestions must be an array");
    err.code = ERROR_CODES.MANIFEST_INVALID;
    err.details = { briefPath, reason: "openQuestions-not-array" };
    throw err;
  }
  for (let i = 0; i < brief.openQuestions.length; i++) {
    const q = brief.openQuestions[i];
    if (!q || typeof q !== "object") {
      const err = new Error(`openQuestions[${i}] must be an object`);
      err.code = ERROR_CODES.MANIFEST_INVALID;
      err.details = { briefPath, index: i, reason: "not-an-object" };
      throw err;
    }
    if (!q.question || typeof q.blocking !== "boolean" || !q.whyItMatters) {
      const err = new Error(`openQuestions[${i}] missing required fields: question, blocking, whyItMatters`);
      err.code = ERROR_CODES.MANIFEST_INVALID;
      err.details = { briefPath, index: i };
      throw err;
    }
  }

  // Validate blockingIssues
  if (!Array.isArray(brief.blockingIssues)) {
    const err = new Error("blockingIssues must be an array");
    err.code = ERROR_CODES.MANIFEST_INVALID;
    err.details = { briefPath, reason: "blockingIssues-not-array" };
    throw err;
  }
  for (let i = 0; i < brief.blockingIssues.length; i++) {
    const b = brief.blockingIssues[i];
    if (!b || typeof b !== "object") {
      const err = new Error(`blockingIssues[${i}] must be an object`);
      err.code = ERROR_CODES.MANIFEST_INVALID;
      err.details = { briefPath, index: i, reason: "not-an-object" };
      throw err;
    }
    if (!b.code || !b.description || !b.requiredToProceed) {
      const err = new Error(`blockingIssues[${i}] missing required fields: code, description, requiredToProceed`);
      err.code = ERROR_CODES.MANIFEST_INVALID;
      err.details = { briefPath, index: i };
      throw err;
    }
  }

  // Validate conflicts
  if (!Array.isArray(brief.conflicts)) {
    const err = new Error("conflicts must be an array");
    err.code = ERROR_CODES.MANIFEST_INVALID;
    err.details = { briefPath, reason: "conflicts-not-array" };
    throw err;
  }
  for (let i = 0; i < brief.conflicts.length; i++) {
    const c = brief.conflicts[i];
    if (!c || typeof c !== "object") {
      const err = new Error(`conflicts[${i}] must be an object`);
      err.code = ERROR_CODES.MANIFEST_INVALID;
      err.details = { briefPath, index: i, reason: "not-an-object" };
      throw err;
    }
    if (!c.between || !c.description || !VALID_CONFLICT_RESOLUTION.includes(c.resolution)) {
      const err = new Error(`conflicts[${i}] missing required fields: between, description, resolution (unresolved|resolved)`);
      err.code = ERROR_CODES.MANIFEST_INVALID;
      err.details = { briefPath, index: i };
      throw err;
    }
  }

  return brief;
}

/**
 * Creates a new brief with default structure from structured input.
 * @param {object} input - Structured input matching IntakeBrief shape
 * @param {string} briefPath - Absolute brief path
 * @param {boolean} dryRun - If true, skip actual write
 * @param {string} [timestamp] - Optional ISO timestamp for deterministic output
 * @returns {Promise<object>} Created brief object
 */
export async function createBrief(input, briefPath, dryRun = false, timestamp) {
  // Validate input before writing
  const validated = validateBrief(input, briefPath);

  await writeJSON(briefPath, validated, { dryRun });

  return validated;
}

/**
 * Loads and validates an existing brief.
 * @param {string} briefPath - Absolute brief path
 * @returns {Promise<object>} Validated brief object
 */
export async function loadBrief(briefPath) {
  const brief = await readJSON(briefPath);
  return validateBrief(brief, briefPath);
}

/**
 * Saves a brief atomically after validation.
 * @param {string} briefPath - Absolute brief path
 * @param {object} brief - Brief object to save
 * @param {boolean} dryRun - If true, skip actual write
 * @returns {Promise<void>}
 */
export async function saveBrief(briefPath, brief, dryRun = false) {
  const validated = validateBrief(brief, briefPath);
  await writeJSON(briefPath, validated, { dryRun });
}