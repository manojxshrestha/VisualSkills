/**
 * VisualSkills deterministic audio asset selection.
 *
 * Consumes a rights-evaluated catalogue (the return value of
 * `evaluateAudioRights()` in ./rights.mjs) and an explicit selection request,
 * then returns ranked candidates whose rights, production eligibility and
 * selection status explicitly permit the requested use.
 *
 * Scope boundaries (enforced by omission):
 *   - Reads catalogue data only. Never reads audio files, scans directories,
 *     resolves paths, calls fs, or performs rights evaluation again.
 *   - Never mutates the input catalogue, its records, or any nested object.
 *   - Never invents catalogue fields, policy rules, permitted-use values or
 *     rightsStatus semantics. Behaviour is derived from the contracts in
 *     ./catalog.mjs, ./rights.mjs and config/audio-policy.json.
 *   - Never treats classification, tags, palette compatibility, provenance or
 *     selectionStatus as evidence of licensing permission. Rights are the
 *     sole gate on eligibility for a use.
 *   - Never forces a selection. Zero candidates and intentional silence are
 *     valid outcomes.
 *
 * Determinism:
 *   - Scoring is a stable weighted sum of boolean/ratio criteria defined here.
 *   - Tie-breaking is lexicographic over (-score, assetId, sourceId,
 *     relativePath), using locale-independent code-unit comparison.
 *   - No randomness, no Date.now(), no filesystem order, no Math.random().
 *
 * Native Node.js only. No third-party dependencies.
 *
 * @module scripts/audio/selection
 */

/** Version of the in-memory selection result structure. */
export const SELECTION_SCHEMA_VERSION = "1.0";

/**
 * Asset kinds this module understands. The selector reads
 * `record.classification.kind` and matches it against the request's `kind`.
 * These are workflow categories only; they never imply licensing.
 */
const SUPPORTED_KINDS = new Set(["music", "sfx"]);

/**
 * selectionStatus values the module recognises. Taken from
 * config/audio-policy.json. The caller controls which of these may be
 * accepted for a given request via request.allowSelectionStatuses.
 */
const SELECTION_STATUS_VALUES = new Set([
  "approved",
  "candidate",
  "review",
  "blocked"
]);

/**
 * rightsStatus values the module recognises. Taken from config/audio-policy.json.
 * Only "verified" can ever be eligible for a requested use; the other three
 * are always rejected.
 */
const ELIGIBLE_RIGHTS_STATUS = "verified";
const RIGHTS_STATUS_VALUES = new Set(["verified", "review", "restricted", "unknown"]);

/** Option keys accepted by selectAudioAssets. Everything else is rejected. */
export const SUPPORTED_REQUEST_KEYS = new Set([
  "requestedUse",
  "kind",
  "allowSelectionStatuses",
  "limit",
  "palette",
  "tags",
  "moods",
  "intensity",
  "sourceIdPreference",
  "excludeAssetIds",
  "weights"
]);

/**
 * Default ranking weights. All contributions are in [0, 1] and are multiplied
 * by their weight before summing. Changing a weight here changes ranking for
 * every caller; callers can override per request via request.weights.
 */
const DEFAULT_WEIGHTS = Object.freeze({
  selectionStatus: 3,   // approved outranks candidate; candidate outranks review
  palette: 2,           // palette id present in record.classification.tags
  mood: 2,              // intersection of requested moods and record moods
  tag: 2,               // intersection of requested tags and record tags
  intensity: 2,         // inverse distance between requested and record intensity
  sourcePreference: 1   // preferred source id boost
});

/** Monotonic rank assigned to each selectionStatus. Higher = stronger candidate. */
const SELECTION_STATUS_RANK = Object.freeze({
  approved: 1.0,
  candidate: 0.5,
  review: 0.0,
  blocked: 0.0
});

/**
 * A ranking contribution for one criterion.
 * @typedef {Object} SelectionReason
 * @property {string} criterion     Criterion id, e.g. "palette".
 * @property {number} weight        Weight applied.
 * @property {number} rawScore      Raw contribution in [0, 1].
 * @property {number} weightedScore rawScore * weight.
 * @property {string} explanation   Short human-readable explanation.
 */

/**
 * A selected candidate.
 * @typedef {Object} SelectionCandidate
 * @property {string} assetId
 * @property {string} sourceId
 * @property {string} relativePath
 * @property {string|null} kind
 * @property {string} selectionStatus
 * @property {string} rightsStatus
 * @property {string[]} permittedUses
 * @property {number} score         Total weighted score.
 * @property {SelectionReason[]} reasons
 */

