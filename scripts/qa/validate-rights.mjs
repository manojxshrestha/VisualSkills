/**
 * VisualSkills rights clearance validator.
 *
 * Validates that all assets referenced in a production spec have
 * verified rights and required permitted uses.
 * Audio assets: resolved against rights-evaluated audio catalogue.
 * Visual assets: resolved against project-local asset provenance manifest.
 *
 * @module scripts/qa/validate-rights
 */

import { readFile } from "node:fs/promises";
import { resolve, dirname } from "node:path";

export const VALIDATE_RIGHTS_VERSION = "1.0";

/** Supported input schemaVersion for production-spec and visual provenance documents. */
export const RIGHTS_INPUT_SCHEMA_VERSION = "1.0";
/** Supported input catalogSchemaVersion for the rights-evaluated audio catalogue. */
export const AUDIO_CATALOGUE_INPUT_SCHEMA_VERSION = "1.0";

/**
 * Validate rights for all assets in a production spec.
 * @param {Object} options
 * @param {string} options.productionSpecPath - Absolute path to production-spec.json
 * @param {string} options.audioCataloguePath - Absolute path to rights-evaluated catalog.json
 * @param {string} options.visualProvenancePath - Absolute path to asset-provenance.json
 * @param {string[]} options.requiredPermittedUses - Required uses (e.g., ["commercial-advertising"])
 * @param {string[]} [options.allowedSelectionStatuses=["approved"]] - Audio only
 * @param {"preview"|"final"} options.deliveryMode - REQUIRED: preview or final delivery
 * @param {boolean} [options.developmentOverride=false] - Only applies in preview mode
 * @param {Object} [options.productionContext] - Optional context for visual restriction evaluation
 * @returns {Promise<Object>} Validation result
 */
export async function validateRights({
  productionSpecPath,
  audioCataloguePath,
  visualProvenancePath,
  requiredPermittedUses,
  allowedSelectionStatuses = ["approved"],
  deliveryMode,
  developmentOverride = false,
  productionContext
}) {
  const result = {
    schemaVersion: VALIDATE_RIGHTS_VERSION,
    productionSpecPath,
    audioCataloguePath,
    visualProvenancePath,
    deliveryMode,
    developmentOverride,
    passed: false,
    audioResults: [],
    visualResults: [],
    summary: {
      audio: { total: 0, passed: 0, failed: 0 },
      visual: { total: 0, passed: 0, failed: 0 }
    }
  };

  // Validate deliveryMode
  if (!deliveryMode || !["preview", "final"].includes(deliveryMode)) {
    throw new Error("deliveryMode is required and must be 'preview' or 'final'");
  }

  // Load production spec
  const spec = JSON.parse(await readFile(productionSpecPath, "utf8"));
  if (!spec || spec.schemaVersion !== RIGHTS_INPUT_SCHEMA_VERSION) {
    throw new Error(
      `Unsupported production-spec schemaVersion ${JSON.stringify(spec?.schemaVersion)} in ${productionSpecPath}. Supported: "${RIGHTS_INPUT_SCHEMA_VERSION}".`
    );
  }

  // Load audio catalogue
  const audioCatalog = JSON.parse(await readFile(audioCataloguePath, "utf8"));
  if (!audioCatalog || audioCatalog.catalogSchemaVersion !== AUDIO_CATALOGUE_INPUT_SCHEMA_VERSION) {
    throw new Error(
      `Unsupported audio catalogue catalogSchemaVersion ${JSON.stringify(audioCatalog?.catalogSchemaVersion)} in ${audioCataloguePath}. Supported: "${AUDIO_CATALOGUE_INPUT_SCHEMA_VERSION}".`
    );
  }
  const audioAssetsById = new Map(audioCatalog.assets.map(a => [a.assetId, a]));

  // Load visual provenance
  const visualProvenance = JSON.parse(await readFile(visualProvenancePath, "utf8"));
  if (!visualProvenance || visualProvenance.schemaVersion !== RIGHTS_INPUT_SCHEMA_VERSION) {
    throw new Error(
      `Unsupported visual provenance schemaVersion ${JSON.stringify(visualProvenance?.schemaVersion)} in ${visualProvenancePath}. Supported: "${RIGHTS_INPUT_SCHEMA_VERSION}".`
    );
  }
  const visualAssetsById = new Map(visualProvenance.assets.map(a => [a.assetId, a]));

  // Base directory for resolving relative visual asset paths (provenance manifest directory)
  const provenanceBaseDir = dirname(visualProvenancePath);

  // Validate audio assets
  for (const assetRef of spec.audioAssets || []) {
    const audioResult = validateAudioAsset(assetRef, audioAssetsById, requiredPermittedUses, allowedSelectionStatuses, deliveryMode, developmentOverride);
    result.audioResults.push(audioResult);
    result.summary.audio.total++;
    if (audioResult.passed) result.summary.audio.passed++; else result.summary.audio.failed++;
  }

  // Validate visual assets
  for (const assetRef of spec.visualAssets || []) {
    const visualResult = await validateVisualAsset(assetRef, visualAssetsById, requiredPermittedUses, deliveryMode, provenanceBaseDir, productionContext);
    result.visualResults.push(visualResult);
    result.summary.visual.total++;
    if (visualResult.passed) result.summary.visual.passed++; else result.summary.visual.failed++;
  }

  result.passed = result.summary.audio.failed === 0 && result.summary.visual.failed === 0;
  return result;
}

