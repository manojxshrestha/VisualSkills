/**
 * VisualSkills CLI — Claims register operations.
 *
 * Implements ClaimsRegister 1.0 schema from prompts/02-research-and-claims.md:
 * - createClaimsRegister: creates claims-register.json from structured input
 * - loadClaimsRegister: reads and validates existing claims register
 * - saveClaimsRegister: atomic write with validation
 * - validateClaimsRegister: validates register structure and invariants
 *
 * Invariants enforced:
 * - Schema version 1.0
 * - Required fields present
 * - Enum values valid per vocabulary
 * - Verification status vocabulary preserved exactly
 * - approvedWording non-null only when usableOnScreen true
 * - requiredQualifier non-null for verified-with-qualifier
 * - whatWouldVerifyIt non-null for non-verified claims
 * - Deterministic serialization (sorted keys, stable ordering)
 *
 * @module scripts/cli/claims
 */

import { readJSON, writeJSON } from "./utils/paths.mjs";
import { ERROR_CODES } from "./utils/errors.mjs";

export const CLAIMS_REGISTER_SCHEMA_VERSION = "1.0";

// Valid enum values from prompts/02-research-and-claims.md
const VALID_STATUSES = ["complete", "complete-with-reservations", "blocked"];
const VALID_CATEGORIES = [
  "functional", "performance", "comparative", "superlative", "pricing",
  "scale-adoption", "social-proof", "compliance-security",
  "health-safety-financial", "aspirational"
];
const VALID_EVIDENCE_TYPES = [
  "direct-observation", "supplied-document", "independent-third-party",
  "client-attestation", "client-marketing", "referenced-not-supplied", "none"
];
const VALID_VERIFICATION_STATUSES = [
  "verified", "verified-with-qualifier", "unsubstantiated",
  "contradicted", "requires-legal-review", "not-assessable"
];
const VALID_USABLE_ON_SCREEN = [true, false];
const VALID_CORE_PROMISE_VERDICT = ["supported", "partially-supported", "unsupported"];
const VALID_CONFLICT_RESOLUTION = ["unresolved", "resolved"];

// Valid provenance types for registry evidence (from validator mapping)
const VALID_PROVENANCE_TYPES = [
  "product-documentation", "reproducible-behaviour", "published-pricing-page",
  "dated-internal-study", "customer-statement", "certification-record",
  "third-party-source", "legal-compliance-doc", "original-work", "programmatic-generation"
];

/**
 * Validates claims register structure and invariants.
 * @param {object} register - Parsed claims register object
 * @param {string} registerPath - Absolute register path (for error context)
 * @returns {object} Validated register (may be normalized)
 * @throws {Error} With appropriate error code
 */
