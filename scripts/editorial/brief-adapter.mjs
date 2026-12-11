/**
 * IntakeBrief / ClaimsRegister Adapter — production-schema inputs for
 * editorial assembly.
 *
 * Editorial intelligence consumes ONLY the production schemas:
 * - IntakeBrief 1.0 (scripts/cli/brief.mjs validateBrief): intakeSchemaVersion,
 *   production.{aspects, styleHints, requestedDurationSeconds, durationStated,
 *   videoTypeProfileId}, deliverables[], brandAssets, audioIntent,
 *   rightsContextDraft.intendedUses, constraints, message.toneWords, ...
 * - ClaimsRegister 1.0 (scripts/cli/claims.mjs validateClaimsRegister):
 *   claims[].id / claims[].status (verification status lives on `status`).
 *
 * This module is the single translation boundary. It never invents values:
 * absent brand colours stay null, absent duration stays null (assembly then
 * fails closed unless an explicit duration is supplied), and a missing
 * aspect ratio is an error, not a default.
 *
 * Callers must run the production validators (validateBrief /
 * validateClaimsRegister) before adapting; the adapter assumes validated
 * shapes and throws its own INVALID_ARGUMENT errors for derivations that
 * validated-but-empty fields cannot support.
 *
 * @module scripts/editorial/brief-adapter
 */

function inputError(message, details = {}) {
  const err = new Error(message);
  err.code = "INVALID_ARGUMENT";
  err.details = { ...details, module: "editorial/brief-adapter" };
  return err;
}

/**
 * Collects lowercase keyword tokens (>=4 chars) from string leaves of the
 * given values. Deterministic ordering: frequency desc, then alphabetical.
 */
export function collectKeywords(values) {
  const freq = new Map();
  const visit = (v, depth) => {
    if (depth > 4 || v === null || v === undefined) return;
    if (typeof v === "string") {
      for (const w of v.toLowerCase().match(/\b\w{4,}\b/g) || []) {
        freq.set(w, (freq.get(w) || 0) + 1);
      }
    } else if (Array.isArray(v)) {
      for (const item of v) visit(item, depth + 1);
    } else if (typeof v === "object") {
      for (const item of Object.values(v)) visit(item, depth + 1);
    }
  };
  for (const v of values) visit(v, 0);
  return [...freq.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 20)
    .map(([w]) => w);
}

/**
 * Extracts a primary brand colour from validated brandAssets, if the brief
 * actually supplies one. Returns null when unknown — never invents a colour.
 */
function extractBrandColors(brandAssets) {
  if (!brandAssets || typeof brandAssets !== "object") return null;
  const candidates = [
    brandAssets.primaryColor,
    brandAssets.colors?.primary,
    brandAssets.colours?.primary,
    brandAssets.colourValues?.primary
  ];
  const primary = candidates.find(c => typeof c === "string" && c.length > 0);
  return primary ? { primary } : null;
}

/**
 * Adapts a validated IntakeBrief 1.0 into the editorial planning inputs.
 * @param {object} brief - Brief already validated by validateBrief
 * @returns {object} Adapted planning inputs (traceable to brief fields)
 * @throws {Error} INVALID_ARGUMENT when a required derivation is impossible
 */
export function adaptIntakeBrief(brief) {
  if (!brief || typeof brief !== "object") {
    throw inputError("adaptIntakeBrief requires a brief object");
  }
  if (brief.intakeSchemaVersion !== "1.0") {
    throw inputError(
      `Brief must declare intakeSchemaVersion "1.0" (got "${brief.intakeSchemaVersion}"). ` +
      `Run validateBrief (brief create/validate) before editorial assembly.`
    );
  }

  const aspects = Array.isArray(brief.production?.aspects) ? brief.production.aspects : [];
  const deliverableAspect = Array.isArray(brief.deliverables) && brief.deliverables.length > 0
    ? brief.deliverables[0].aspect
    : null;
  const aspect = deliverableAspect || aspects[0] || null;
  if (!aspect) {
    throw inputError(
      "Cannot derive aspect ratio: brief declares neither deliverables[0].aspect nor production.aspects[0]. " +
      "Set at least one deliverable/aspect in the IntakeBrief."
    );
  }

  const requested = brief.production?.requestedDurationSeconds;
  const durationStated = brief.production?.durationStated === true;
  const durationSeconds = durationStated && typeof requested === "number" && requested > 0
    ? requested
    : null;

  const intendedUses = Array.isArray(brief.rightsContextDraft?.intendedUses)
    ? brief.rightsContextDraft.intendedUses
    : [];
  if (intendedUses.length === 0) {
    throw inputError(
      "Brief rightsContextDraft.intendedUses is empty: editorial assembly requires at least one intended use " +
      "to build rights-eligibility requests. Populate intendedUses in the IntakeBrief."
    );
  }

  return {
    intakeSchemaVersion: brief.intakeSchemaVersion,
    aspect,
    aspects,
    durationSeconds,
    durationStated,
    // Legacy video-type profile reference from the brief, kept for traceability.
    // It is NOT a genre id and is never used to silently select a genre.
    videoTypeProfileId: brief.production?.videoTypeProfileId ?? null,
    styleHints: Array.isArray(brief.production?.styleHints) ? [...brief.production.styleHints] : [],
    toneWords: Array.isArray(brief.message?.toneWords) ? [...brief.message.toneWords] : [],
    intendedUses: [...intendedUses],
    mandatories: Array.isArray(brief.constraints?.mandatories) ? [...brief.constraints.mandatories] : [],
    exclusions: Array.isArray(brief.constraints?.exclusions) ? [...brief.constraints.exclusions] : [],
    brandColors: extractBrandColors(brief.brandAssets),
    productName: brief.product?.name ?? null,
    keywords: collectKeywords([
      brief.product, brief.objective, brief.message, brief.audience,
      brief.production?.styleHints, brief.constraints?.mandatories
    ])
  };
}

/**
 * Adapts a validated ClaimsRegister 1.0. Verification status lives on
 * claim.status (production schema) — there is no verificationStatus field.
 * @param {object} register - Register already validated by validateClaimsRegister
 * @returns {{total: number, verifiedCount: number, unverifiedIds: string[]}}
 */
export function adaptClaimsRegister(register) {
  if (!register || typeof register !== "object" || !Array.isArray(register.claims)) {
    throw inputError("adaptClaimsRegister requires a claims register with a claims array");
  }
  const unverifiedIds = [];
  let verifiedCount = 0;
  for (const claim of register.claims) {
    if (claim.status === "verified") {
      verifiedCount++;
    } else {
      unverifiedIds.push(claim.id);
    }
  }
  return { total: register.claims.length, verifiedCount, unverifiedIds };
}

/**
 * Resolves the production duration: explicit CLI/API value wins, else the
 * brief's stated requested duration. Throws when neither exists.
 */
export function resolveDurationSeconds(adapted, explicitDurationSeconds) {
  if (typeof explicitDurationSeconds === "number" && explicitDurationSeconds > 0) {
    return explicitDurationSeconds;
  }
  if (adapted?.durationSeconds) {
    return adapted.durationSeconds;
  }
  throw inputError(
    "No duration available: pass --duration-seconds (editorial create) or state " +
    "production.requestedDurationSeconds with durationStated:true in the IntakeBrief."
  );
}