/**
 * Validate a single audio asset reference.
 */
function validateAudioAsset(assetRef, audioAssetsById, requiredPermittedUses, allowedSelectionStatuses, deliveryMode, developmentOverride) {
  const errors = [];
  const warnings = [];
  let assetId = assetRef.assetId;
  let asset = null;
  let inCatalogue = false;

  if (!assetId) {
    errors.push("Audio asset reference missing assetId");
    return makeAudioResult(assetRef, false, errors, warnings, { inCatalogue: false });
  }

  asset = audioAssetsById.get(assetId);
  inCatalogue = !!asset;

  if (!inCatalogue) {
    errors.push(`Audio asset not found in catalogue: ${assetId}`);
    return makeAudioResult(assetRef, false, errors, warnings, { inCatalogue: false, assetId });
  }

  // Rights status
  const rightsStatus = asset.rightsStatus;
  if (rightsStatus !== "verified") {
    errors.push(`Audio asset rightsStatus is "${rightsStatus}", required "verified"`);
  }

  // Permitted uses
  const permittedUses = asset.permittedUses || [];
  const missingUses = requiredPermittedUses.filter(u => !permittedUses.includes(u));

  // Development-only asset check (do this first to determine if we should allow missing uses)
  const isDevOnly = rightsStatus === "verified" &&
    permittedUses.some(u => ["internal-testing", "development-preview"].includes(u)) &&
    !permittedUses.some(u => requiredPermittedUses.includes(u));

  let developmentOverrideApplied = false;
  const isDevOverrideActive = isDevOnly && deliveryMode === "preview" && developmentOverride;

  // Check missing uses - skip for dev-only assets with active override
  if (missingUses.length && !isDevOverrideActive) {
    errors.push(`Audio asset missing required permitted uses: ${missingUses.join(", ")}`);
  }

  // Selection status
  const selectionStatus = asset.selectionStatus;
  if (!allowedSelectionStatuses.includes(selectionStatus)) {
    errors.push(`Audio asset selectionStatus "${selectionStatus}" not in allowed: ${allowedSelectionStatuses.join(", ")}`);
  }

  // Production eligibility
  let productionEligibility = null;
  if (asset.productionEligibility) {
    productionEligibility = asset.productionEligibility;
    for (const use of requiredPermittedUses) {
      const eligibility = productionEligibility[use];
      if (eligibility && !eligibility.eligible) {
        errors.push(`Audio asset ineligible for "${use}": ${eligibility.reasons.map(r => r.message).join("; ")}`);
      }
    }
  }

  // Development-only asset check
  if (isDevOnly) {
    if (deliveryMode === "final") {
      errors.push("Development-only asset used in final delivery");
      if (developmentOverride) {
        warnings.push("Development override ignored for final delivery");
      }
    } else if (deliveryMode === "preview" && developmentOverride) {
      developmentOverrideApplied = true;
      warnings.push("Development override active: asset cleared for preview only");
    } else {
      errors.push("Development-only asset requires developmentOverride in preview mode");
    }
  }

  const passed = errors.length === 0;
  return makeAudioResult(assetRef, passed, errors, warnings, {
    inCatalogue: true,
    assetId,
    rightsStatus,
    permittedUses,
    selectionStatus,
    productionEligibility,
    requiredUsesSatisfied: missingUses.length === 0,
    deliveryMode,
    developmentOverride,
    developmentOverrideApplied
  });
}