/**
 * Why a catalogue record was rejected. Kept separate from candidates for
 * explainability; the caller may surface these to the user or operator.
 * @typedef {Object} SelectionRejection
 * @property {string} assetId
 * @property {string} code
 * @property {string} explanation
 */

/**
 * The structured selection outcome.
 * @typedef {Object} SelectionResult
 * @property {string} selectionSchemaVersion
 * @property {{requestedUse: string, kind: string, limit: number}} request
 * @property {{considered: number, eligible: number, selected: number, rejected: number}} counts
 * @property {SelectionCandidate[]} selected
 * @property {SelectionRejection[]} rejections
 */

/**
 * Error thrown for any selection problem. The `code` lets callers branch
 * without string matching; the message is actionable.
 */
export class VisualSkillsSelectionError extends Error {
  /**
   * @param {string} code    Short machine-readable code.
   * @param {string} message Actionable description.
   */
  constructor(code, message) {
    super(message);
    this.name = "VisualSkillsSelectionError";
    this.code = code;
  }
}

/** True when a value is a plain object (not null, not an array). */
function isPlainObject(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** True when a value is a non-empty, non-whitespace string. */
function isNonEmptyString(value) {
  return typeof value === "string" && value.trim().length > 0;
}

/** True when a value is a finite number in the inclusive range [min, max]. */
function isNumberInRange(value, min, max) {
  return typeof value === "number" && Number.isFinite(value) && value >= min && value <= max;
}

/** Locale-independent string comparison by UTF-16 code units. */
function compareCodeUnits(a, b) {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

/**
 * Build a Set of unique, lowercased, trimmed tokens from a list of strings.
 * Non-string entries are rejected via the caller's validator; this helper is
 * only called on validated input.
 */
function toTokenSet(values) {
  const set = new Set();
  for (const value of values) {
    set.add(value.trim().toLowerCase());
  }
  return set;
}

/**
 * Validate the selection request and return a normalised copy that is safe to
 * read repeatedly without re-checking.
 * @param {unknown} request
 * @returns {{
 *   requestedUse: string,
 *   kind: string,
 *   allowSelectionStatuses: Set<string>,
 *   limit: number,
 *   palette: string|null,
 *   tags: Set<string>,
 *   moods: Set<string>,
 *   intensity: number|null,
 *   sourceIdPreference: string|null,
 *   excludeAssetIds: Set<string>,
 *   weights: typeof DEFAULT_WEIGHTS
 * }}
 */
function validateRequest(request) {
  if (!isPlainObject(request)) {
    throw new VisualSkillsSelectionError(
      "INVALID_REQUEST",
      "selectAudioAssets requires a request object describing the selection criteria."
    );
  }

  for (const key of Object.keys(request)) {
    if (!SUPPORTED_REQUEST_KEYS.has(key)) {
      throw new VisualSkillsSelectionError(
        "UNSUPPORTED_REQUEST_KEY",
        `selectAudioAssets does not support request key "${key}". Supported keys: ${Array.from(SUPPORTED_REQUEST_KEYS).join(", ")}.`
      );
    }
  }

  if (!isNonEmptyString(request.requestedUse)) {
    throw new VisualSkillsSelectionError(
      "INVALID_REQUEST",
      'request.requestedUse must be a non-empty permitted-use string (for example "commercial-advertising"). The selector does not invent policy values; use one from config/audio-policy.json.'
    );
  }
  const requestedUse = request.requestedUse.trim();

  if (!isNonEmptyString(request.kind) || !SUPPORTED_KINDS.has(request.kind.trim().toLowerCase())) {
    throw new VisualSkillsSelectionError(
      "INVALID_REQUEST",
      `request.kind must be one of: ${Array.from(SUPPORTED_KINDS).join(", ")}.`
    );
  }
  const kind = request.kind.trim().toLowerCase();

  let allowSelectionStatuses;
  if (request.allowSelectionStatuses === undefined) {
    allowSelectionStatuses = new Set(["approved"]);
  } else {
    if (!Array.isArray(request.allowSelectionStatuses) || request.allowSelectionStatuses.length === 0) {
      throw new VisualSkillsSelectionError(
        "INVALID_REQUEST",
        "request.allowSelectionStatuses must be a non-empty array of selectionStatus values when provided."
      );
    }
    for (const value of request.allowSelectionStatuses) {
      if (!isNonEmptyString(value) || !SELECTION_STATUS_VALUES.has(value)) {
        throw new VisualSkillsSelectionError(
          "INVALID_REQUEST",
          `request.allowSelectionStatuses contains an unknown value: ${JSON.stringify(value)}. Allowed: ${Array.from(SELECTION_STATUS_VALUES).join(", ")}.`
        );
      }
    }
    allowSelectionStatuses = new Set(request.allowSelectionStatuses);
  }

  if (allowSelectionStatuses.has("blocked")) {
    throw new VisualSkillsSelectionError(
      "INVALID_REQUEST",
      'request.allowSelectionStatuses must not include "blocked". Blocked assets are never eligible.'
    );
  }

  let limit = 1;
  if (request.limit !== undefined) {
    if (!Number.isInteger(request.limit) || request.limit < 1) {
      throw new VisualSkillsSelectionError(
        "INVALID_REQUEST",
        "request.limit must be a positive integer when provided."
      );
    }
    limit = request.limit;
  }

  let palette = null;
  if (request.palette !== undefined) {
    if (!isNonEmptyString(request.palette)) {
      throw new VisualSkillsSelectionError(
        "INVALID_REQUEST",
        "request.palette must be a non-empty palette id string when provided."
      );
    }
    palette = request.palette.trim().toLowerCase();
  }

  function validateStringArray(fieldName, value) {
    if (value === undefined) return [];
    if (!Array.isArray(value)) {
      throw new VisualSkillsSelectionError(
        "INVALID_REQUEST",
        `request.${fieldName} must be an array of strings when provided.`
      );
    }
    for (const entry of value) {
      if (!isNonEmptyString(entry)) {
        throw new VisualSkillsSelectionError(
          "INVALID_REQUEST",
          `request.${fieldName} must contain only non-empty strings.`
        );
      }
    }
    return value;
  }

  const tags = toTokenSet(validateStringArray("tags", request.tags));
  const moods = toTokenSet(validateStringArray("moods", request.moods));

  let intensity = null;
  if (request.intensity !== undefined) {
    if (!isNumberInRange(request.intensity, 0, 1)) {
      throw new VisualSkillsSelectionError(
        "INVALID_REQUEST",
        "request.intensity must be a finite number between 0 and 1 when provided."
      );
    }
    intensity = request.intensity;
  }

  let sourceIdPreference = null;
  if (request.sourceIdPreference !== undefined) {
    if (!isNonEmptyString(request.sourceIdPreference)) {
      throw new VisualSkillsSelectionError(
        "INVALID_REQUEST",
        "request.sourceIdPreference must be a non-empty source id string when provided."
      );
    }
    sourceIdPreference = request.sourceIdPreference.trim();
  }

  const excludeAssetIds = new Set(validateStringArray("excludeAssetIds", request.excludeAssetIds));

  let weights = DEFAULT_WEIGHTS;
  if (request.weights !== undefined) {
    if (!isPlainObject(request.weights)) {
      throw new VisualSkillsSelectionError(
        "INVALID_REQUEST",
        "request.weights must be an object of criterion -> non-negative number when provided."
      );
    }
    const merged = { ...DEFAULT_WEIGHTS };
    for (const [key, value] of Object.entries(request.weights)) {
      if (!(key in DEFAULT_WEIGHTS)) {
        throw new VisualSkillsSelectionError(
          "INVALID_REQUEST",
          `request.weights contains an unknown criterion "${key}". Supported: ${Object.keys(DEFAULT_WEIGHTS).join(", ")}.`
        );
      }
      if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
        throw new VisualSkillsSelectionError(
          "INVALID_REQUEST",
          `request.weights.${key} must be a non-negative finite number.`
        );
      }
      merged[key] = value;
    }
    weights = Object.freeze(merged);
  }

  return {
    requestedUse,
    kind,
    allowSelectionStatuses,
    limit,
    palette,
    tags,
    moods,
    intensity,
    sourceIdPreference,
    excludeAssetIds,
    weights
  };
}

/** Structural check on the catalogue. Field semantics are trusted. */
function validateCatalog(catalog) {
  if (!isPlainObject(catalog)) {
    throw new VisualSkillsSelectionError(
      "INVALID_CATALOG",
      "selectAudioAssets requires the catalogue returned by evaluateAudioRights()."
    );
  }
  if (!Array.isArray(catalog.assets)) {
    throw new VisualSkillsSelectionError(
      "INVALID_CATALOG",
      'Catalogue is missing an "assets" array. Pass the value returned by evaluateAudioRights().'
    );
  }
}

/** Safely read a record field, with defaults the caller expects. */
function readRecordClassification(record) {
  if (!isPlainObject(record.classification)) {
    return { kind: null, tags: [], moods: [], intensity: null };
  }
  const c = record.classification;
  return {
    kind: isNonEmptyString(c.kind) ? c.kind.trim().toLowerCase() : null,
    tags: Array.isArray(c.tags) ? c.tags.filter(isNonEmptyString) : [],
    moods: Array.isArray(c.moods) ? c.moods.filter(isNonEmptyString) : [],
    intensity: isNumberInRange(c.intensity, 0, 1) ? c.intensity : null
  };
}

/**
 * Read productionEligibility for the requested use from a rights-evaluated
 * record. Different evaluator implementations may expose this differently; we
 * accept the two shapes the ./rights.mjs contract documents:
 *   - record.productionEligibility: { [use]: { eligible: boolean, reasons?: string[] } }
 *   - record.productionEligibility: { eligibleUses: string[], ineligibleReasons?: {...} }
 * A record without productionEligibility is treated as not evaluated for that
 * use and rejected with PRODUCTION_ELIGIBILITY_MISSING.
 *
 * @returns {{status: "eligible"|"ineligible"|"missing", reasons: string[]}}
 */
function readProductionEligibility(record, requestedUse) {
  const pe = record.productionEligibility;
  if (!isPlainObject(pe)) {
    return { status: "missing", reasons: [] };
  }
  if (isPlainObject(pe[requestedUse])) {
    const entry = pe[requestedUse];
    if (entry.eligible === true) {
      return { status: "eligible", reasons: [] };
    }
    const reasons = Array.isArray(entry.reasons) ? entry.reasons.filter(isNonEmptyString) : [];
    return { status: "ineligible", reasons };
  }
  if (Array.isArray(pe.eligibleUses)) {
    if (pe.eligibleUses.includes(requestedUse)) {
      return { status: "eligible", reasons: [] };
    }
    const reasonMap = isPlainObject(pe.ineligibleReasons) ? pe.ineligibleReasons : null;
    const reasons =
      reasonMap && Array.isArray(reasonMap[requestedUse])
        ? reasonMap[requestedUse].filter(isNonEmptyString)
        : [];
    return { status: "ineligible", reasons };
  }
  return { status: "missing", reasons: [] };
}

/**
 * Compute palette contribution. A palette id matches when it appears in
 * record.classification.tags after lowercasing. Palette compatibility never
 * confers licensing permission; see the rights gate above.
 */
function scorePalette(request, classification) {
  if (!request.palette) {
    return { rawScore: 0, explanation: "no palette requested" };
  }
  const tagSet = toTokenSet(classification.tags);
  if (tagSet.has(request.palette)) {
    return { rawScore: 1, explanation: `palette "${request.palette}" present in record tags` };
  }
  return { rawScore: 0, explanation: `palette "${request.palette}" not present in record tags` };
}

/** Set-intersection ratio over request.moods vs record.moods. */
function scoreMoods(request, classification) {
  if (request.moods.size === 0) {
    return { rawScore: 0, explanation: "no moods requested" };
  }
  const recordMoods = toTokenSet(classification.moods);
  if (recordMoods.size === 0) {
    return { rawScore: 0, explanation: "record has no moods to compare" };
  }
  let matches = 0;
  for (const mood of request.moods) {
    if (recordMoods.has(mood)) matches++;
  }
  const rawScore = matches / request.moods.size;
  return {
    rawScore,
    explanation: `${matches}/${request.moods.size} requested moods matched`
  };
}

/** Set-intersection ratio over request.tags vs record.tags. */
function scoreTags(request, classification) {
  if (request.tags.size === 0) {
    return { rawScore: 0, explanation: "no tags requested" };
  }
  const recordTags = toTokenSet(classification.tags);
  if (recordTags.size === 0) {
    return { rawScore: 0, explanation: "record has no tags to compare" };
  }
  let matches = 0;
  for (const tag of request.tags) {
    if (recordTags.has(tag)) matches++;
  }
  const rawScore = matches / request.tags.size;
  return {
    rawScore,
    explanation: `${matches}/${request.tags.size} requested tags matched`
  };
}

/** 1 - distance between requested and record intensity, both in [0, 1]. */
function scoreIntensity(request, classification) {
  if (request.intensity === null) {
    return { rawScore: 0, explanation: "no intensity requested" };
  }
  if (classification.intensity === null) {
    return { rawScore: 0, explanation: "record has no intensity to compare" };
  }
  const rawScore = 1 - Math.abs(request.intensity - classification.intensity);
  return {
    rawScore,
    explanation: `requested ${request.intensity.toFixed(2)} vs record ${classification.intensity.toFixed(2)}`
  };
}

/** Preferred source id boost. */
function scoreSourcePreference(request, record) {
  if (!request.sourceIdPreference) {
    return { rawScore: 0, explanation: "no source preference" };
  }
  if (record.sourceId === request.sourceIdPreference) {
    return { rawScore: 1, explanation: `matches preferred source "${request.sourceIdPreference}"` };
  }
  return { rawScore: 0, explanation: `does not match preferred source "${request.sourceIdPreference}"` };
}

/** Monotonic selectionStatus rank. */
function scoreSelectionStatus(record) {
  const rank = SELECTION_STATUS_RANK[record.selectionStatus] ?? 0;
  return {
    rawScore: rank,
    explanation: `selectionStatus "${record.selectionStatus}" has rank ${rank}`
  };
}

/** Add one criterion's contribution to the running reasons/score. */
function applyCriterion(reasons, totals, criterion, weight, contribution) {
  const weightedScore = contribution.rawScore * weight;
  reasons.push({
    criterion,
    weight,
    rawScore: contribution.rawScore,
    weightedScore,
    explanation: contribution.explanation
  });
  totals.score += weightedScore;
}

/**
 * Select audio assets for a request against a rights-evaluated catalogue.
 *
 * The caller is responsible for choosing silence over any returned candidate.
 * An empty `selected` array is a legitimate, intentional outcome; it is not an
 * error. Review the diagnostics in `rejections` to understand why.
 *
 * @param {Object} catalog              Return value of evaluateAudioRights().
 * @param {Object} request              Selection request; see SUPPORTED_REQUEST_KEYS.
 * @returns {SelectionResult}
 * @throws {VisualSkillsSelectionError} For an invalid catalogue or request.
 */
export function selectAudioAssets(catalog, request) {
  validateCatalog(catalog);
  const normalised = validateRequest(request);

  /** @type {SelectionCandidate[]} */
  const candidates = [];
  /** @type {SelectionRejection[]} */
  const rejections = [];

  let considered = 0;

  for (const record of catalog.assets) {
    if (!isPlainObject(record) || !isNonEmptyString(record.assetId)) {
      // Malformed records are a catalogue problem; report them rather than
      // silently dropping them, but keep processing the others.
      rejections.push({
        assetId: typeof record?.assetId === "string" ? record.assetId : "(unknown)",
        code: "RECORD_MALFORMED",
        explanation: "Catalogue record is missing a valid assetId; skipping."
      });
      continue;
    }

    considered++;

    if (normalised.excludeAssetIds.has(record.assetId)) {
      rejections.push({
        assetId: record.assetId,
        code: "EXCLUDED_BY_REQUEST",
        explanation: "Asset is listed in request.excludeAssetIds."
      });
      continue;
    }

    const classification = readRecordClassification(record);
    if (classification.kind !== normalised.kind) {
      rejections.push({
        assetId: record.assetId,
        code: "KIND_MISMATCH",
        explanation: `classification.kind is ${classification.kind === null ? "unclassified" : `"${classification.kind}"`} but request.kind is "${normalised.kind}".`
      });
      continue;
    }

    if (!RIGHTS_STATUS_VALUES.has(record.rightsStatus)) {
      rejections.push({
        assetId: record.assetId,
        code: "RIGHTS_STATUS_INVALID",
        explanation: `rightsStatus "${record.rightsStatus}" is not a recognised value. Only "verified" is ever eligible.`
      });
      continue;
    }

    if (record.rightsStatus !== ELIGIBLE_RIGHTS_STATUS) {
      rejections.push({
        assetId: record.assetId,
        code: `RIGHTS_STATUS_${record.rightsStatus.toUpperCase()}`,
        explanation: `rightsStatus "${record.rightsStatus}" does not permit any requested use.`
      });
      continue;
    }

    const permittedUses = Array.isArray(record.permittedUses) ? record.permittedUses : [];
    if (!permittedUses.includes(normalised.requestedUse)) {
      rejections.push({
        assetId: record.assetId,
        code: "PERMITTED_USE_MISSING",
        explanation: `permittedUses does not contain "${normalised.requestedUse}".`
      });
      continue;
    }

    const eligibility = readProductionEligibility(record, normalised.requestedUse);
    if (eligibility.status === "missing") {
      rejections.push({
        assetId: record.assetId,
        code: "PRODUCTION_ELIGIBILITY_MISSING",
        explanation: `productionEligibility for "${normalised.requestedUse}" has not been evaluated for this record. Re-run evaluateAudioRights() with the correct production context.`
      });
      continue;
    }
    if (eligibility.status === "ineligible") {
      rejections.push({
        assetId: record.assetId,
        code: "PRODUCTION_INELIGIBLE",
        explanation: eligibility.reasons.length
          ? `productionEligibility denied "${normalised.requestedUse}": ${eligibility.reasons.join("; ")}.`
          : `productionEligibility denied "${normalised.requestedUse}".`
      });
      continue;
    }

    if (!SELECTION_STATUS_VALUES.has(record.selectionStatus)) {
      rejections.push({
        assetId: record.assetId,
        code: "SELECTION_STATUS_INVALID",
        explanation: `selectionStatus "${record.selectionStatus}" is not a recognised value.`
      });
      continue;
    }
    if (record.selectionStatus === "blocked") {
      rejections.push({
        assetId: record.assetId,
        code: "SELECTION_STATUS_BLOCKED",
        explanation: "selectionStatus is blocked. Blocked assets are never eligible."
      });
      continue;
    }
    if (!normalised.allowSelectionStatuses.has(record.selectionStatus)) {
      rejections.push({
        assetId: record.assetId,
        code: "SELECTION_STATUS_NOT_ALLOWED",
        explanation: `selectionStatus "${record.selectionStatus}" is not in request.allowSelectionStatuses (${Array.from(normalised.allowSelectionStatuses).join(", ")}). The selector will not silently promote it.`
      });
      continue;
    }

    // Record is eligible. Compute ranking contributions.
    const reasons = [];
    const totals = { score: 0 };

    applyCriterion(reasons, totals, "selectionStatus", normalised.weights.selectionStatus, scoreSelectionStatus(record));
    applyCriterion(reasons, totals, "palette",         normalised.weights.palette,         scorePalette(normalised, classification));
    applyCriterion(reasons, totals, "mood",            normalised.weights.mood,            scoreMoods(normalised, classification));
    applyCriterion(reasons, totals, "tag",             normalised.weights.tag,             scoreTags(normalised, classification));
    applyCriterion(reasons, totals, "intensity",       normalised.weights.intensity,       scoreIntensity(normalised, classification));
    applyCriterion(reasons, totals, "sourcePreference",normalised.weights.sourcePreference,scoreSourcePreference(normalised, record));

    candidates.push({
      assetId: record.assetId,
      sourceId: record.sourceId,
      relativePath: record.relativePath,
      kind: classification.kind,
      selectionStatus: record.selectionStatus,
      rightsStatus: record.rightsStatus,
      permittedUses: permittedUses.slice(),
      score: totals.score,
      reasons
    });
  }

  // Deterministic rank: highest score first, then lexicographic tie-break on
  // assetId, sourceId, relativePath.
  candidates.sort((a, b) => {
    if (a.score !== b.score) return b.score - a.score;
    const byAsset = compareCodeUnits(a.assetId, b.assetId);
    if (byAsset !== 0) return byAsset;
    const bySource = compareCodeUnits(a.sourceId, b.sourceId);
    if (bySource !== 0) return bySource;
    return compareCodeUnits(a.relativePath, b.relativePath);
  });

  // Deterministic rejection order, for readable diagnostics.
  rejections.sort((a, b) => {
    const byAsset = compareCodeUnits(a.assetId, b.assetId);
    if (byAsset !== 0) return byAsset;
    return compareCodeUnits(a.code, b.code);
  });

  const selected = candidates.slice(0, normalised.limit);

  return {
    selectionSchemaVersion: SELECTION_SCHEMA_VERSION,
    request: {
      requestedUse: normalised.requestedUse,
      kind: normalised.kind,
      limit: normalised.limit
    },
    counts: {
      considered,
      eligible: candidates.length,
      selected: selected.length,
      rejected: rejections.length
    },
    selected,
    rejections
  };
}