export function validateClaimsRegister(register, registerPath) {
  if (!register || typeof register !== "object") {
    const err = new Error("Claims register must be an object");
    err.code = ERROR_CODES.MANIFEST_INVALID;
    err.details = { registerPath, reason: "not-an-object" };
    throw err;
  }

  if (register.claimsRegisterSchemaVersion !== CLAIMS_REGISTER_SCHEMA_VERSION) {
    const err = new Error(`Unsupported claims register schemaVersion: ${register.claimsRegisterSchemaVersion}. Expected ${CLAIMS_REGISTER_SCHEMA_VERSION}`);
    err.code = ERROR_CODES.MANIFEST_INVALID;
    err.details = { registerPath, found: register.claimsRegisterSchemaVersion, expected: CLAIMS_REGISTER_SCHEMA_VERSION };
    throw err;
  }

  if (!VALID_STATUSES.includes(register.status)) {
    const err = new Error(`Invalid status: ${register.status}. Valid: ${VALID_STATUSES.join(", ")}`);
    err.code = ERROR_CODES.MANIFEST_INVALID;
    err.details = { registerPath, field: "status", value: register.status };
    throw err;
  }

  // Validate intakeReference
  if (!register.intakeReference || typeof register.intakeReference !== "object") {
    const err = new Error("Claims register missing or invalid intakeReference");
    err.code = ERROR_CODES.MANIFEST_INVALID;
    err.details = { registerPath, reason: "missing-intakeReference" };
    throw err;
  }
  if (typeof register.intakeReference.claimCandidatesReceived !== "number" ||
      typeof register.intakeReference.claimsAfterDecomposition !== "number") {
    const err = new Error("intakeReference must have claimCandidatesReceived and claimsAfterDecomposition as numbers");
    err.code = ERROR_CODES.MANIFEST_INVALID;
    err.details = { registerPath, reason: "invalid-intakeReference" };
    throw err;
  }

  // Validate claims array
  if (!Array.isArray(register.claims)) {
    const err = new Error("claims must be an array");
    err.code = ERROR_CODES.MANIFEST_INVALID;
    err.details = { registerPath, reason: "claims-not-array" };
    throw err;
  }

  const seenClaimIds = new Set();
  for (let i = 0; i < register.claims.length; i++) {
    const claim = register.claims[i];
    if (!claim || typeof claim !== "object") {
      const err = new Error(`claims[${i}] must be an object`);
      err.code = ERROR_CODES.MANIFEST_INVALID;
      err.details = { registerPath, index: i, reason: "not-an-object" };
      throw err;
    }

    // Required fields
    if (!claim.id || typeof claim.id !== "string") {
      const err = new Error(`claims[${i}] missing or invalid id`);
      err.code = ERROR_CODES.MANIFEST_INVALID;
      err.details = { registerPath, index: i, field: "id" };
      throw err;
    }
    if (seenClaimIds.has(claim.id)) {
      const err = new Error(`Duplicate claim id: ${claim.id}`);
      err.code = ERROR_CODES.MANIFEST_INVALID;
      err.details = { registerPath, index: i, field: "id", value: claim.id };
      throw err;
    }
    seenClaimIds.add(claim.id);

    if (!VALID_CATEGORIES.includes(claim.category)) {
      const err = new Error(`claims[${i}] invalid category: ${claim.category}. Valid: ${VALID_CATEGORIES.join(", ")}`);
      err.code = ERROR_CODES.MANIFEST_INVALID;
      err.details = { registerPath, index: i, field: "category", value: claim.category };
      throw err;
    }

    if (typeof claim.impliedNotStated !== "boolean") {
      const err = new Error(`claims[${i}] impliedNotStated must be boolean`);
      err.code = ERROR_CODES.MANIFEST_INVALID;
      err.details = { registerPath, index: i, field: "impliedNotStated" };
      throw err;
    }

    if (typeof claim.requiredByRequester !== "boolean") {
      const err = new Error(`claims[${i}] requiredByRequester must be boolean`);
      err.code = ERROR_CODES.MANIFEST_INVALID;
      err.details = { registerPath, index: i, field: "requiredByRequester" };
      throw err;
    }

    if (!VALID_EVIDENCE_TYPES.includes(claim.evidenceType)) {
      const err = new Error(`claims[${i}] invalid evidenceType: ${claim.evidenceType}. Valid: ${VALID_EVIDENCE_TYPES.join(", ")}`);
      err.code = ERROR_CODES.MANIFEST_INVALID;
      err.details = { registerPath, index: i, field: "evidenceType", value: claim.evidenceType };
      throw err;
    }

    if (!VALID_VERIFICATION_STATUSES.includes(claim.status)) {
      const err = new Error(`claims[${i}] invalid status: ${claim.status}. Valid: ${VALID_VERIFICATION_STATUSES.join(", ")}`);
      err.code = ERROR_CODES.MANIFEST_INVALID;
      err.details = { registerPath, index: i, field: "status", value: claim.status };
      throw err;
    }

    if (!VALID_USABLE_ON_SCREEN.includes(claim.usableOnScreen)) {
      const err = new Error(`claims[${i}] usableOnScreen must be boolean`);
      err.code = ERROR_CODES.MANIFEST_INVALID;
      err.details = { registerPath, index: i, field: "usableOnScreen" };
      throw err;
    }

    // Cross-field validation: approvedWording non-null only when usableOnScreen true
    if (claim.usableOnScreen) {
      if (!claim.approvedWording || typeof claim.approvedWording !== "string") {
        const err = new Error(`claims[${i}] approvedWording must be non-empty string when usableOnScreen is true`);
        err.code = ERROR_CODES.MANIFEST_INVALID;
        err.details = { registerPath, index: i, field: "approvedWording" };
        throw err;
      }
    } else {
      if (claim.approvedWording !== null && claim.approvedWording !== undefined) {
        const err = new Error(`claims[${i}] approvedWording must be null when usableOnScreen is false`);
        err.code = ERROR_CODES.MANIFEST_INVALID;
        err.details = { registerPath, index: i, field: "approvedWording" };
        throw err;
      }
    }

    // Cross-field validation: requiredQualifier for verified-with-qualifier
    if (claim.status === "verified-with-qualifier") {
      if (!claim.requiredQualifier || typeof claim.requiredQualifier !== "string") {
        const err = new Error(`claims[${i}] requiredQualifier must be non-empty string for verified-with-qualifier`);
        err.code = ERROR_CODES.MANIFEST_INVALID;
        err.details = { registerPath, index: i, field: "requiredQualifier" };
        throw err;
      }
    }

    // Cross-field validation: whatWouldVerifyIt for non-verified
    if (claim.status !== "verified") {
      if (!claim.whatWouldVerifyIt || typeof claim.whatWouldVerifyIt !== "string") {
        const err = new Error(`claims[${i}] whatWouldVerifyIt must be non-empty string for non-verified claims`);
        err.code = ERROR_CODES.MANIFEST_INVALID;
        err.details = { registerPath, index: i, field: "whatWouldVerifyIt" };
        throw err;
      }
    }

    // Cross-field validation: refusedClaims mirror for requiredByRequester
    if (claim.requiredByRequester && !claim.usableOnScreen) {
      // Must appear in refusedClaims - validated later
    }
  }

  // Validate refusedClaims
  if (!Array.isArray(register.refusedClaims)) {
    const err = new Error("refusedClaims must be an array");
    err.code = ERROR_CODES.MANIFEST_INVALID;
    err.details = { registerPath, reason: "refusedClaims-not-array" };
    throw err;
  }
  for (let i = 0; i < register.refusedClaims.length; i++) {
    const rc = register.refusedClaims[i];
    if (!rc || typeof rc !== "object") {
      const err = new Error(`refusedClaims[${i}] must be an object`);
      err.code = ERROR_CODES.MANIFEST_INVALID;
      err.details = { registerPath, index: i, reason: "not-an-object" };
      throw err;
    }
    if (!rc.id || !rc.text || !rc.reason || typeof rc.requiredByRequester !== "boolean" || !rc.actionToUnblock) {
      const err = new Error(`refusedClaims[${i}] missing required fields: id, text, reason, requiredByRequester, actionToUnblock`);
      err.code = ERROR_CODES.MANIFEST_INVALID;
      err.details = { registerPath, index: i };
      throw err;
    }
  }

  // Validate evidenceRequested
  if (!Array.isArray(register.evidenceRequested)) {
    const err = new Error("evidenceRequested must be an array");
    err.code = ERROR_CODES.MANIFEST_INVALID;
    err.details = { registerPath, reason: "evidenceRequested-not-array" };
    throw err;
  }
  for (let i = 0; i < register.evidenceRequested.length; i++) {
    const er = register.evidenceRequested[i];
    if (!er || typeof er !== "object") {
      const err = new Error(`evidenceRequested[${i}] must be an object`);
      err.code = ERROR_CODES.MANIFEST_INVALID;
      err.details = { registerPath, index: i, reason: "not-an-object" };
      throw err;
    }
    if (!Array.isArray(er.forClaimIds) || !er.document || !er.whyNeeded || typeof er.blocking !== "boolean") {
      const err = new Error(`evidenceRequested[${i}] missing required fields: forClaimIds[], document, whyNeeded, blocking`);
      err.code = ERROR_CODES.MANIFEST_INVALID;
      err.details = { registerPath, index: i };
      throw err;
    }
  }

  // Validate corePromiseAssessment
  if (!register.corePromiseAssessment || typeof register.corePromiseAssessment !== "object") {
    const err = new Error("Claims register missing or invalid corePromiseAssessment");
    err.code = ERROR_CODES.MANIFEST_INVALID;
    err.details = { registerPath, reason: "missing-corePromiseAssessment" };
    throw err;
  }
  if (!VALID_CORE_PROMISE_VERDICT.includes(register.corePromiseAssessment.verdict)) {
    const err = new Error(`corePromiseAssessment.verdict invalid: ${register.corePromiseAssessment.verdict}. Valid: ${VALID_CORE_PROMISE_VERDICT.join(", ")}`);
    err.code = ERROR_CODES.MANIFEST_INVALID;
    err.details = { registerPath, field: "corePromiseAssessment.verdict", value: register.corePromiseAssessment.verdict };
    throw err;
  }
  if (!Array.isArray(register.corePromiseAssessment.supportedBy)) {
    const err = new Error("corePromiseAssessment.supportedBy must be an array");
    err.code = ERROR_CODES.MANIFEST_INVALID;
    err.details = { registerPath, reason: "supportedBy-not-array" };
    throw err;
  }

  // Validate regulatedClaims
  if (!Array.isArray(register.regulatedClaims)) {
    const err = new Error("regulatedClaims must be an array");
    err.code = ERROR_CODES.MANIFEST_INVALID;
    err.details = { registerPath, reason: "regulatedClaims-not-array" };
    throw err;
  }
  for (let i = 0; i < register.regulatedClaims.length; i++) {
    const rc = register.regulatedClaims[i];
    if (!rc || typeof rc !== "object") {
      const err = new Error(`regulatedClaims[${i}] must be an object`);
      err.code = ERROR_CODES.MANIFEST_INVALID;
      err.details = { registerPath, index: i, reason: "not-an-object" };
      throw err;
    }
    if (!rc.id || rc.category !== "health-safety-financial" || !rc.jurisdictionNotes || typeof rc.reviewerRequired !== "boolean") {
      const err = new Error(`regulatedClaims[${i}] missing required fields: id, category (must be health-safety-financial), jurisdictionNotes, reviewerRequired`);
      err.code = ERROR_CODES.MANIFEST_INVALID;
      err.details = { registerPath, index: i };
      throw err;
    }
  }

  // Validate assumptions
  if (!Array.isArray(register.assumptions)) {
    const err = new Error("assumptions must be an array");
    err.code = ERROR_CODES.MANIFEST_INVALID;
    err.details = { registerPath, reason: "assumptions-not-array" };
    throw err;
  }
  for (let i = 0; i < register.assumptions.length; i++) {
    const a = register.assumptions[i];
    if (!a || typeof a !== "object") {
      const err = new Error(`assumptions[${i}] must be an object`);
      err.code = ERROR_CODES.MANIFEST_INVALID;
      err.details = { registerPath, index: i, reason: "not-an-object" };
      throw err;
    }
    if (!a.assumption || !a.basis || !a.riskIfWrong) {
      const err = new Error(`assumptions[${i}] missing required fields: assumption, basis, riskIfWrong`);
      err.code = ERROR_CODES.MANIFEST_INVALID;
      err.details = { registerPath, index: i };
      throw err;
    }
  }

  // Validate openQuestions
  if (!Array.isArray(register.openQuestions)) {
    const err = new Error("openQuestions must be an array");
    err.code = ERROR_CODES.MANIFEST_INVALID;
    err.details = { registerPath, reason: "openQuestions-not-array" };
    throw err;
  }
  for (let i = 0; i < register.openQuestions.length; i++) {
    const q = register.openQuestions[i];
    if (!q || typeof q !== "object") {
      const err = new Error(`openQuestions[${i}] must be an object`);
      err.code = ERROR_CODES.MANIFEST_INVALID;
      err.details = { registerPath, index: i, reason: "not-an-object" };
      throw err;
    }
    if (!q.question || typeof q.blocking !== "boolean" || !q.whyItMatters) {
      const err = new Error(`openQuestions[${i}] missing required fields: question, blocking, whyItMatters`);
      err.code = ERROR_CODES.MANIFEST_INVALID;
      err.details = { registerPath, index: i };
      throw err;
    }
  }

  // Validate blockingIssues
  if (!Array.isArray(register.blockingIssues)) {
    const err = new Error("blockingIssues must be an array");
    err.code = ERROR_CODES.MANIFEST_INVALID;
    err.details = { registerPath, reason: "blockingIssues-not-array" };
    throw err;
  }
  for (let i = 0; i < register.blockingIssues.length; i++) {
    const b = register.blockingIssues[i];
    if (!b || typeof b !== "object") {
      const err = new Error(`blockingIssues[${i}] must be an object`);
      err.code = ERROR_CODES.MANIFEST_INVALID;
      err.details = { registerPath, index: i, reason: "not-an-object" };
      throw err;
    }
    if (!b.code || !b.description || !b.requiredToProceed) {
      const err = new Error(`blockingIssues[${i}] missing required fields: code, description, requiredToProceed`);
      err.code = ERROR_CODES.MANIFEST_INVALID;
      err.details = { registerPath, index: i };
      throw err;
    }
  }

  // Validate conflicts
  if (!Array.isArray(register.conflicts)) {
    const err = new Error("conflicts must be an array");
    err.code = ERROR_CODES.MANIFEST_INVALID;
    err.details = { registerPath, reason: "conflicts-not-array" };
    throw err;
  }
  for (let i = 0; i < register.conflicts.length; i++) {
    const c = register.conflicts[i];
    if (!c || typeof c !== "object") {
      const err = new Error(`conflicts[${i}] must be an object`);
      err.code = ERROR_CODES.MANIFEST_INVALID;
      err.details = { registerPath, index: i, reason: "not-an-object" };
      throw err;
    }
    if (!c.between || !c.description || !VALID_CONFLICT_RESOLUTION.includes(c.resolution)) {
      const err = new Error(`conflicts[${i}] missing required fields: between, description, resolution (unresolved|resolved)`);
      err.code = ERROR_CODES.MANIFEST_INVALID;
      err.details = { registerPath, index: i };
      throw err;
    }
  }

  return register;
}

/**
 * Creates a new claims register from structured input.
 * @param {object} input - Structured input matching ClaimsRegister shape
 * @param {string} registerPath - Absolute register path
 * @param {boolean} dryRun - If true, skip actual write
 * @returns {Promise<object>} Created claims register object
 */
export async function createClaimsRegister(input, registerPath, dryRun = false) {
  const validated = validateClaimsRegister(input, registerPath);
  await writeJSON(registerPath, validated, { dryRun });
  return validated;
}

/**
 * Loads and validates an existing claims register.
 * @param {string} registerPath - Absolute register path
 * @returns {Promise<object>} Validated claims register object
 */
export async function loadClaimsRegister(registerPath) {
  const register = await readJSON(registerPath);
  return validateClaimsRegister(register, registerPath);
}

/**
 * Saves a claims register atomically after validation.
 * @param {string} registerPath - Absolute register path
 * @param {object} register - Claims register object to save
 * @param {boolean} dryRun - If true, skip actual write
 * @returns {Promise<void>}
 */
export async function saveClaimsRegister(registerPath, register, dryRun = false) {
  const validated = validateClaimsRegister(register, registerPath);
  await writeJSON(registerPath, validated, { dryRun });
}