/**
 * Validate a single visual asset reference.
 */
async function validateVisualAsset(assetRef, visualAssetsById, requiredPermittedUses, deliveryMode, provenanceBaseDir, productionContext) {
  const errors = [];
  const warnings = [];
  let assetId = assetRef.assetId;
  let asset = null;
  let inProvenance = false;

  if (!assetId) {
    errors.push("Visual asset reference missing assetId");
    return makeVisualResult(assetRef, false, errors, warnings, { inProvenance: false });
  }

  asset = visualAssetsById.get(assetId);
  inProvenance = !!asset;

  if (!inProvenance) {
    errors.push(`Visual asset not found in provenance manifest: ${assetId}`);
    return makeVisualResult(assetRef, false, errors, warnings, { inProvenance: false, assetId });
  }

  // Sample asset check
  if (asset.sample === true && deliveryMode === "final") {
    errors.push("Sample asset used in final delivery");
  }

  // Permitted uses
  const permittedUses = asset.permittedUses || [];
  const missingUses = requiredPermittedUses.filter(u => !permittedUses.includes(u));
  if (missingUses.length) {
    errors.push(`Visual asset missing required permitted uses: ${missingUses.join(", ")}`);
  }

  // Verification evidence
  const verificationEvidence = asset.verificationEvidence || [];
  if (!verificationEvidence.length) {
    errors.push("Visual asset has no verification evidence");
  } else {
    const hasReviewedEvidence = verificationEvidence.some(e => e.review && e.review.evidenceExaminedAttestation);
    if (!hasReviewedEvidence) {
      errors.push("Visual asset evidence lacks reviewed attestation");
    }
  }

  // File existence check (resolved relative to provenance manifest directory)
  let fileAccessible = false;
  if (asset.filePath) {
    const filePath = resolve(provenanceBaseDir, asset.filePath);
    try {
      const { stat } = await import("node:fs/promises");
      await stat(filePath);
      fileAccessible = true;
    } catch (e) {
      if (e.code === "ENOENT") {
        if (asset.sample === true) {
          warnings.push(`Sample visual asset file not found: ${asset.filePath} (expected for sample project)`);
        } else {
          errors.push(`Visual asset file not found: ${asset.filePath}`);
        }
      } else {
        errors.push(`Visual asset file access error: ${e.message}`);
      }
    }
  } else {
    warnings.push("Visual asset has no filePath in provenance manifest");
  }

  // Restrictions (evaluated fail-closed against the production context)
  const restrictions = asset.restrictions || [];
  const restrictionEvaluation = validateVisualRestrictions(restrictions, requiredPermittedUses, productionContext);
  errors.push(...restrictionEvaluation.errors);

  const passed = errors.length === 0;
  return makeVisualResult(assetRef, passed, errors, warnings, {
    inProvenance: true,
    assetId,
    permittedUses,
    verificationEvidence,
    restrictions,
    restrictionResults: restrictionEvaluation.results,
    requiredUsesSatisfied: missingUses.length === 0,
    fileAccessible,
    filePath: asset.filePath || null
  });
}

/** Fixed set of officially assigned ISO 3166-1 alpha-2 codes (snapshot; reserved codes such as UK/EU are excluded). */
export const ISO_3166_1_ALPHA2_CODES = Object.freeze(
  "AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW".split(" ")
);
const ISO_3166_1_ALPHA2_SET = new Set(ISO_3166_1_ALPHA2_CODES);

const VISUAL_PERMITTED_USES = new Set([
  "internal-testing", "development-preview", "personal", "editorial", "organic-social",
  "commercial-content", "commercial-advertising", "paid-social-advertising",
  "broadcast-advertising", "client-work", "redistribution", "modification", "synchronisation"
]);

const RESTRICTION_OPERATORS_BY_TYPE = {
  "client": ["allow-only", "deny"],
  "territory": ["allow-only", "deny"],
  "platform": ["allow-only", "deny"],
  "distribution-channel": ["allow-only", "deny"],
  "term-production": ["starts-on-or-after"],
  "term-distribution-start": ["starts-on-or-after"],
  "term-distribution-end": ["ends-on-or-before"],
  "attribution": ["required"],
  "modification": ["manual-review"],
  "other": ["manual-review"]
};

