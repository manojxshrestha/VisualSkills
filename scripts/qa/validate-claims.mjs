/**
 * VisualSkills claim evidence validator.
 *
 * Validates that all factual claims in a claim registry have
 * traceable, reviewed evidence. Rejects unverified, missing,
 * or insufficiently attested evidence.
 *
 * @module scripts/qa/validate-claims
 */

import { readFile, realpath } from "node:fs/promises";
import { resolve } from "node:path";
import { createHash } from "node:crypto";

export const VALIDATE_CLAIMS_VERSION = "1.0";

/** Supported input claim-registry schemaVersion. */
export const CLAIM_REGISTRY_SCHEMA_VERSION = "1.0";

/** Designated VisualSkills sample project identifier. */
const DESIGNATED_SAMPLE_PROJECT_ID = "visualskills-sample-saas-ad";

export const ALLOWED_PROVENANCE_TYPES = Object.freeze([
  "product-documentation",
  "reproducible-behaviour",
  "published-pricing-page",
  "dated-internal-study",
  "customer-statement",
  "certification-record",
  "third-party-source",
  "legal-compliance-doc",
  "original-work",
  "programmatic-generation"
]);

/**
 * Validate claims in a claim registry.
 * @param {Object} options
 * @param {string} options.claimRegistryPath - Absolute path to claim-registry.json
 * @param {string} [options.productionSpecPath] - Optional: cross-ref claims used in production
 * @param {boolean} [options.requireReviewedEvidence=true] - Require evidence review attestations
 * @param {string[]} [options.allowedProvenanceTypes] - Custom allowed types
 * @param {boolean} [options.allowSampleClaims=false] - Allow sample: true claims (sample project only, requires confirmed identity)
 * @param {boolean} [options.requireSampleProjectConfirmation=false] - DEPRECATED: Sample project confirmation is now mandatory when sample claims/evidence are present
 * @param {string} [options.trustedSampleRegistryPath] - Operator-controlled trust root: absolute path (canonicalised via realpath) of the designated sample claim registry. Sample identity additionally requires it to resolve to the same real path as claimRegistryPath.
 * @returns {Promise<Object>} Validation result
 */
export async function validateClaims({
  claimRegistryPath,
  productionSpecPath,
  requireReviewedEvidence = true,
  allowedProvenanceTypes = ALLOWED_PROVENANCE_TYPES,
  allowSampleClaims = false,
  requireSampleProjectConfirmation = false,
  trustedSampleRegistryPath
}) {
  const result = {
    schemaVersion: VALIDATE_CLAIMS_VERSION,
    claimRegistryPath,
    productionSpecPath: productionSpecPath || null,
    passed: false,
    claimResults: [],
    evidenceResults: [],
    summary: {
      claims: { total: 0, verified: 0, unverified: 0, sample: 0 },
      evidence: { total: 0, reviewed: 0, unreviewed: 0, sample: 0 }
    }
  };

  // Load claim registry
  const registry = JSON.parse(await readFile(claimRegistryPath, "utf8"));
  if (!registry || registry.schemaVersion !== CLAIM_REGISTRY_SCHEMA_VERSION) {
    throw new Error(
      `Unsupported claim registry schemaVersion ${JSON.stringify(registry?.schemaVersion)} in ${claimRegistryPath}. Supported: "${CLAIM_REGISTRY_SCHEMA_VERSION}".`
    );
  }

  // Check if registry contains any sample claims or sample evidence
  const hasSampleClaims = (registry.claims || []).some(c => c.sample === true);
  const hasSampleEvidence = (registry.evidenceStore || []).some(e => e.sample === true);
  const hasSampleContent = hasSampleClaims || hasSampleEvidence;

  // Sample project confirmation is MANDATORY when sample content is present
  // The allowSampleClaims flag alone is NOT sufficient
  let sampleProjectVerified = false;
  let sampleConfirmationRequired = hasSampleContent;

  // Backward compatibility: explicit requireSampleProjectConfirmation also triggers verification
  if (requireSampleProjectConfirmation) {
    sampleConfirmationRequired = true;
  }

  if (sampleConfirmationRequired) {
    sampleProjectVerified = await verifySampleProjectIdentity(registry, claimRegistryPath, trustedSampleRegistryPath);
    if (!sampleProjectVerified) {
      // Fail closed: sample project identity must be verified
      allowSampleClaims = false;
    }
  }

  // If sample content exists but no confirmation was provided/verified,
  // allowSampleClaims must remain false (fail closed)
  if (hasSampleContent && !sampleProjectVerified) {
    allowSampleClaims = false;
  }

  // Load production spec if provided (to check which claims are actually used)
  let usedClaimIds = new Set();
  if (productionSpecPath) {
    const spec = JSON.parse(await readFile(productionSpecPath, "utf8"));
    if (spec.claimReferences) {
      usedClaimIds = new Set(spec.claimReferences.map(r => r.claimId));
    }
  }

  // Build evidence store lookup
  const evidenceStore = new Map((registry.evidenceStore || []).map(e => [e.evidenceId, e]));

  // Validate each claim
  for (const claim of registry.claims || []) {
    const claimResult = validateClaim(claim, evidenceStore, usedClaimIds, {
      requireReviewedEvidence,
      allowedProvenanceTypes,
      allowSampleClaims,
      requireSampleProjectConfirmation: sampleConfirmationRequired,
      sampleProjectVerified
    });
    result.claimResults.push(claimResult);
    result.summary.claims.total++;
    if (claim.sample) result.summary.claims.sample++;
    else if (claimResult.verificationStatus === "verified") result.summary.claims.verified++;
    else result.summary.claims.unverified++;
  }

  // Validate each evidence entry
  for (const evidence of registry.evidenceStore || []) {
    const evResult = await validateEvidence(evidence, {
      allowedProvenanceTypes,
      allowSampleClaims,
      requireSampleProjectConfirmation: sampleConfirmationRequired,
      sampleProjectVerified
    });
    result.evidenceResults.push(evResult);
    result.summary.evidence.total++;
    if (evidence.sample) result.summary.evidence.sample++;
    else if (evResult.reviewValid) result.summary.evidence.reviewed++;
    else result.summary.evidence.unreviewed++;
  }

  // Check for unused evidence (warning only)
  const referencedEvidenceIds = new Set();
  for (const claim of registry.claims || []) {
    for (const ref of claim.evidenceReferences || []) {
      referencedEvidenceIds.add(ref);
    }
  }
  for (const evidence of registry.evidenceStore || []) {
    if (!referencedEvidenceIds.has(evidence.evidenceId)) {
      result.evidenceResults.push({
        evidenceId: evidence.evidenceId,
        warning: "Evidence not referenced by any claim",
        provenanceType: evidence.provenanceType,
        hashVerified: false,
        reviewPresent: false,
        reviewValid: false
      });
    }
  }

  result.passed = result.claimResults.every(r => (r.errors || []).length === 0) &&
                  result.evidenceResults.every(r => (r.errors || []).length === 0);
  return result;
}

/**
 * Verify that the claim registry belongs to the designated VisualSkills sample project.
 *
 * Trust root is the operator-supplied trustedSampleRegistryPath (QA config / CLI
 * argument), NOT registry content: in-band strings (projectId-like text,
 * "VisualSkills demonstration" references, reviewer organisation) are authored
 * by the registry owner and never verify identity on their own. Identity holds
 * iff projectId is exactly the designated sample id AND the registry file's
 * canonical path (realpath) equals the trusted path's canonical path.
 * This is an operator allowlist, not a cryptographic guarantee. All path
 * errors fail closed (return false, never throw from verification).
 *
 * @param {Object} registry - Parsed claim registry
 * @param {string} claimRegistryPath - Path the registry was loaded from
 * @param {string} [trustedSampleRegistryPath] - Operator-trusted registry path
 * @returns {Promise<boolean>} True iff identity is verified
 */