const RESTRICTION_CONTEXT_FIELD = {
  "client": "clientId",
  "territory": "territories",
  "platform": "platforms",
  "distribution-channel": "distributionChannels",
  "term-production": "productionDate",
  "term-distribution-start": "distributionStartDate",
  "term-distribution-end": "distributionEndDate"
};

const CONTEXT_FIELDS = new Set([
  "clientId", "territories", "platforms", "distributionChannels",
  "productionDate", "distributionStartDate", "distributionEndDate",
  "attributionConfirmed", "attributionText"
]);

function isPlainObject(v) {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function daysInMonth(year, month) {
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  return [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1];
}

/** Strict real-calendar YYYY-MM-DD validation (shape + component ranges). */
export function isValidCalendarDate(value) {
  if (typeof value !== "string") return false;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  if (!m) return false;
  const year = Number(m[1]), month = Number(m[2]), day = Number(m[3]);
  if (year < 1 || month < 1 || month > 12) return false;
  return day >= 1 && day <= daysInMonth(year, month);
}

/** Validate/normalise one territory value list. Returns { values, problems }. */
function normaliseTerritories(list) {
  const problems = [];
  const values = list.map(v => (typeof v === "string" ? v.trim().toUpperCase() : v));
  if (values.some(v => typeof v !== "string" || v === "")) problems.push("territory values must be non-empty strings");
  if (new Set(values).size !== values.length) problems.push("duplicate territory values after normalisation");
  const hasWorldwide = values.includes("WORLDWIDE");
  if (hasWorldwide && values.length !== 1) problems.push("WORLDWIDE must be the sole territory value");
  for (const v of values) {
    if (v !== "WORLDWIDE" && (typeof v !== "string" || !ISO_3166_1_ALPHA2_SET.has(v))) {
      problems.push(`invalid ISO 3166-1 alpha-2 code: ${String(v)}`);
    }
  }
  return { values, problems };
}

function normaliseStringList(list) {
  const problems = [];
  const values = list.map(v => (typeof v === "string" ? v.trim() : v));
  if (values.some(v => typeof v !== "string" || v === "")) problems.push("values must be non-empty strings");
  if (new Set(values).size !== values.length) problems.push("duplicate values after normalisation");
  return { values, problems };
}

/**
 * Normalise/validate productionContext for restriction evaluation.
 * Returns { fields, malformedFields:Set, unknownFields, malformedWhole }.
 * A malformed field is stored in malformedFields and its value ignored.
 */
function normaliseProductionContext(context) {
  const fields = {};
  const malformedFields = new Set();
  let unknownFields = false;
  let malformedWhole = false;
  if (context === undefined) return { fields, malformedFields, unknownFields, malformedWhole };
  if (!isPlainObject(context)) {
    return { fields, malformedFields, unknownFields, malformedWhole: true };
  }
  unknownFields = Object.keys(context).some(k => !CONTEXT_FIELDS.has(k));

  const stringField = (name) => {
    const v = context[name];
    if (v === undefined || v === null) { fields[name] = null; return; }
    if (typeof v === "string" && v.trim() !== "") fields[name] = v.trim();
    else malformedFields.add(name);
  };
  const listField = (name, territory = false) => {
    const v = context[name];
    if (v === undefined || v === null) { fields[name] = null; return; }
    if (!Array.isArray(v)) { malformedFields.add(name); return; }
    if (v.length === 0) { fields[name] = null; return; }
    const { values, problems } = territory ? normaliseTerritories(v) : normaliseStringList(v);
    if (problems.length) malformedFields.add(name);
    else fields[name] = values;
  };
  const dateField = (name) => {
    const v = context[name];
    if (v === undefined || v === null) { fields[name] = null; return; }
    if (typeof v === "string" && isValidCalendarDate(v.trim())) fields[name] = v.trim();
    else malformedFields.add(name);
  };

  stringField("clientId");
  listField("territories", true);
  listField("platforms");
  listField("distributionChannels");
  dateField("productionDate");
  dateField("distributionStartDate");
  dateField("distributionEndDate");
  if (context.attributionConfirmed === undefined || context.attributionConfirmed === null) fields.attributionConfirmed = null;
  else if (typeof context.attributionConfirmed === "boolean") fields.attributionConfirmed = context.attributionConfirmed;
  else malformedFields.add("attributionConfirmed");
  stringField("attributionText");
  return { fields, malformedFields, unknownFields, malformedWhole };
}

/**
 * Evaluate visual asset restrictions fail-closed.
 * @returns {{ results: Object[], errors: string[] }}
 */
export function validateVisualRestrictions(restrictions, requiredPermittedUses, productionContext) {
  const results = [];
  const errors = [];
  const required = Array.isArray(requiredPermittedUses) ? requiredPermittedUses : [];

  if (!Array.isArray(restrictions)) {
    const reason = "restrictions must be an array";
    results.push({ index: -1, type: null, operator: null, applicableUses: [], status: "invalid", reason });
    errors.push(`Visual asset restriction invalid: ${reason}`);
    return { results, errors };
  }
  if (restrictions.length === 0) return { results, errors };

  const ctx = normaliseProductionContext(productionContext);

  restrictions.forEach((restriction, index) => {
    const problems = [];
    let type = isPlainObject(restriction) ? restriction.type : undefined;
    let operator = isPlainObject(restriction) ? restriction.operator : undefined;

    if (!isPlainObject(restriction)) {
      problems.push("restriction must be an object");
    } else {
      if (typeof type !== "string" || !Object.prototype.hasOwnProperty.call(RESTRICTION_OPERATORS_BY_TYPE, type)) {
        problems.push(`unsupported restriction type: ${String(type)}`);
      } else if (typeof operator !== "string" || !RESTRICTION_OPERATORS_BY_TYPE[type].includes(operator)) {
        problems.push(`unsupported operator "${String(operator)}" for type "${type}"`);
      }
    }

    // values validation
    let values = [];
    if (isPlainObject(restriction)) {
      if (!Array.isArray(restriction.values) || restriction.values.length === 0) {
        problems.push("values must be a non-empty array");
      } else if (typeof type === "string" && RESTRICTION_OPERATORS_BY_TYPE[type]) {
        const norm = type === "territory" ? normaliseTerritories(restriction.values) : normaliseStringList(restriction.values);
        values = norm.values;
        problems.push(...norm.problems);
        if (type === "territory" && operator === "deny" && values.includes("WORLDWIDE")) {
          problems.push("WORLDWIDE must not appear in a deny restriction");
        }
        const needsExactlyOne = ["term-production", "term-distribution-start", "term-distribution-end", "attribution"].includes(type);
        if (needsExactlyOne && values.length !== 1) problems.push(`${type} requires exactly one value`);
        if (type.startsWith("term-") && values.length === 1 && !isValidCalendarDate(values[0])) {
          problems.push(`${type} value must be a real YYYY-MM-DD date`);
        }
      } else {
        const norm = normaliseStringList(restriction.values);
        values = norm.values;
        problems.push(...norm.problems);
      }
    }

    // appliesToUses: absent => all required; present => non-empty valid array (fail closed otherwise)
    let effectiveUses = [...required];
    if (isPlainObject(restriction) && Object.prototype.hasOwnProperty.call(restriction, "appliesToUses")) {
      const a = restriction.appliesToUses;
      if (!Array.isArray(a) || a.length === 0) {
        problems.push("appliesToUses must be a non-empty array when present");
        effectiveUses = [];
      } else {
        const trimmed = a.map(v => (typeof v === "string" ? v.trim() : v));
        if (trimmed.some(v => typeof v !== "string" || !VISUAL_PERMITTED_USES.has(v))) {
          problems.push("appliesToUses contains values outside the permitted-use vocabulary");
        }
        if (new Set(trimmed).size !== trimmed.length) problems.push("appliesToUses contains duplicates");
        effectiveUses = trimmed;
      }
    }
    const applicableUses = effectiveUses.filter(u => required.includes(u));

    const base = { index, type: typeof type === "string" ? type : null, operator: typeof operator === "string" ? operator : null, applicableUses };

    if (problems.length) {
      const reason = problems.join("; ");
      results.push({ ...base, status: "invalid", reason });
      errors.push(`Visual asset restriction[${index}] invalid (${base.type}/${base.operator}): ${reason}`);
      return;
    }
    if (applicableUses.length === 0) {
      results.push({ ...base, status: "not-applicable", reason: "restriction does not apply to any required permitted use" });
      return;
    }
    if (operator === "manual-review") {
      const reason = "manual-review restriction is a permanent blocker in this implementation (no attestation bypass)";
      results.push({ ...base, status: "fail", reason });
      errors.push(`Visual asset restriction[${index}] (${type}) blocks use ${applicableUses.join(", ")}: ${reason}`);
      return;
    }

    const useList = applicableUses.join(", ");
    const notEvaluable = (reason) => {
      results.push({ ...base, status: "not-evaluable", reason });
      errors.push(`Visual asset restriction[${index}] (${type}/${operator}) not evaluable for ${useList}: ${reason}`);
    };

    if (ctx.malformedWhole) return notEvaluable("productionContext is malformed");
    if (ctx.unknownFields) return notEvaluable("productionContext contains unknown fields");

    let passed = false;
    if (type === "attribution") {
      if (ctx.malformedFields.has("attributionConfirmed") || ctx.malformedFields.has("attributionText")) {
        return notEvaluable("attribution context field malformed");
      }
      if (ctx.fields.attributionConfirmed === null || ctx.fields.attributionText === null || ctx.fields.attributionConfirmed === undefined || ctx.fields.attributionText === undefined) {
        return notEvaluable("attribution context missing");
      }
      passed = ctx.fields.attributionConfirmed === true && ctx.fields.attributionText === values[0];
    } else {
      const field = RESTRICTION_CONTEXT_FIELD[type];
      if (ctx.malformedFields.has(field)) return notEvaluable(`${field} malformed in productionContext`);
      const cv = ctx.fields[field];
      if (cv === null || cv === undefined || (Array.isArray(cv) && cv.length === 0) || cv === "") {
        return notEvaluable(`${field} missing in productionContext`);
      }
      if (type === "territory") {
        const contextWorldwide = Array.isArray(cv) && cv.length === 1 && cv[0] === "WORLDWIDE";
        const valuesWorldwide = operator === "allow-only" && values.length === 1 && values[0] === "WORLDWIDE";
        if (operator === "allow-only") {
          // Corrected semantics: individual codes never authorise a WORLDWIDE context.
          passed = valuesWorldwide || (!contextWorldwide && cv.every(c => values.includes(c)));
        } else {
          passed = !contextWorldwide && !cv.some(c => values.includes(c));
        }
      } else if (type.startsWith("term-")) {
        passed = operator === "starts-on-or-after" ? cv >= values[0] : cv <= values[0];
      } else if (Array.isArray(cv)) {
        passed = operator === "allow-only" ? cv.every(c => values.includes(c)) : !cv.some(c => values.includes(c));
      } else {
        passed = operator === "allow-only" ? values.includes(cv) : !values.includes(cv);
      }
    }

    if (passed) {
      results.push({ ...base, status: "pass", reason: "" });
    } else {
      const reason = `production context does not satisfy ${type}/${operator} restriction`;
      results.push({ ...base, status: "fail", reason });
      errors.push(`Visual asset restriction[${index}] (${type}/${operator}) fails for ${useList}: ${reason}`);
    }
  });

  return { results, errors };
}

function makeAudioResult(assetRef, passed, errors, warnings, details) {
  return {
    assetReference: JSON.stringify(assetRef),
    passed,
    errors,
    warnings,
    ...details
  };
}

function makeVisualResult(assetRef, passed, errors, warnings, details) {
  return {
    assetReference: JSON.stringify(assetRef),
    passed,
    errors,
    warnings,
    ...details
  };
}

/**
 * CLI entry point.
 */
async function main() {
  const args = process.argv.slice(2);
  if (args.length < 5) {
    console.error("Usage: node validate-rights.mjs <productionSpec> <audioCatalogue> <visualProvenance> <deliveryMode> <requiredUses...> [--allow-selection-statuses=approved,candidate] [--development-override]");
    process.exit(1);
  }

  const [productionSpecPath, audioCataloguePath, visualProvenancePath, deliveryMode, ...rest] = args;
  let requiredPermittedUses = [];
  let allowedSelectionStatuses = ["approved"];
  let developmentOverride = false;

  for (const arg of rest) {
    if (arg.startsWith("--allow-selection-statuses=")) {
      allowedSelectionStatuses = arg.split("=")[1].split(",");
    } else if (arg === "--development-override") {
      developmentOverride = true;
    } else {
      requiredPermittedUses.push(arg);
    }
  }

  if (!requiredPermittedUses.length) {
    console.error("At least one required permitted use must be specified");
    process.exit(1);
  }

  const result = await validateRights({
    productionSpecPath: resolve(productionSpecPath),
    audioCataloguePath: resolve(audioCataloguePath),
    visualProvenancePath: resolve(visualProvenancePath),
    requiredPermittedUses,
    allowedSelectionStatuses,
    deliveryMode,
    developmentOverride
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