async function verifySampleProjectIdentity(registry, claimRegistryPath, trustedSampleRegistryPath) {
  if (!registry || registry.projectId !== DESIGNATED_SAMPLE_PROJECT_ID) {
    return false;
  }
  if (typeof trustedSampleRegistryPath !== "string" || trustedSampleRegistryPath.trim() === "") {
    return false;
  }
  try {
    const [actualReal, trustedReal] = await Promise.all([
      realpath(resolve(claimRegistryPath)),
      realpath(resolve(trustedSampleRegistryPath.trim()))
    ]);
    return actualReal === trustedReal;
  } catch {
    return false;
  }
}

/**
 * Validate a single claim.
 */
function validateClaim(claim, evidenceStore, usedClaimIds, options) {
  const { requireReviewedEvidence, allowedProvenanceTypes, allowSampleClaims, requireSampleProjectConfirmation, sampleProjectVerified } = options;
  const errors = [];
  const warnings = [];

  // Sample claim check
  if (claim.sample === true) {
    if (!allowSampleClaims) {
      errors.push("Sample claim not permitted (sample project identity not verified or allowSampleClaims=false)");
    } else if (requireSampleProjectConfirmation && !sampleProjectVerified) {
      errors.push("Sample claim requires verified sample project identity");
    } else {
      warnings.push("Sample claim detected — this is the designated VisualSkills sample project (illustrative only, not production-verified)");
    }
  }

  // Verification status
  if (claim.verificationStatus !== "verified") {
    errors.push(`Claim verificationStatus is "${claim.verificationStatus}", required "verified"`);
  }

  // Evidence references
  const evidenceRefs = claim.evidenceReferences || [];
  if (!evidenceRefs.length) {
    errors.push("Claim has no evidence references");
  } else {
    for (const ref of evidenceRefs) {
      const evidence = evidenceStore.get(ref);
      if (!evidence) {
        errors.push(`Evidence reference not found in evidenceStore: ${ref}`);
      } else {
        // Validate evidence provenance type
        if (!allowedProvenanceTypes.includes(evidence.provenanceType)) {
          errors.push(`Evidence ${ref} has invalid provenanceType: ${evidence.provenanceType}`);
        }
        // Check evidence review
        if (requireReviewedEvidence && claim.verificationStatus === "verified") {
          if (!evidence.review || !evidence.review.evidenceExaminedAttestation) {
            errors.push(`Evidence ${ref} lacks required review attestation for verified claim`);
          }
          if (!evidence.review || !evidence.review.independenceAttestation) {
            warnings.push(`Evidence ${ref} lacks independence attestation`);
          }
        }
      }
    }
  }

  // Qualification
  if (!claim.qualification || typeof claim.qualification !== "string") {
    warnings.push("Claim has no qualification/limitation statement");
  }

  // Check if claim is actually used in production
  if (usedClaimIds.size > 0 && !usedClaimIds.has(claim.claimId)) {
    warnings.push(`Claim ${claim.claimId} not referenced in production spec`);
  }

  return {
    claimId: claim.claimId,
    wording: claim.wording,
    claimType: claim.claimType,
    verificationStatus: claim.verificationStatus,
    evidenceReferences: evidenceRefs,
    evidenceResolved: evidenceRefs.every(r => evidenceStore.has(r)),
    evidenceReviewed: evidenceRefs.every(r => {
      const ev = evidenceStore.get(r);
      return ev && ev.review && ev.review.evidenceExaminedAttestation;
    }),
    qualification: claim.qualification,
    sample: claim.sample === true,
    errors,
    warnings
  };
}

/**
 * Validate a single evidence entry.
 */
async function validateEvidence(evidence, options) {
  const { allowedProvenanceTypes, allowSampleClaims, requireSampleProjectConfirmation, sampleProjectVerified } = options;
  const errors = [];
  const warnings = [];

  // Required fields
  if (!evidence.evidenceId) errors.push("Evidence missing evidenceId");
  if (!evidence.provenanceType) errors.push("Evidence missing provenanceType");
  if (!evidence.location) errors.push("Evidence missing location");
  if (!evidence.description) errors.push("Evidence missing description");

  // Provenance type
  if (evidence.provenanceType && !allowedProvenanceTypes.includes(evidence.provenanceType)) {
    errors.push(`Invalid provenanceType: ${evidence.provenanceType}`);
  }

  // Hash verification (if provided)
  let hashVerified = false;
  if (evidence.hash) {
    if (typeof evidence.hash === "string" && evidence.hash.startsWith("sha256:")) {
      const expectedHash = evidence.hash.slice(7); // Remove "sha256:" prefix
      // Only verify local filesystem paths, not URLs (http://, https://, file://, internal://, etc.)
      const isUrl = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(evidence.location);
      if (isUrl) {
        warnings.push(`Evidence ${evidence.evidenceId} hash verification not performed for ${evidence.location} (URL scheme not supported for local verification)`);
        hashVerified = false;
      } else {
        // For local filesystem paths, attempt verification
        try {
          const fs = await import("node:fs/promises");
          const path = await import("node:path");
          const filePath = resolve(evidence.location);
          const data = await fs.readFile(filePath);
          const actualHash = createHash("sha256").update(data).digest("hex");
          if (actualHash === expectedHash) {
            hashVerified = true;
          } else {
            errors.push(`Evidence ${evidence.evidenceId} hash mismatch: expected ${expectedHash}, got ${actualHash}`);
          }
        } catch (e) {
          if (e.code === "ENOENT") {
            errors.push(`Evidence ${evidence.evidenceId} file not found: ${evidence.location}`);
          } else {
            warnings.push(`Evidence ${evidence.evidenceId} hash verification failed: ${e.message}`);
          }
        }
      }
    } else {
      warnings.push("Evidence hash format not recognized (expected sha256:...)");
    }
  }

  // Review validation
  let reviewPresent = false;
  let reviewValid = false;
  if (evidence.review) {
    reviewPresent = true;
    if (evidence.review.evidenceExaminedAttestation && evidence.review.independenceAttestation) {
      reviewValid = true;
    } else {
      if (!evidence.review.evidenceExaminedAttestation) {
        warnings.push(`Evidence ${evidence.evidenceId} review missing evidenceExaminedAttestation`);
      }
      if (!evidence.review.independenceAttestation) {
        warnings.push(`Evidence ${evidence.evidenceId} review missing independenceAttestation`);
      }
    }
  }

  // Sample evidence check
  if (evidence.sample === true) {
    if (!allowSampleClaims) {
      errors.push("Sample evidence not permitted (sample project identity not verified or allowSampleClaims=false)");
    } else if (requireSampleProjectConfirmation && !sampleProjectVerified) {
      errors.push("Sample evidence requires verified sample project identity");
    } else {
      warnings.push("Sample evidence detected — this is the designated VisualSkills sample project (illustrative only, not production-verified)");
    }
  }

  return {
    evidenceId: evidence.evidenceId,
    provenanceType: evidence.provenanceType,
    hashVerified,
    reviewPresent,
    reviewValid,
    sample: evidence.sample === true,
    errors,
    warnings
  };
}

/**
 * CLI entry point.
 */
async function main() {
  const args = process.argv.slice(2);
  if (args.length < 1) {
    console.error("Usage: node validate-claims.mjs <claimRegistry> [--production-spec=<path>] [--no-review] [--allow-sample] [--require-sample-confirmation] [--trusted-sample-registry=<path>]");
    process.exit(1);
  }

  const claimRegistryPath = resolve(args[0]);
  let productionSpecPath = null;
  let requireReviewedEvidence = true;
  let allowSampleClaims = false;
  let requireSampleProjectConfirmation = false;
  let trustedSampleRegistryPath;

  for (const arg of args.slice(1)) {
    if (arg.startsWith("--production-spec=")) {
      productionSpecPath = resolve(arg.split("=")[1]);
    } else if (arg === "--no-review") {
      requireReviewedEvidence = false;
    } else if (arg === "--allow-sample") {
      allowSampleClaims = true;
    } else if (arg === "--require-sample-confirmation") {
      requireSampleProjectConfirmation = true;
    } else if (arg.startsWith("--trusted-sample-registry=")) {
      trustedSampleRegistryPath = resolve(arg.split("=")[1]);
    }
  }

  const result = await validateClaims({
    claimRegistryPath,
    productionSpecPath,
    requireReviewedEvidence,
    allowSampleClaims,
    requireSampleProjectConfirmation,
    trustedSampleRegistryPath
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