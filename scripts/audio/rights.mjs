/**
 * VisualSkills audio rights evaluation.
 *
 * Deterministic resolution of each catalogue asset's rightsStatus and
 * permittedUses against config/audio-policy.json and a set of project-local
 * rights declarations carried on the production context. Also evaluates
 * per-asset eligibility for each requested use in the production context.
 *
 * Scope boundaries (enforced by omission):
 *   - Reads the given catalogue, policy and productionContext only. Writes
 *     nothing. Never scans directories, reads audio files or modifies source
 *     assets.
 *   - Never mutates the input catalogue or policy. Returns a new catalogue
 *     object with new asset records.
 *   - Never infers rights from filenames, paths, extensions, source ids or
 *     user assumptions. Only declarations drive resolution.
 *   - Never performs catalogue generation or audio selection. Rights
 *     evaluation only.
 *
 * Authoritative references:
 *   - AGENTS.md
 *   - .agents/skills/visualskills/SKILL.md (Step 6)
 *   - config/audio-policy.json (v1.9) is the single source of truth for every
 *     policy rule. This module never invents or reinterprets its fields.
 *
 * Native Node.js only. No third-party dependencies.
 *
 * @module scripts/audio/rights
 */

/** Policy schema version this module understands. */
export const SUPPORTED_POLICY_SCHEMA_VERSION = "1.9";

/** Hexadecimal SHA-256, 64 characters (normalised to lowercase for comparison). */
const SHA256_PATTERN = /^[A-Fa-f0-9]{64}$/;

/** YYYY-MM-DD ISO 8601 full-date pattern. */
const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/** ISO 3166-1 alpha-2 country code pattern (two uppercase letters). */
const ISO_COUNTRY_PATTERN = /^[A-Z]{2}$/;

/** Reserved territory token permitted only as the sole allow-only value. */
const WORLDWIDE_TOKEN = "WORLDWIDE";

/** Declaration-class names used throughout the evaluation. */
const CLASS_VALID_COVERING = "valid-covering";
const CLASS_VALID_NON_COVERING = "valid-non-covering";
const CLASS_INVALID_COVERAGE_UNCERTAIN = "invalid-coverage-uncertain";
const CLASS_INVALID_NON_COVERING = "invalid-non-covering";

/** rightsStatus values used by this module. */
const STATUS_VERIFIED = "verified";
const STATUS_REVIEW = "review";
const STATUS_RESTRICTED = "restricted";
const STATUS_UNKNOWN = "unknown";

/** verificationBasis values. */
const BASIS_USER_DECLARATION = "user-declaration";
const BASIS_DOCUMENTED = "documented-licence-evidence";
const BASIS_INDEPENDENT_REVIEW = "independent-review";

/** Alternate development context permissions. */
const DEV_CONTEXT_INTERNAL_TESTING = "internal-testing";
const DEV_CONTEXT_DEV_PREVIEW = "development-preview";

/**
 * Scopes and verification bases this evaluator implements. The policy is
 * required to define exactly these values; an unknown value would be read
 * with the wrong semantics, so policy validation fails instead.
 */
const SUPPORTED_SCOPES = ["source", "assetGroup", "asset"];
const SUPPORTED_VERIFICATION_BASES = [
  BASIS_USER_DECLARATION,
  BASIS_DOCUMENTED,
  BASIS_INDEPENDENT_REVIEW
];

/**
 * Production-context fields this evaluator reads. Every one must be defined
 * in policy.productionContext.fields with a type and required flag.
 */
const CONTEXT_FIELD_NAMES = [
  "requestedUses",
  "clientId",
  "territories",
  "platforms",
  "distributionChannels",
  "productionDate",
  "distributionStartDate",
  "distributionEndDate",
  "attributionConfirmed",
  "attributionText"
];

/**
 * Declaration fields this evaluator validates independently of the policy
 * requiredFields list. The policy must still list them as required.
 */
const EVALUATOR_REQUIRED_DECLARATION_FIELDS = [
  "declarationId",
  "scope",
  "scopeReference",
  "declaredBy",
  "declaredByRole",
  "declaredByOrganization",
  "dateDeclared",
  "verificationBasis",
  "evidenceType",
  "evidenceReference",
  "permittedUses",
  "limitations"
];

/** Fields independent-review declarations must carry, per policy. */
const INDEPENDENT_REVIEW_FIELDS = [
  "reviewerIdentity",
  "reviewDate",
  "reviewScope",
  "reviewConclusion",
  "reviewerIndependenceAttested",
  "evidenceExaminedAttested"
];

/**
 * Operator/type pairs this evaluator implements. evaluateLimitation() has a
 * branch per type, so a policy that adds or reassigns a type or operator would
 * be evaluated with the wrong semantics. Validation compares the policy
 * against these exact sets and fails clearly on a mismatch.
 */
const IMPLEMENTED_OPERATOR_TYPES = Object.freeze({
  "allow-only": ["client", "territory", "platform", "distribution-channel"],
  deny: ["client", "territory", "platform", "distribution-channel"],
  required: ["attribution"],
  "starts-on-or-after": ["term-production", "term-distribution-start"],
  "ends-on-or-before": ["term-distribution-end"],
  "manual-review": ["modification", "other"]
});

/**
 * Reverse map from limitation type to the operators the evaluator handles.
 * Derived from IMPLEMENTED_OPERATOR_TYPES so the two directions cannot drift.
 */
const IMPLEMENTED_TYPE_OPERATORS = (() => {
  const out = {};
  for (const [operator, types] of Object.entries(IMPLEMENTED_OPERATOR_TYPES)) {
    for (const type of types) {
      if (!out[type]) out[type] = [];
      out[type].push(operator);
    }
  }
  return out;
})();

/**
 * Unicode simple case folding (Unicode CaseFolding.txt, statuses C and S).
 *
 * String#toLowerCase() is full lowercasing, not simple case folding: it
 * expands U+0130, folds Cherokee lowercase letters the wrong way, and leaves
 * final sigma and several Greek symbol variants unfolded. This table lists the
 * code points whose simple fold differs from toLowerCase(); all other code
 * points fold through toLowerCase() when that returns one code point.
 *
 * The two contiguous ranges are added programmatically below. Generated from
 * CaseFolding-18.0.0.txt.
 */
const SIMPLE_FOLD_OVERRIDES = new Map([
  [0x00b5, 0x03bc],
  [0x017f, 0x0073],
  [0x0345, 0x03b9],
  [0x03c2, 0x03c3],
  [0x03d0, 0x03b2],
  [0x03d1, 0x03b8],
  [0x03d5, 0x03c6],
  [0x03d6, 0x03c0],
  [0x03f0, 0x03ba],
  [0x03f1, 0x03c1],
  [0x03f5, 0x03b5],
  [0x1c80, 0x0432],
  [0x1c81, 0x0434],
  [0x1c82, 0x043e],
  [0x1c83, 0x0441],
  [0x1c84, 0x0442],
  [0x1c85, 0x0442],
  [0x1c86, 0x044a],
  [0x1c87, 0x0463],
  [0x1c88, 0xa64b],
  [0x1e9b, 0x1e61],
  [0x1fbe, 0x03b9],
  [0x1fd3, 0x0390],
  [0x1fe3, 0x03b0],
  [0xa7dd, 0x0277],
  [0xa7e2, 0x027c],
  [0xab6c, 0xab4b],
  [0xab6d, 0xab4c],
  [0xfb05, 0xfb06],
  [0x1df40, 0x1df41],
  [0x1df48, 0x1df49],
  [0x1df4a, 0x1df4b],
  [0x1df4d, 0x1df4e],
  [0x1df51, 0x1df52],
  [0x1df68, 0x1df69],
  [0x1df6a, 0x1df6b],
  [0x1df6c, 0x1df6d],
  [0x1df6e, 0x1df6f],
  [0x1df72, 0x1df73],
  [0x1df74, 0x1df75],
  [0x1df76, 0x1df77],
  [0x1df78, 0x1df79],
  [0x1df7a, 0x1df7b],
  [0x1df7c, 0x1df7d],
  [0x1df7e, 0x1df7f],
  [0x1df95, 0x00df]
]);

// Cherokee lowercase letters fold to their uppercase counterparts (the
// opposite direction from lowercasing), and Cherokee capitals fold to
// themselves.
for (let i = 0; i < 0x50; i += 1) SIMPLE_FOLD_OVERRIDES.set(0xab70 + i, 0x13a0 + i);
for (let i = 0; i < 6; i += 1) SIMPLE_FOLD_OVERRIDES.set(0x13f8 + i, 0x13f0 + i);

/**
 * Error thrown for structural problems: an invalid policy, a malformed
 * production context, or a malformed caller input that prevents evaluation.
 * Per-declaration validity failures do NOT throw: the policy requires them to
 * resolve into diagnostic states on affected assets.
 */
export class VisualSkillsRightsError extends Error {
  /**
   * @param {string} code    Short machine-readable code.
   * @param {string} message Actionable description.
   */
  constructor(code, message) {
    super(message);
    this.name = "VisualSkillsRightsError";
    this.code = code;
  }
}

/* ------------------------------------------------------------------------- */
/* Type-check helpers                                                        */
/* ------------------------------------------------------------------------- */

function isPlainObject(v) {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}
function isNonEmptyString(v) {
  return typeof v === "string" && v.trim().length > 0;
}
function isBool(v) {
  return typeof v === "boolean";
}
function isArr(v) {
  return Array.isArray(v);
}
function isTrue(v) {
  return v === true;
}
function compareCodeUnits(a, b) {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

/* ------------------------------------------------------------------------- */
/* Policy validation (structural; fails with a clear error)                  */
/* ------------------------------------------------------------------------- */

function policyFail(message) {
  throw new VisualSkillsRightsError("INVALID_POLICY", message);
}

function policyObject(value, label) {
  if (!isPlainObject(value)) policyFail(`${label} must be an object.`);
  return value;
}

function policyString(value, label) {
  if (!isNonEmptyString(value)) policyFail(`${label} must be a non-empty string.`);
  return value;
}

function policyStringArray(value, label, { minLength = 0, unique = false } = {}) {
  if (!isArr(value)) policyFail(`${label} must be an array.`);
  if (value.length < minLength) {
    policyFail(`${label} must contain at least ${minLength} item(s).`);
  }
  const seen = new Set();
  value.forEach((item, i) => {
    if (!isNonEmptyString(item)) policyFail(`${label}[${i}] must be a non-empty string.`);
    if (unique) {
      if (seen.has(item)) policyFail(`${label} contains duplicate value: ${item}`);
      seen.add(item);
    }
  });
  return value;
}

function policySameStringSet(actual, expected, label) {
  const actualSet = new Set(actual);
  const expectedSet = new Set(expected);
  for (const value of expectedSet) {
    if (!actualSet.has(value)) policyFail(`${label} is missing required value: ${value}`);
  }
  for (const value of actualSet) {
    if (!expectedSet.has(value)) policyFail(`${label} contains unsupported value: ${value}`);
  }
}

function policySameStringSetFromKeys(object, expected, label) {
  policySameStringSet(Object.keys(object), expected, label);
}

/**
 * Validate every policy field this evaluator reads. The policy is the sole
 * authority for rule content; this function only proves that the structures it
 * depends on exist with the expected types and that the vocabulary matches the
 * semantics implemented here. It never repairs or coerces the policy.
 *
 * @param {Object} policy Parsed config/audio-policy.json.
 */
function requirePolicy(policy) {
  if (!isPlainObject(policy)) {
    throw new VisualSkillsRightsError(
      "INVALID_POLICY",
      "policy must be the parsed object loaded from config/audio-policy.json."
    );
  }
  if (policy.schemaVersion !== SUPPORTED_POLICY_SCHEMA_VERSION) {
    throw new VisualSkillsRightsError(
      "UNSUPPORTED_POLICY_SCHEMA",
      `scripts/audio/rights.mjs requires policy schemaVersion "${SUPPORTED_POLICY_SCHEMA_VERSION}" (found "${String(
        policy.schemaVersion
      )}"). Update the policy or this module before evaluating rights.`
    );
  }

  const permittedUses = policyStringArray(policy.permittedUseValues, "policy.permittedUseValues", {
    minLength: 1,
    unique: true
  });
  const permittedUseSet = new Set(permittedUses);

  // Permissions are exact; no use implies another.
  const permissionMatching = policyObject(policy.permissionMatching, "policy.permissionMatching");
  if (permissionMatching.mode !== "exact") {
    policyFail('policy.permissionMatching.mode must be "exact".');
  }
  const impliedUses = policyObject(
    permissionMatching.impliedUses,
    "policy.permissionMatching.impliedUses"
  );
  if (Object.keys(impliedUses).length !== 0) {
    policyFail(
      "policy.permissionMatching.impliedUses must be empty; this evaluator never infers one use from another."
    );
  }

  // SHA-256 structure and normal form.
  const hashValidation = policyObject(policy.hashValidation, "policy.hashValidation");
  if (hashValidation.algorithm !== "sha256") {
    policyFail('policy.hashValidation.algorithm must be "sha256".');
  }
  if (hashValidation.normalForm !== "lowercase") {
    policyFail('policy.hashValidation.normalForm must be "lowercase" for this evaluator.');
  }
  const hashPattern = policyString(hashValidation.pattern, "policy.hashValidation.pattern");
  let hashRegExp;
  try {
    hashRegExp = new RegExp(hashPattern);
  } catch (e) {
    policyFail(`policy.hashValidation.pattern is not a valid regular expression: ${e.message}`);
  }
  if (!hashRegExp.test("a".repeat(64)) || !hashRegExp.test("A".repeat(64))) {
    policyFail("policy.hashValidation.pattern must accept valid uppercase and lowercase SHA-256 values.");
  }
  if (
    hashRegExp.test("a".repeat(63)) ||
    hashRegExp.test("a".repeat(65)) ||
    hashRegExp.test("g".repeat(64))
  ) {
    policyFail("policy.hashValidation.pattern must reject malformed SHA-256 values.");
  }

  // Production-context fields the evaluator reads.
  const productionContext = policyObject(policy.productionContext, "policy.productionContext");
  const contextFields = policyObject(
    productionContext.fields,
    "policy.productionContext.fields"
  );
  for (const fieldName of CONTEXT_FIELD_NAMES) {
    const def = policyObject(
      contextFields[fieldName],
      `policy.productionContext.fields.${fieldName}`
    );
    policyString(def.type, `policy.productionContext.fields.${fieldName}.type`);
    if (!isBool(def.required)) {
      policyFail(`policy.productionContext.fields.${fieldName}.required must be a boolean.`);
    }
  }
  if (contextFields.requestedUses.required !== true) {
    policyFail("policy.productionContext.fields.requestedUses.required must be true.");
  }

  // Limitation operators and their context mappings.
  const limitationOperators = policyObject(
    policy.limitationOperators,
    "policy.limitationOperators"
  );
  for (const operatorName of Object.keys(limitationOperators)) {
    if (!(operatorName in IMPLEMENTED_OPERATOR_TYPES)) {
      policyFail(
        `policy.limitationOperators contains operator "${operatorName}", which this evaluator does not implement.`
      );
    }
  }
  for (const [operatorName, expectedTypes] of Object.entries(IMPLEMENTED_OPERATOR_TYPES)) {
    const def = policyObject(
      limitationOperators[operatorName],
      `policy.limitationOperators.${operatorName}`
    );
    const allowedTypes = policyStringArray(
      def.allowedTypes,
      `policy.limitationOperators.${operatorName}.allowedTypes`,
      { minLength: 1, unique: true }
    );
    policySameStringSet(
      allowedTypes,
      expectedTypes,
      `policy.limitationOperators.${operatorName}.allowedTypes`
    );
    const contextFieldByType = policyObject(
      def.contextFieldByType,
      `policy.limitationOperators.${operatorName}.contextFieldByType`
    );
    if (operatorName === "manual-review") {
      // manual-review never compares against the production context.
      if (Object.keys(contextFieldByType).length !== 0) {
        policyFail(
          "policy.limitationOperators.manual-review.contextFieldByType must be empty."
        );
      }
      continue;
    }
    for (const type of expectedTypes) {
      const mapping = policyString(
        contextFieldByType[type],
        `policy.limitationOperators.${operatorName}.contextFieldByType.${type}`
      );
      const references = mapping.split(/\s+and\s+/);
      for (const reference of references) {
        const match = reference.trim().match(/^productionContext\.([A-Za-z0-9_]+)$/);
        if (!match) {
          policyFail(
            `policy.limitationOperators.${operatorName}.contextFieldByType.${type} must reference productionContext.<field>.`
          );
        }
        if (!CONTEXT_FIELD_NAMES.includes(match[1])) {
          policyFail(
            `policy.limitationOperators.${operatorName}.contextFieldByType.${type} references undefined production context field "${match[1]}".`
          );
        }
      }
    }
  }

  // Limitation types and their operator assignments.
  const limitationTypes = policyObject(policy.limitationTypes, "policy.limitationTypes");
  policySameStringSetFromKeys(
    limitationTypes,
    Object.keys(IMPLEMENTED_TYPE_OPERATORS),
    "policy.limitationTypes"
  );
  for (const [typeName, expectedOperators] of Object.entries(IMPLEMENTED_TYPE_OPERATORS)) {
    const def = policyObject(limitationTypes[typeName], `policy.limitationTypes.${typeName}`);
    const operators = policyStringArray(
      def.operator,
      `policy.limitationTypes.${typeName}.operator`,
      { minLength: 1, unique: true }
    );
    policySameStringSet(
      operators,
      expectedOperators,
      `policy.limitationTypes.${typeName}.operator`
    );
  }

  // Per-type limitation value documentation must cover every supported type.
  const limitationValueValidation = policyObject(
    policy.limitationValueValidation,
    "policy.limitationValueValidation"
  );
  const limitationValuesByType = policyObject(
    limitationValueValidation.byType,
    "policy.limitationValueValidation.byType"
  );
  for (const typeName of Object.keys(IMPLEMENTED_TYPE_OPERATORS)) {
    const def = policyObject(
      limitationValuesByType[typeName],
      `policy.limitationValueValidation.byType.${typeName}`
    );
    policyString(def.cardinality, `policy.limitationValueValidation.byType.${typeName}.cardinality`);
    policyString(def.valueRule, `policy.limitationValueValidation.byType.${typeName}.valueRule`);
    policyString(
      def.normalisation,
      `policy.limitationValueValidation.byType.${typeName}.normalisation`
    );
    policyStringArray(
      def.invalidExamples,
      `policy.limitationValueValidation.byType.${typeName}.invalidExamples`,
      { minLength: 1 }
    );
  }

  // Attribution matching rules.
  const constraintEvaluation = policyObject(
    policy.constraintEvaluation,
    "policy.constraintEvaluation"
  );
  const attributionEnforcement = policyObject(
    constraintEvaluation.attributionEnforcement,
    "policy.constraintEvaluation.attributionEnforcement"
  );
  const matchingRule = policyObject(
    attributionEnforcement.matchingRule,
    "policy.constraintEvaluation.attributionEnforcement.matchingRule"
  );
  if (matchingRule.declarationField !== "attributionMatch") {
    policyFail(
      'policy.constraintEvaluation.attributionEnforcement.matchingRule.declarationField must be "attributionMatch".'
    );
  }
  const allowedMatchModes = policyStringArray(
    matchingRule.allowedValues,
    "policy.constraintEvaluation.attributionEnforcement.matchingRule.allowedValues",
    { minLength: 1, unique: true }
  );
  policySameStringSet(
    allowedMatchModes,
    ["exact", "case-insensitive"],
    "policy.constraintEvaluation.attributionEnforcement.matchingRule.allowedValues"
  );
  if (matchingRule.default !== "exact") {
    policyFail(
      'policy.constraintEvaluation.attributionEnforcement.matchingRule.default must be "exact".'
    );
  }

  // Declaration structure.
  const rightsDeclarations = policyObject(
    policy.rightsDeclarations,
    "policy.rightsDeclarations"
  );
  const requiredFields = policyStringArray(
    rightsDeclarations.requiredFields,
    "policy.rightsDeclarations.requiredFields",
    { minLength: 1, unique: true }
  );
  for (const field of EVALUATOR_REQUIRED_DECLARATION_FIELDS) {
    if (!requiredFields.includes(field)) {
      policyFail(`policy.rightsDeclarations.requiredFields must include ${field}.`);
    }
  }
  const scopeOptions = policyStringArray(
    rightsDeclarations.scopeOptions,
    "policy.rightsDeclarations.scopeOptions",
    { minLength: 1, unique: true }
  );
  policySameStringSet(scopeOptions, SUPPORTED_SCOPES, "policy.rightsDeclarations.scopeOptions");

  const basisValues = policyStringArray(
    rightsDeclarations.verificationBasisValues,
    "policy.rightsDeclarations.verificationBasisValues",
    { minLength: 1, unique: true }
  );
  policySameStringSet(
    basisValues,
    SUPPORTED_VERIFICATION_BASES,
    "policy.rightsDeclarations.verificationBasisValues"
  );

  const evidenceTypeValues = policyStringArray(
    rightsDeclarations.evidenceTypeValues,
    "policy.rightsDeclarations.evidenceTypeValues",
    { minLength: 1, unique: true }
  );
  const evidenceTypeSet = new Set(evidenceTypeValues);

  const basisRequirements = policyObject(
    rightsDeclarations.verificationBasisRequirements,
    "policy.rightsDeclarations.verificationBasisRequirements"
  );
  policySameStringSetFromKeys(
    basisRequirements,
    SUPPORTED_VERIFICATION_BASES,
    "policy.rightsDeclarations.verificationBasisRequirements"
  );
  for (const basis of SUPPORTED_VERIFICATION_BASES) {
    const def = policyObject(
      basisRequirements[basis],
      `policy.rightsDeclarations.verificationBasisRequirements.${basis}`
    );
    const evidenceType = def.evidenceType;
    if (isArr(evidenceType)) {
      policyStringArray(
        evidenceType,
        `policy.rightsDeclarations.verificationBasisRequirements.${basis}.evidenceType`,
        { minLength: 1, unique: true }
      );
      for (const value of evidenceType) {
        if (!evidenceTypeSet.has(value)) {
          policyFail(
            `policy.rightsDeclarations.verificationBasisRequirements.${basis}.evidenceType contains unknown evidence type: ${value}`
          );
        }
      }
    } else {
      policyString(
        evidenceType,
        `policy.rightsDeclarations.verificationBasisRequirements.${basis}.evidenceType`
      );
      if (!evidenceTypeSet.has(evidenceType)) {
        policyFail(
          `policy.rightsDeclarations.verificationBasisRequirements.${basis}.evidenceType is not in evidenceTypeValues.`
        );
      }
    }
    const additional = policyStringArray(
      def.additionalRequiredFields,
      `policy.rightsDeclarations.verificationBasisRequirements.${basis}.additionalRequiredFields`,
      { unique: true }
    );
    if (basis === BASIS_INDEPENDENT_REVIEW) {
      for (const field of INDEPENDENT_REVIEW_FIELDS) {
        if (!additional.includes(field)) {
          policyFail(
            `independent-review must require ${field}; policy.rightsDeclarations.verificationBasisRequirements.${basis}.additionalRequiredFields is missing it.`
          );
        }
      }
      const shape = policyObject(
        def.reviewerIdentityShape,
        `policy.rightsDeclarations.verificationBasisRequirements.${basis}.reviewerIdentityShape`
      );
      const subFields = policyStringArray(
        shape.requiredSubFields,
        `policy.rightsDeclarations.verificationBasisRequirements.${basis}.reviewerIdentityShape.requiredSubFields`,
        { minLength: 1, unique: true }
      );
      policySameStringSet(
        subFields,
        ["name", "organization"],
        `policy.rightsDeclarations.verificationBasisRequirements.${basis}.reviewerIdentityShape.requiredSubFields`
      );
      policyString(
        shape.independenceRule,
        `policy.rightsDeclarations.verificationBasisRequirements.${basis}.reviewerIdentityShape.independenceRule`
      );
    }
  }

  const scopeRequirements = policyObject(
    rightsDeclarations.scopeRequirements,
    "policy.rightsDeclarations.scopeRequirements"
  );
  policySameStringSetFromKeys(
    scopeRequirements,
    SUPPORTED_SCOPES,
    "policy.rightsDeclarations.scopeRequirements"
  );
  for (const scope of SUPPORTED_SCOPES) {
    const def = policyObject(
      scopeRequirements[scope],
      `policy.rightsDeclarations.scopeRequirements.${scope}`
    );
    policyString(
      def.scopeReference,
      `policy.rightsDeclarations.scopeRequirements.${scope}.scopeReference`
    );
    const additional = policyStringArray(
      def.additionalRequiredFields,
      `policy.rightsDeclarations.scopeRequirements.${scope}.additionalRequiredFields`,
      { unique: true }
    );
    const forbidden = policyStringArray(
      def.forbiddenFields,
      `policy.rightsDeclarations.scopeRequirements.${scope}.forbiddenFields`,
      { unique: true }
    );
    if (scope === "source" || scope === "assetGroup") {
      if (!additional.includes("inventorySnapshot")) {
        policyFail(`${scope} scope must require inventorySnapshot.`);
      }
      if (forbidden.includes("inventorySnapshot")) {
        policyFail(`${scope} scope must not forbid inventorySnapshot.`);
      }
    } else {
      if (!forbidden.includes("inventorySnapshot")) {
        policyFail("asset scope must forbid inventorySnapshot.");
      }
      if (additional.includes("inventorySnapshot")) {
        policyFail("asset scope must not require inventorySnapshot.");
      }
    }
  }

  const optionalFields = policyStringArray(
    rightsDeclarations.optionalFields,
    "policy.rightsDeclarations.optionalFields",
    { unique: true }
  );
  for (const field of INDEPENDENT_REVIEW_FIELDS) {
    if (!optionalFields.includes(field)) {
      policyFail(`conditionally required field is missing from policy.rightsDeclarations.optionalFields: ${field}`);
    }
  }

  // Development-context permissions.
  const developmentOverride = policyObject(
    policy.developmentOverride,
    "policy.developmentOverride"
  );
  const contextRequirements = policyObject(
    developmentOverride.contextRequirements,
    "policy.developmentOverride.contextRequirements"
  );
  for (const contextName of [DEV_CONTEXT_INTERNAL_TESTING, DEV_CONTEXT_DEV_PREVIEW]) {
    const use = policyString(
      contextRequirements[contextName],
      `policy.developmentOverride.contextRequirements.${contextName}`
    );
    if (use !== contextName) {
      policyFail(
        `policy.developmentOverride.contextRequirements.${contextName} must map to "${contextName}".`
      );
    }
    if (!permittedUseSet.has(use)) {
      policyFail(
        `policy.developmentOverride.contextRequirements.${contextName} references an unknown permitted use: ${use}`
      );
    }
  }
}

/* ------------------------------------------------------------------------- */
/* Catalogue validation                                                      */
/* ------------------------------------------------------------------------- */

function requireCatalog(catalog) {
  if (!isPlainObject(catalog)) {
    throw new VisualSkillsRightsError(
      "INVALID_CATALOG",
      "catalog must be the object returned by buildAudioCatalog()."
    );
  }
  if (!isArr(catalog.assets)) {
    throw new VisualSkillsRightsError(
      "INVALID_CATALOG",
      'catalog.assets must be an array. Pass the value returned by buildAudioCatalog().'
    );
  }
  catalog.assets.forEach((a, i) => {
    const where = `catalog.assets[${i}]`;
    if (!isPlainObject(a)) {
      throw new VisualSkillsRightsError(
        "INVALID_CATALOG",
        `${where} must be an object.`
      );
    }
    if (!isNonEmptyString(a.assetId)) {
      throw new VisualSkillsRightsError("INVALID_CATALOG", `${where}.assetId must be a non-empty string.`);
    }
    if (!isNonEmptyString(a.sourceId)) {
      throw new VisualSkillsRightsError("INVALID_CATALOG", `${where}.sourceId must be a non-empty string.`);
    }
    if (typeof a.sha256 !== "string" || !SHA256_PATTERN.test(a.sha256)) {
      throw new VisualSkillsRightsError(
        "INVALID_CATALOG",
        `${where}.sha256 must be a 64-character hexadecimal SHA-256 value.`
      );
    }
  });
}

/* ------------------------------------------------------------------------- */
/* Production context validation and normalisation                           */
/* ------------------------------------------------------------------------- */

/**
 * @typedef {Object} ProductionContextInput
 * @property {string[]} requestedUses                 Required.
 * @property {string|null} [clientId]
 * @property {string[]} [territories]                 ISO alpha-2 or the sole value WORLDWIDE.
 * @property {string[]} [platforms]
 * @property {string[]} [distributionChannels]
 * @property {string|null} [productionDate]            YYYY-MM-DD.
 * @property {string|null} [distributionStartDate]     YYYY-MM-DD.
 * @property {string|null} [distributionEndDate]       YYYY-MM-DD.
 * @property {boolean|null} [attributionConfirmed]
 * @property {string|null} [attributionText]
 * @property {"internal-testing"|"development-preview"|null} [developmentContext]
 * @property {Array<Object>} [rightsDeclarations]      Project-local declarations.
 * @property {Object<string, string[]>} [assetGroupsByAssetId]
 */

function requireProductionContext(productionContext, permittedUseSet) {
  if (!isPlainObject(productionContext)) {
    throw new VisualSkillsRightsError(
      "INVALID_PRODUCTION_CONTEXT",
      "productionContext must be a plain object."
    );
  }
  const requestedUses = productionContext.requestedUses;
  if (!isArr(requestedUses) || requestedUses.length === 0) {
    throw new VisualSkillsRightsError(
      "INVALID_PRODUCTION_CONTEXT",
      "productionContext.requestedUses must be a non-empty array."
    );
  }
  const requestedSet = new Set();
  requestedUses.forEach((u, i) => {
    if (!isNonEmptyString(u) || !permittedUseSet.has(u)) {
      throw new VisualSkillsRightsError(
        "INVALID_PRODUCTION_CONTEXT",
        `productionContext.requestedUses[${i}] (${String(u)}) is not a valid permitted use from the policy.`
      );
    }
    if (requestedSet.has(u)) {
      throw new VisualSkillsRightsError(
        "INVALID_PRODUCTION_CONTEXT",
        `productionContext.requestedUses contains a duplicate value: ${u}`
      );
    }
    requestedSet.add(u);
  });

  const norm = {
    requestedUses: Array.from(requestedSet),
    clientId: null,
    territories: null,
    platforms: null,
    distributionChannels: null,
    productionDate: null,
    distributionStartDate: null,
    distributionEndDate: null,
    attributionConfirmed: null,
    attributionText: null,
    developmentContext: null,
    rightsDeclarations: []
  };

  if ("clientId" in productionContext && productionContext.clientId !== null && productionContext.clientId !== undefined) {
    if (!isNonEmptyString(productionContext.clientId)) {
      throw new VisualSkillsRightsError(
        "INVALID_PRODUCTION_CONTEXT",
        "productionContext.clientId must be a non-empty string or null."
      );
    }
    norm.clientId = productionContext.clientId.trim();
  }

  for (const field of ["territories", "platforms", "distributionChannels"]) {
    if (!(field in productionContext)) continue;
    const v = productionContext[field];
    if (v === null || v === undefined) continue;
    if (!isArr(v)) {
      throw new VisualSkillsRightsError(
        "INVALID_PRODUCTION_CONTEXT",
        `productionContext.${field} must be an array or null when present.`
      );
    }
    const normalised = [];
    v.forEach((entry, i) => {
      if (!isNonEmptyString(entry)) {
        throw new VisualSkillsRightsError(
          "INVALID_PRODUCTION_CONTEXT",
          `productionContext.${field}[${i}] must be a non-empty string.`
        );
      }
      const trimmed = entry.trim();
      if (field === "territories") {
        const upper = trimmed.toUpperCase();
        if (upper !== WORLDWIDE_TOKEN && !ISO_COUNTRY_PATTERN.test(upper)) {
          throw new VisualSkillsRightsError(
            "INVALID_PRODUCTION_CONTEXT",
            `productionContext.territories[${i}] (${trimmed}) must be an ISO 3166-1 alpha-2 country code or the token WORLDWIDE.`
          );
        }
        normalised.push(upper);
      } else {
        normalised.push(trimmed);
      }
    });
    if (field === "territories" && normalised.includes(WORLDWIDE_TOKEN) && normalised.length !== 1) {
      throw new VisualSkillsRightsError(
        "INVALID_PRODUCTION_CONTEXT",
        'productionContext.territories must contain WORLDWIDE only as the single value, never mixed with country codes.'
      );
    }
    norm[field] = normalised;
  }

  for (const field of ["productionDate", "distributionStartDate", "distributionEndDate"]) {
    if (!(field in productionContext)) continue;
    const v = productionContext[field];
    if (v === null || v === undefined) continue;
    if (!isNonEmptyString(v) || !ISO_DATE_PATTERN.test(v.trim()) || !isRealDate(v.trim())) {
      throw new VisualSkillsRightsError(
        "INVALID_PRODUCTION_CONTEXT",
        `productionContext.${field} must be an ISO 8601 full-date YYYY-MM-DD or null.`
      );
    }
    norm[field] = v.trim();
  }

  if ("attributionConfirmed" in productionContext && productionContext.attributionConfirmed !== null && productionContext.attributionConfirmed !== undefined) {
    if (!isBool(productionContext.attributionConfirmed)) {
      throw new VisualSkillsRightsError(
        "INVALID_PRODUCTION_CONTEXT",
        "productionContext.attributionConfirmed must be a boolean or null."
      );
    }
    norm.attributionConfirmed = productionContext.attributionConfirmed;
  }
  if ("attributionText" in productionContext && productionContext.attributionText !== null && productionContext.attributionText !== undefined) {
    if (typeof productionContext.attributionText !== "string" || productionContext.attributionText.trim().length === 0) {
      throw new VisualSkillsRightsError(
        "INVALID_PRODUCTION_CONTEXT",
        "productionContext.attributionText must be a non-empty string or null."
      );
    }
    norm.attributionText = productionContext.attributionText.trim();
  }

  if ("developmentContext" in productionContext && productionContext.developmentContext !== null && productionContext.developmentContext !== undefined) {
    const dc = productionContext.developmentContext;
    if (dc !== DEV_CONTEXT_INTERNAL_TESTING && dc !== DEV_CONTEXT_DEV_PREVIEW) {
      throw new VisualSkillsRightsError(
        "INVALID_PRODUCTION_CONTEXT",
        `productionContext.developmentContext must be "${DEV_CONTEXT_INTERNAL_TESTING}", "${DEV_CONTEXT_DEV_PREVIEW}" or null.`
      );
    }
    norm.developmentContext = dc;
  }

  if ("rightsDeclarations" in productionContext && productionContext.rightsDeclarations !== null && productionContext.rightsDeclarations !== undefined) {
    if (!isArr(productionContext.rightsDeclarations)) {
      throw new VisualSkillsRightsError(
        "INVALID_PRODUCTION_CONTEXT",
        "productionContext.rightsDeclarations must be an array when present."
      );
    }
    norm.rightsDeclarations = productionContext.rightsDeclarations;
  }
  return norm;
}

function isRealDate(s) {
  const [y, m, d] = s.split("-").map((p) => parseInt(p, 10));
  if (!y || !m || !d) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

/**
 * Validate the optional asset-to-group mapping. Every key must be an existing
 * catalogue assetId, every value must be an array of unique non-empty group
 * identifiers, and any malformed mapping fails closed.
 *
 * @param {Object} productionContext
 * @param {Object} catalog
 * @returns {Map<string, Set<string>>}
 */
function buildAssetGroupsByAssetId(productionContext, catalog) {
  const raw = productionContext.assetGroupsByAssetId;
  const byAssetId = new Map();

  if (raw === undefined) {
    // A group-scope declaration can only be applied when group membership is
    // supplied. Silently ignoring one would fail open, so require the mapping.
    const groupScoped = isArr(productionContext.rightsDeclarations)
      ? productionContext.rightsDeclarations.filter(
          (decl) => isPlainObject(decl) && decl.scope === "assetGroup"
        )
      : [];
    if (groupScoped.length > 0) {
      throw new VisualSkillsRightsError(
        "INVALID_PRODUCTION_CONTEXT",
        "productionContext.assetGroupsByAssetId is required when a rights declaration uses assetGroup scope."
      );
    }
    return byAssetId;
  }

  if (!isPlainObject(raw)) {
    throw new VisualSkillsRightsError(
      "INVALID_PRODUCTION_CONTEXT",
      "productionContext.assetGroupsByAssetId must be an object keyed by assetId."
    );
  }

  const knownAssetIds = new Set(catalog.assets.map((a) => a.assetId));
  for (const [assetId, groups] of Object.entries(raw)) {
    if (!isNonEmptyString(assetId) || !knownAssetIds.has(assetId)) {
      throw new VisualSkillsRightsError(
        "INVALID_PRODUCTION_CONTEXT",
        `productionContext.assetGroupsByAssetId key "${assetId}" is not an assetId in the catalogue.`
      );
    }
    if (!isArr(groups)) {
      throw new VisualSkillsRightsError(
        "INVALID_PRODUCTION_CONTEXT",
        `productionContext.assetGroupsByAssetId["${assetId}"] must be an array of group identifiers.`
      );
    }
    const seen = new Set();
    for (const group of groups) {
      if (!isNonEmptyString(group)) {
        throw new VisualSkillsRightsError(
          "INVALID_PRODUCTION_CONTEXT",
          `productionContext.assetGroupsByAssetId["${assetId}"] must contain only non-empty group identifiers.`
        );
      }
      const trimmed = group.trim();
      if (seen.has(trimmed)) {
        throw new VisualSkillsRightsError(
          "INVALID_PRODUCTION_CONTEXT",
          `productionContext.assetGroupsByAssetId["${assetId}"] contains duplicate group identifier: ${trimmed}`
        );
      }
      seen.add(trimmed);
    }
    byAssetId.set(assetId, seen);
  }
  return byAssetId;
}

/* ------------------------------------------------------------------------- */
/* Declaration validation and classification                                 */
/* ------------------------------------------------------------------------- */

/**
 * Validate one declaration structurally. On failure, return a list of
 * validation errors. Returning errors (rather than throwing) is required
 * because invalid declarations must resolve to diagnostic states on affected
 * assets, not crash evaluation.
 */
function validateDeclaration(decl, policy, index) {
  const errors = [];
  const where = `rightsDeclarations[${index}]`;

  const rd = policy.rightsDeclarations;
  const permittedUseSet = new Set(policy.permittedUseValues);

  if (!isPlainObject(decl)) {
    errors.push(`${where}: declaration must be a plain object.`);
    return errors;
  }
  // required fields
  for (const f of rd.requiredFields) {
    if (!(f in decl)) errors.push(`${where}: required field missing: ${f}`);
  }
  if (!isNonEmptyString(decl.declarationId)) errors.push(`${where}.declarationId must be a non-empty string.`);
  if (!isNonEmptyString(decl.scope)) errors.push(`${where}.scope must be a non-empty string.`);
  if (!isNonEmptyString(decl.declaredBy)) errors.push(`${where}.declaredBy must be a non-empty string.`);
  if (!isNonEmptyString(decl.declaredByRole)) errors.push(`${where}.declaredByRole must be a non-empty string.`);
  if (!isNonEmptyString(decl.declaredByOrganization)) errors.push(`${where}.declaredByOrganization must be a non-empty string.`);
  if (!isNonEmptyString(decl.dateDeclared) || !ISO_DATE_PATTERN.test(decl.dateDeclared) || !isRealDate(decl.dateDeclared)) {
    errors.push(`${where}.dateDeclared must be an ISO 8601 full-date YYYY-MM-DD.`);
  }

  // scope
  if (!rd.scopeOptions.includes(decl.scope)) {
    errors.push(`${where}.scope must be one of: ${rd.scopeOptions.join(", ")}`);
  }

  // scopeReference by scope
  if (decl.scope === "asset") {
    if (typeof decl.scopeReference !== "string" || !SHA256_PATTERN.test(decl.scopeReference)) {
      errors.push(`${where}.scopeReference (asset scope) must be a 64-character hex SHA-256 hash.`);
    }
  } else if (decl.scope === "source" || decl.scope === "assetGroup") {
    if (!isNonEmptyString(decl.scopeReference)) {
      errors.push(`${where}.scopeReference must be a non-empty identifier string.`);
    } else if (isPathLikeReference(decl.scopeReference)) {
      errors.push(`${where}.scopeReference must never contain an absolute or personal path.`);
    }
    // forbidden fields
    const forbidden = rd.scopeRequirements[decl.scope].forbiddenFields || [];
    for (const fb of forbidden) {
      if (fb in decl) errors.push(`${where}: field "${fb}" is not permitted for scope ${decl.scope}.`);
    }
    // inventorySnapshot required
    if (!isArr(decl.inventorySnapshot) || decl.inventorySnapshot.length === 0) {
      errors.push(`${where}.inventorySnapshot must be a non-empty array for scope ${decl.scope}.`);
    } else {
      decl.inventorySnapshot.forEach((h, i) => {
        if (typeof h !== "string" || !SHA256_PATTERN.test(h)) {
          errors.push(`${where}.inventorySnapshot[${i}] must be a 64-character hex SHA-256 hash.`);
        }
      });
    }
  }

  // asset scope: inventorySnapshot forbidden
  if (decl.scope === "asset" && "inventorySnapshot" in decl) {
    errors.push(`${where}: inventorySnapshot is not permitted for scope asset.`);
  }

  // verificationBasis & evidenceType
  if (!rd.verificationBasisValues.includes(decl.verificationBasis)) {
    errors.push(`${where}.verificationBasis must be one of: ${rd.verificationBasisValues.join(", ")}`);
  }
  const vbReq = rd.verificationBasisRequirements[decl.verificationBasis];
  if (vbReq) {
    const allowedEvidence = Array.isArray(vbReq.evidenceType) ? vbReq.evidenceType : [vbReq.evidenceType];
    if (!allowedEvidence.includes(decl.evidenceType)) {
      errors.push(`${where}.evidenceType "${decl.evidenceType}" is not valid for verificationBasis "${decl.verificationBasis}".`);
    }
    if (!isNonEmptyString(decl.evidenceReference)) {
      errors.push(`${where}.evidenceReference must be a non-empty string.`);
    }
    if (decl.verificationBasis === BASIS_INDEPENDENT_REVIEW) {
      for (const f of vbReq.additionalRequiredFields || []) {
        if (!(f in decl)) errors.push(`${where}: required field missing for independent-review: ${f}`);
      }
      // Reviewer identity shape and independence
      if (!isPlainObject(decl.reviewerIdentity)) {
        errors.push(`${where}.reviewerIdentity must be an object with name and organization.`);
      } else {
        if (!isNonEmptyString(decl.reviewerIdentity.name)) errors.push(`${where}.reviewerIdentity.name must be a non-empty string.`);
        if (!isNonEmptyString(decl.reviewerIdentity.organization)) errors.push(`${where}.reviewerIdentity.organization must be a non-empty string.`);
        if (
          isNonEmptyString(decl.reviewerIdentity.organization) &&
          isNonEmptyString(decl.declaredByOrganization) &&
          decl.reviewerIdentity.organization.trim() === decl.declaredByOrganization.trim()
        ) {
          errors.push(`${where}: reviewerIdentity.organization must differ from declaredByOrganization.`);
        }
      }
      if (!isNonEmptyString(decl.reviewDate) || !ISO_DATE_PATTERN.test(decl.reviewDate) || !isRealDate(decl.reviewDate)) {
        errors.push(`${where}.reviewDate must be an ISO 8601 full-date YYYY-MM-DD.`);
      }
      if (!isNonEmptyString(decl.reviewScope)) errors.push(`${where}.reviewScope must be a non-empty string.`);
      if (!isNonEmptyString(decl.reviewConclusion)) errors.push(`${where}.reviewConclusion must be a non-empty string.`);
      if (!isTrue(decl.reviewerIndependenceAttested)) errors.push(`${where}.reviewerIndependenceAttested must be strictly true.`);
      if (!isTrue(decl.evidenceExaminedAttested)) errors.push(`${where}.evidenceExaminedAttested must be strictly true.`);
    }
  }

  // permittedUses
  if (!isArr(decl.permittedUses)) {
    errors.push(`${where}.permittedUses must be an array.`);
  } else {
    const seen = new Set();
    decl.permittedUses.forEach((u, i) => {
      if (!isNonEmptyString(u) || !permittedUseSet.has(u)) {
        errors.push(`${where}.permittedUses[${i}] (${String(u)}) is not a valid permitted use.`);
      } else if (seen.has(u)) {
        errors.push(`${where}.permittedUses contains a duplicate value: ${u}`);
      } else {
        seen.add(u);
      }
    });
  }

  // limitations (required)
  if (!isArr(decl.limitations)) {
    errors.push(`${where}.limitations must be an array.`);
  } else {
    decl.limitations.forEach((lim, i) => {
      const limErrs = validateLimitation(lim, i, policy);
      for (const e of limErrs) errors.push(`${where}.${e}`);
    });
  }

  // restricted / exclusions
  if ("restricted" in decl && !isBool(decl.restricted)) {
    errors.push(`${where}.restricted must be a boolean when present.`);
  }
  if ("exclusions" in decl) {
    if (!isArr(decl.exclusions)) {
      errors.push(`${where}.exclusions must be an array when present.`);
    } else {
      decl.exclusions.forEach((h, i) => {
        if (typeof h !== "string" || !SHA256_PATTERN.test(h)) {
          errors.push(`${where}.exclusions[${i}] must be a 64-character hex SHA-256 hash.`);
        }
      });
    }
  }

  // attributionMatch
  if ("attributionMatch" in decl && decl.attributionMatch !== "exact" && decl.attributionMatch !== "case-insensitive") {
    errors.push(`${where}.attributionMatch must be "exact" or "case-insensitive" when present.`);
  }
  // attributionText, when present, must be a non-empty string.
  if ("attributionText" in decl && decl.attributionText !== null && decl.attributionText !== undefined) {
    if (!isNonEmptyString(decl.attributionText)) {
      errors.push(`${where}.attributionText must be a non-empty string or null.`);
    }
  }
  // attributionText consistency with any attribution limitation
  if (isArr(decl.limitations) && isNonEmptyString(decl.attributionText)) {
    const attrLim = decl.limitations.find((l) => isPlainObject(l) && l.type === "attribution");
    if (attrLim && isArr(attrLim.values) && attrLim.values.length === 1 && isNonEmptyString(attrLim.values[0])) {
      const am = decl.attributionMatch || "exact";
      if (!attributionTextMatches(decl.attributionText.trim(), attrLim.values[0].trim(), am)) {
        errors.push(`${where}.attributionText does not match the attribution limitation under attributionMatch "${am}".`);
      }
    }
  }

  // convenience aliases
  const alias = validateAliases(decl);
  for (const e of alias) errors.push(`${where}.${e}`);

  return errors;
}

function validateLimitation(lim, i, policy) {
  const errs = [];
  const where = `limitations[${i}]`;
  if (!isPlainObject(lim)) {
    errs.push(`${where} must be an object.`);
    return errs;
  }
  const lt = policy.limitationTypes;
  const lo = policy.limitationOperators;
  if (!isNonEmptyString(lim.type) || !(lim.type in lt)) {
    errs.push(`${where}.type must be one of: ${Object.keys(lt).join(", ")}`);
    return errs;
  }
  const typeDef = lt[lim.type];
  if (!isNonEmptyString(lim.operator) || !typeDef.operator.includes(lim.operator)) {
    errs.push(`${where}.operator "${lim.operator}" is not permitted for type "${lim.type}". Allowed: ${typeDef.operator.join(", ")}`);
    return errs;
  }
  const opDef = lo[lim.operator];
  if (!opDef || !isArr(opDef.allowedTypes) || !opDef.allowedTypes.includes(lim.type)) {
    errs.push(`${where}: operator "${lim.operator}" does not list type "${lim.type}" in its allowedTypes.`);
  }
  if (!isArr(lim.appliesToUses)) {
    errs.push(`${where}.appliesToUses must be an array.`);
  } else {
    const permittedUseSet = new Set(policy.permittedUseValues);
    const seen = new Set();
    lim.appliesToUses.forEach((u, j) => {
      if (!isNonEmptyString(u) || !permittedUseSet.has(u)) {
        errs.push(`${where}.appliesToUses[${j}] (${String(u)}) is not a valid permitted use.`);
      } else if (seen.has(u)) {
        errs.push(`${where}.appliesToUses contains a duplicate value: ${u}`);
      } else {
        seen.add(u);
      }
    });
  }
  if (!isArr(lim.values) || lim.values.length === 0) {
    errs.push(`${where}.values must be a non-empty array.`);
    return errs;
  }
  const vErrs = validateLimitationValues(lim.type, lim.operator, lim.values);
  for (const e of vErrs) errs.push(`${where}.${e}`);
  return errs;
}

function validateLimitationValues(type, operator, values) {
  const errs = [];
  const trimmed = values.map((v) => (typeof v === "string" ? v.trim() : v));
  // All string, non-empty rule for most types
  if (type !== "term-production" && type !== "term-distribution-start" && type !== "term-distribution-end") {
    trimmed.forEach((v, i) => {
      if (typeof v !== "string" || v.length === 0) errs.push(`values[${i}] must be a non-empty string.`);
    });
  }
  if (errs.length) return errs;

  // Duplicate rule after type normalisation
  if (type === "territory") {
    const upper = trimmed.map((v) => v.toUpperCase());
    const dup = new Set();
    for (const v of upper) {
      if (dup.has(v)) { errs.push("values contains duplicate values."); break; }
      dup.add(v);
    }
    if (operator === "allow-only") {
      if (upper.includes(WORLDWIDE_TOKEN)) {
        if (upper.length !== 1) errs.push(`values: WORLDWIDE may appear only as the sole entry of allow-only territory lists.`);
      } else {
        for (const v of upper) {
          if (!ISO_COUNTRY_PATTERN.test(v)) errs.push(`values: territory "${v}" is not an ISO 3166-1 alpha-2 code.`);
        }
      }
    } else if (operator === "deny") {
      for (const v of upper) {
        if (v === WORLDWIDE_TOKEN) errs.push(`values: WORLDWIDE is not permitted in a deny territory list.`);
        if (!ISO_COUNTRY_PATTERN.test(v)) errs.push(`values: territory "${v}" is not an ISO 3166-1 alpha-2 code.`);
      }
    }
    return errs;
  }

  if (type === "client" || type === "platform" || type === "distribution-channel") {
    const dup = new Set();
    for (const v of trimmed) {
      if (dup.has(v)) { errs.push("values contains duplicate values."); break; }
      dup.add(v);
    }
    return errs;
  }

  if (type === "attribution") {
    if (trimmed.length !== 1) errs.push("values must contain exactly one non-empty string.");
    return errs;
  }

  if (type === "term-production" || type === "term-distribution-start" || type === "term-distribution-end") {
    if (values.length !== 1) { errs.push("values must contain exactly one ISO 8601 full-date."); return errs; }
    const v = typeof values[0] === "string" ? values[0].trim() : values[0];
    if (typeof v !== "string" || !ISO_DATE_PATTERN.test(v) || !isRealDate(v)) {
      errs.push(`values[0] (${String(v)}) must be an ISO 8601 full-date YYYY-MM-DD.`);
    }
    return errs;
  }

  if (type === "modification" || type === "other") {
    if (operator !== "manual-review") errs.push(`${type} may only be used with operator manual-review.`);
    const dup = new Set();
    for (const v of trimmed) {
      if (dup.has(v)) { errs.push("values contains duplicate values."); break; }
      dup.add(v);
    }
    return errs;
  }

  return errs;
}

function validateAliases(decl) {
  const errs = [];
  if ("clientRestrictions" in decl && decl.clientRestrictions !== null) {
    if (!isPlainObject(decl.clientRestrictions)) {
      errs.push(`clientRestrictions must be null or an object.`);
    } else {
      for (const k of ["allowClientIds", "denyClientIds"]) {
        if (k in decl.clientRestrictions) {
          if (!isArr(decl.clientRestrictions[k])) {
            errs.push(`clientRestrictions.${k} must be an array.`);
          } else if (decl.clientRestrictions[k].length === 0) {
            errs.push(`clientRestrictions.${k} must contain at least one entry.`);
          } else {
            const seen = new Set();
            decl.clientRestrictions[k].forEach((v, i) => {
              if (!isNonEmptyString(v)) {
                errs.push(`clientRestrictions.${k}[${i}] must be a non-empty string.`);
                return;
              }
              const trimmed = v.trim();
              if (seen.has(trimmed)) errs.push(`clientRestrictions.${k} contains duplicate value: ${trimmed}`);
              else seen.add(trimmed);
            });
          }
        }
      }
    }
  }
  if ("territory" in decl && decl.territory !== null) {
    if (!isPlainObject(decl.territory)) {
      errs.push(`territory must be null or an object.`);
    } else {
      for (const k of ["allow", "deny"]) {
        if (k in decl.territory) {
          if (!isArr(decl.territory[k])) {
            errs.push(`territory.${k} must be an array.`);
          } else if (decl.territory[k].length === 0) {
            errs.push(`territory.${k} must contain at least one entry.`);
          } else {
            const seen = new Set();
            decl.territory[k].forEach((v, i) => {
              if (!isNonEmptyString(v)) { errs.push(`territory.${k}[${i}] must be a non-empty string.`); return; }
              const up = v.trim().toUpperCase();
              if (seen.has(up)) errs.push(`territory.${k} contains duplicate value: ${up}`);
              else seen.add(up);
              if (k === "allow") {
                if (up !== WORLDWIDE_TOKEN && !ISO_COUNTRY_PATTERN.test(up)) errs.push(`territory.allow[${i}] (${v}) must be an ISO code or WORLDWIDE.`);
              } else {
                if (up === WORLDWIDE_TOKEN) errs.push(`territory.deny may not contain WORLDWIDE.`);
                if (!ISO_COUNTRY_PATTERN.test(up)) errs.push(`territory.deny[${i}] (${v}) must be an ISO 3166-1 alpha-2 code.`);
              }
            });
          }
        }
      }
      if (isArr(decl.territory.allow) && decl.territory.allow.map((v) => (typeof v === "string" ? v.trim().toUpperCase() : v)).includes(WORLDWIDE_TOKEN)) {
        if (decl.territory.allow.length !== 1) errs.push(`territory.allow: WORLDWIDE may appear only as the sole allow entry.`);
      }
    }
  }
  if ("term" in decl && decl.term !== null) {
    if (!isPlainObject(decl.term)) {
      errs.push(`term must be null or an object.`);
    } else {
      for (const k of ["startsOn", "endsOn"]) {
        if (k in decl.term && decl.term[k] !== null) {
          const v = decl.term[k];
          if (typeof v !== "string" || !ISO_DATE_PATTERN.test(v) || !isRealDate(v)) {
            errs.push(`term.${k} must be an ISO 8601 full-date YYYY-MM-DD or null.`);
          }
        }
      }
      if (isNonEmptyString(decl.term.startsOn) && isNonEmptyString(decl.term.endsOn)) {
        if (decl.term.endsOn < decl.term.startsOn) errs.push(`term.endsOn must not precede term.startsOn.`);
      }
    }
  }
  return errs;
}

/**
 * True when a source or assetGroup scopeReference looks like a filesystem path.
 * Policy: those identifiers must never contain an absolute or personal path.
 */
function isPathLikeReference(value) {
  if (typeof value !== "string") return false;
  if (value.startsWith("/") || value.startsWith("\\") || value.startsWith("~")) return true;
  if (/^[A-Za-z]:[\\/]/.test(value)) return true;
  return value.includes("/") || value.includes("\\");
}

/* ------------------------------------------------------------------------- */
/* Coverage classification                                                   */
/* ------------------------------------------------------------------------- */

function isValidInventorySnapshot(value) {
  if (!isArr(value) || value.length === 0) return false;
  for (const h of value) {
    if (typeof h !== "string" || !SHA256_PATTERN.test(h)) return false;
  }
  return true;
}

function classifyDeclarationForAsset(decl, declValid, asset) {
  const assetHash = asset.sha256.toLowerCase();

  if (decl.scope === "asset") {
    const reference = decl.scopeReference;
    if (typeof reference !== "string" || !SHA256_PATTERN.test(reference)) {
      return CLASS_INVALID_COVERAGE_UNCERTAIN;
    }
    const coversHash = reference.toLowerCase() === assetHash;
    if (declValid) {
      return coversHash ? CLASS_VALID_COVERING : CLASS_VALID_NON_COVERING;
    }
    return coversHash ? CLASS_INVALID_COVERAGE_UNCERTAIN : CLASS_INVALID_NON_COVERING;
  }

  if (decl.scope !== "source" && decl.scope !== "assetGroup") {
    return CLASS_INVALID_COVERAGE_UNCERTAIN;
  }

  if (!isValidInventorySnapshot(decl.inventorySnapshot)) {
    return CLASS_INVALID_COVERAGE_UNCERTAIN;
  }
  const coversHash = decl.inventorySnapshot.some((h) => h.toLowerCase() === assetHash);
  if (declValid) {
    return coversHash ? CLASS_VALID_COVERING : CLASS_VALID_NON_COVERING;
  }
  return coversHash ? CLASS_INVALID_COVERAGE_UNCERTAIN : CLASS_INVALID_NON_COVERING;
}

/**
 * Report why coverage cannot be established for an uncertain declaration.
 * Returns null when coverage is actually determined (an invalid declaration
 * that provably covers the asset) and the review comes from invalidity alone.
 */
function coverageUndeterminableReason(decl, targeting) {
  if (targeting === "uncertain") {
    if (!SUPPORTED_SCOPES.includes(decl.scope)) {
      return `scope "${String(decl.scope)}" is not one of the supported scopes (${SUPPORTED_SCOPES.join(
        ", "
      )}), so coverage cannot be established.`;
    }
    if (decl.scope === "asset") {
      return "scopeReference is not a valid SHA-256 value, so coverage cannot be established.";
    }
    return "scopeReference is missing or is not a usable source or asset-group identifier, so coverage cannot be established.";
  }
  if (decl.scope === "asset") {
    if (typeof decl.scopeReference !== "string" || !SHA256_PATTERN.test(decl.scopeReference)) {
      return "scopeReference is not a valid SHA-256 value, so coverage cannot be established.";
    }
    return null;
  }
  if (decl.scope === "source" || decl.scope === "assetGroup") {
    if (!isValidInventorySnapshot(decl.inventorySnapshot)) {
      return "inventorySnapshot is missing, empty or malformed, so coverage cannot be established.";
    }
  }
  return null;
}

/* ------------------------------------------------------------------------- */
/* Applicability                                                             */
/* ------------------------------------------------------------------------- */

/**
 * Determine whether a declaration targets this asset.
 *
 * Returns "match" when the declaration's scope clearly targets the asset,
 * "none" when it clearly targets something else, and "uncertain" when the
 * declaration has a supported scope but its scopeReference cannot be read
 * reliably. Uncertain declarations must surface as invalid-coverage-uncertain
 * rather than disappearing from evaluation.
 *
 * @returns {"match"|"none"|"uncertain"}
 */
function targetingState(decl, asset, assetGroupsByAssetId) {
  if (decl.scope === "source") {
    if (decl.scopeReference === asset.sourceId) return "match";
    if (!isNonEmptyString(decl.scopeReference) || isPathLikeReference(decl.scopeReference)) {
      return "uncertain";
    }
    return "none";
  }

  if (decl.scope === "assetGroup") {
    const groups = assetGroupsByAssetId.get(asset.assetId);
    if (groups && groups.has(decl.scopeReference)) return "match";
    if (!isNonEmptyString(decl.scopeReference) || isPathLikeReference(decl.scopeReference)) {
      return "uncertain";
    }
    return "none";
  }

  if (decl.scope === "asset") {
    const reference = decl.scopeReference;
    if (typeof reference === "string" && SHA256_PATTERN.test(reference)) {
      return reference.toLowerCase() === asset.sha256.toLowerCase() ? "match" : "none";
    }
    return "uncertain";
  }

  // A scope outside the supported set leaves applicability, and therefore
  // coverage, completely undetermined. It must not disappear from evaluation.
  return "uncertain";
}

/* ------------------------------------------------------------------------- */
/* Restriction handling                                                      */
/* ------------------------------------------------------------------------- */

/**
 * Explicit restrictions and valid exclusion matches are evaluated independently
 * of coverage and of the declaration's other validity failures, but only when
 * the restriction fields themselves are structurally valid. An invalid
 * restricted type or an invalid exclusions structure grants no restriction.
 */
function restrictionApplies(decl, asset) {
  if (decl.restricted === true) return true;

  // An exclusion list that is not an array is structurally invalid and grants
  // no restriction. Inside a valid array, an entry that is not a valid SHA-256
  // value is ignored for matching (it makes the declaration invalid but never
  // produces or suppresses a restriction); remaining valid entries still match.
  if (!("exclusions" in decl) || !isArr(decl.exclusions)) return false;
  const hash = asset.sha256.toLowerCase();
  for (const exclusion of decl.exclusions) {
    if (typeof exclusion !== "string" || !SHA256_PATTERN.test(exclusion)) continue;
    if (exclusion.toLowerCase() === hash) return true;
  }
  return false;
}

/* ------------------------------------------------------------------------- */
/* Permission intersection                                                   */
/* ------------------------------------------------------------------------- */

function intersectPermissions(coveringDecls) {
  if (coveringDecls.length === 0) return [];
  let acc = new Set(coveringDecls[0].permittedUses);
  for (let i = 1; i < coveringDecls.length; i += 1) {
    const next = new Set(coveringDecls[i].permittedUses);
    const nxt = new Set();
    for (const v of acc) if (next.has(v)) nxt.add(v);
    acc = nxt;
    if (acc.size === 0) break;
  }
  return Array.from(acc).sort(compareCodeUnits);
}

/* ------------------------------------------------------------------------- */
/* Constraint evaluation                                                     */
/* ------------------------------------------------------------------------- */

function translateAliases(decl) {
  const limits = [];
  if (isPlainObject(decl.clientRestrictions)) {
    const allow = isArr(decl.clientRestrictions.allowClientIds) ? decl.clientRestrictions.allowClientIds : [];
    const deny = isArr(decl.clientRestrictions.denyClientIds) ? decl.clientRestrictions.denyClientIds : [];
    if (allow.length) limits.push({ type: "client", operator: "allow-only", appliesToUses: [], values: allow.slice(), __alias: "clientRestrictions.allow" });
    if (deny.length) limits.push({ type: "client", operator: "deny", appliesToUses: [], values: deny.slice(), __alias: "clientRestrictions.deny" });
  }
  if (isPlainObject(decl.territory)) {
    const allow = isArr(decl.territory.allow) ? decl.territory.allow : [];
    const deny = isArr(decl.territory.deny) ? decl.territory.deny : [];
    if (allow.length) limits.push({ type: "territory", operator: "allow-only", appliesToUses: [], values: allow.slice(), __alias: "territory.allow" });
    if (deny.length) limits.push({ type: "territory", operator: "deny", appliesToUses: [], values: deny.slice(), __alias: "territory.deny" });
  }
  if (isPlainObject(decl.term)) {
    if (isNonEmptyString(decl.term.startsOn)) limits.push({ type: "term-distribution-start", operator: "starts-on-or-after", appliesToUses: [], values: [decl.term.startsOn], __alias: "term.startsOn" });
    if (isNonEmptyString(decl.term.endsOn)) limits.push({ type: "term-distribution-end", operator: "ends-on-or-before", appliesToUses: [], values: [decl.term.endsOn], __alias: "term.endsOn" });
  }
  return limits;
}

/**
 * Apply Unicode simple case folding to a string. CaseFolding statuses C and S
 * are used; full case folding (status F) is not, because the policy specifies
 * simple case folding.
 */
function simpleCaseFold(value) {
  let folded = "";
  for (const char of value) {
    const codePoint = char.codePointAt(0);
    const override = SIMPLE_FOLD_OVERRIDES.get(codePoint);
    if (override !== undefined) {
      folded += String.fromCodePoint(override);
      continue;
    }
    // U+0130 has only full case-folding mappings, and Cherokee capitals fold to
    // themselves rather than to their lowercase forms.
    if (codePoint === 0x0130 || (codePoint >= 0x13a0 && codePoint <= 0x13f5)) {
      folded += char;
      continue;
    }
    const lower = char.toLowerCase();
    folded += [...lower].length === 1 ? lower : char;
  }
  return folded;
}

function attributionTextMatches(requiredText, actualText, mode) {
  if (mode === "exact") return requiredText === actualText;
  if (mode === "case-insensitive") {
    return simpleCaseFold(requiredText) === simpleCaseFold(actualText);
  }
  return false;
}

function evaluateLimitation(lim, ctx, declarationId, attributionMatch) {
  const result = { status: "pass", reason: "", declarationId, limitation: lim };
  const type = lim.type;
  const op = lim.operator;

  if (op === "manual-review") {
    result.status = "fail";
    result.reason = `manual-review limitation on ${type} always fails closed until a structured resolution replaces it.`;
    result.diagnostic = "limitation-not-evaluable";
    return result;
  }

  const required = (field) => ctx[field];

  const isMissing = (field) => {
    const v = required(field);
    if (v === null || v === undefined) return true;
    if (isArr(v) && v.length === 0) return true;
    return false;
  };

  if (type === "client") {
    if (isMissing("clientId")) {
      result.status = "fail"; result.reason = "clientId is missing from the production context."; result.diagnostic = "limitation-not-evaluable"; return result;
    }
    const target = ctx.clientId;
    const set = new Set(lim.values.map((v) => v.trim()));
    if (op === "allow-only") {
      if (!set.has(target)) { result.status = "fail"; result.reason = `clientId ${target} is not in the allow-only list.`; result.diagnostic = "limitation-not-satisfied"; return result; }
    } else if (op === "deny") {
      if (set.has(target)) { result.status = "fail"; result.reason = `clientId ${target} is denied by this limitation.`; result.diagnostic = "limitation-not-satisfied"; return result; }
    }
    return result;
  }

  if (type === "territory") {
    if (isMissing("territories")) {
      result.status = "fail"; result.reason = "territories is missing from the production context."; result.diagnostic = "limitation-not-evaluable"; return result;
    }
    const values = lim.values.map((v) => v.trim().toUpperCase());
    const ctxValues = ctx.territories.map((v) => v.toUpperCase());
    const set = new Set(values);
    if (op === "allow-only") {
      if (set.size === 1 && set.has(WORLDWIDE_TOKEN)) {
        // A WORLDWIDE grant covers a non-empty context. requireProductionContext
        // has already rejected WORLDWIDE mixed with country codes, so any
        // remaining value is either the sole WORLDWIDE token or an ISO code.
        if (ctxValues.some((t) => t !== WORLDWIDE_TOKEN && !ISO_COUNTRY_PATTERN.test(t))) {
          result.status = "fail";
          result.reason = "territories contains an invalid country code.";
          result.diagnostic = "limitation-not-evaluable";
          return result;
        }
        return result;
      }
      if (ctxValues.includes(WORLDWIDE_TOKEN)) {
        result.status = "fail";
        result.reason = "territories is WORLDWIDE but the allow-only list is country-specific.";
        result.diagnostic = "limitation-not-satisfied";
        return result;
      }
      for (const t of ctxValues) if (!set.has(t)) { result.status = "fail"; result.reason = `territory ${t} is not in the allow-only list.`; result.diagnostic = "limitation-not-satisfied"; return result; }
    } else if (op === "deny") {
      if (ctxValues.includes(WORLDWIDE_TOKEN)) {
        // WORLDWIDE includes every territory, including every denied one.
        result.status = "fail";
        result.reason = "territories is WORLDWIDE and cannot satisfy a deny list.";
        result.diagnostic = "limitation-not-satisfied";
        return result;
      }
      for (const t of ctxValues) if (set.has(t)) { result.status = "fail"; result.reason = `territory ${t} is denied.`; result.diagnostic = "limitation-not-satisfied"; return result; }
    }
    return result;
  }

  if (type === "platform" || type === "distribution-channel") {
    const field = type === "platform" ? "platforms" : "distributionChannels";
    if (isMissing(field)) { result.status = "fail"; result.reason = `${field} is missing from the production context.`; result.diagnostic = "limitation-not-evaluable"; return result; }
    const set = new Set(lim.values.map((v) => v.trim()));
    if (op === "allow-only") {
      for (const p of ctx[field]) if (!set.has(p)) { result.status = "fail"; result.reason = `${field} entry ${p} is not in the allow-only list.`; result.diagnostic = "limitation-not-satisfied"; return result; }
    } else if (op === "deny") {
      for (const p of ctx[field]) if (set.has(p)) { result.status = "fail"; result.reason = `${field} entry ${p} is denied.`; result.diagnostic = "limitation-not-satisfied"; return result; }
    }
    return result;
  }

  if (type === "attribution") {
    const text = lim.values[0];
    if (!isTrue(ctx.attributionConfirmed)) { result.status = "fail"; result.reason = "attributionConfirmed must be strictly true."; result.diagnostic = "limitation-not-evaluable"; return result; }
    if (!isNonEmptyString(ctx.attributionText)) { result.status = "fail"; result.reason = "attributionText is missing or empty."; result.diagnostic = "limitation-not-evaluable"; return result; }
    const matchMode = attributionMatch || "exact";
    if (matchMode !== "exact" && matchMode !== "case-insensitive") {
      result.status = "fail"; result.reason = `attributionMatch "${matchMode}" is not a supported matching rule.`; result.diagnostic = "limitation-not-evaluable"; return result;
    }
    if (!attributionTextMatches(text.trim(), ctx.attributionText.trim(), matchMode)) {
      result.status = "fail"; result.reason = `attributionText does not match the required attribution under ${matchMode}.`; result.diagnostic = "limitation-not-satisfied"; return result;
    }
    return result;
  }

  if (type === "term-production" || type === "term-distribution-start") {
    const field = type === "term-production" ? "productionDate" : "distributionStartDate";
    if (isMissing(field)) { result.status = "fail"; result.reason = `${field} is missing from the production context.`; result.diagnostic = "limitation-not-evaluable"; return result; }
    if (ctx[field] < lim.values[0]) { result.status = "fail"; result.reason = `${field} is before ${lim.values[0]}.`; result.diagnostic = "limitation-not-satisfied"; return result; }
    return result;
  }
  if (type === "term-distribution-end") {
    if (isMissing("distributionEndDate")) { result.status = "fail"; result.reason = "distributionEndDate is missing from the production context."; result.diagnostic = "limitation-not-evaluable"; return result; }
    if (ctx.distributionEndDate > lim.values[0]) { result.status = "fail"; result.reason = `distributionEndDate is after ${lim.values[0]}.`; result.diagnostic = "limitation-not-satisfied"; return result; }
    return result;
  }

  // Unknown type: fail closed defensively.
  result.status = "fail"; result.reason = `unknown limitation type ${type}.`; result.diagnostic = "limitation-not-evaluable";
  return result;
}

function affectedUsesOrAll(lim, effectivePermittedUses) {
  if (!isArr(lim.appliesToUses) || lim.appliesToUses.length === 0) {
    return new Set(effectivePermittedUses);
  }
  return new Set(lim.appliesToUses);
}

/* ------------------------------------------------------------------------- */
/* Main evaluation                                                           */
/* ------------------------------------------------------------------------- */

/**
 * Evaluate rights for every catalogue asset against the policy and the
 * project-local rights declarations carried on productionContext.
 *
 * @param {import("./catalog.mjs").AudioCatalog} catalog
 * @param {Object} policy  Parsed config/audio-policy.json.
 * @param {ProductionContextInput} productionContext
 * @returns {import("./catalog.mjs").AudioCatalog & {rightsEvaluation: Object}}
 */
export function evaluateAudioRights(catalog, policy, productionContext) {
  requirePolicy(policy);
  requireCatalog(catalog);
  const permittedUseSet = new Set(policy.permittedUseValues);
  const ctx = requireProductionContext(productionContext, permittedUseSet);
  const assetGroupsByAssetId = buildAssetGroupsByAssetId(productionContext, catalog);

  // Validate every declaration once. Keep both the validity flag and the error list.
  const declInfos = ctx.rightsDeclarations.map((decl, i) => {
    const errors = validateDeclaration(decl, policy, i);
    return { decl, index: i, errors, valid: errors.length === 0 };
  });

  // Evaluate each asset.
  const assets = catalog.assets.map((asset) => evaluateAsset(asset, declInfos, policy, ctx, assetGroupsByAssetId));

  return {
    ...catalog,
    assets,
    rightsEvaluation: {
      policySchemaVersion: policy.schemaVersion,
      evaluatedAt: null, // deterministic: no timestamp
      requestedUses: ctx.requestedUses.slice(),
      declarationCount: declInfos.length,
      invalidDeclarationCount: declInfos.filter((d) => !d.valid).length
    }
  };
}

function evaluateAsset(asset, declInfos, policy, ctx, assetGroupsByAssetId) {
  const diagnostics = [];

  // Collect applicable declarations and classify each for this asset. An
  // uncertain targeting state is never dropped: it forces review below.
  const applicable = [];
  for (const info of declInfos) {
    const decl = info.decl;
    if (!isPlainObject(decl)) {
      // A non-object declaration cannot be read at all, so coverage is
      // undeterminable. It must force review rather than disappear.
      applicable.push({
        ...info,
        class: CLASS_INVALID_COVERAGE_UNCERTAIN,
        targeting: "uncertain"
      });
      continue;
    }

    const targeting = targetingState(decl, asset, assetGroupsByAssetId);
    if (targeting === "none") continue;

    const cls = targeting === "uncertain"
      ? CLASS_INVALID_COVERAGE_UNCERTAIN
      : classifyDeclarationForAsset(decl, info.valid, asset);
    applicable.push({ ...info, class: cls, targeting });
  }

  // Step 2: restriction precedence (independently of coverage and validity).
  // Only declarations whose targeting is established may impose a restriction;
  // an uncertain declaration never restricts, though it still forces review.
  for (const appl of applicable) {
    if (appl.targeting !== "match") continue;
    if (restrictionApplies(appl.decl, asset)) {
      diagnostics.push({
        code: "explicitly-restricted",
        declarationId: appl.decl.declarationId,
        message: "Explicit restriction or matching exclusion takes precedence."
      });
      return writeAssetRights(asset, {
        rightsStatus: STATUS_RESTRICTED,
        permittedUses: [],
        coveringDeclarations: [],
        diagnostics,
        eligibility: buildIneligibleFor(ctx.requestedUses, "rightsStatus is restricted"),
        verificationBasis: null
      });
    }
  }

  // Step 3: invalid-coverage-uncertain forces review.
  const uncertain = applicable.filter((a) => a.class === CLASS_INVALID_COVERAGE_UNCERTAIN);
  if (uncertain.length) {
    for (const u of uncertain) {
      const readable = isPlainObject(u.decl);
      const reason = readable
        ? coverageUndeterminableReason(u.decl, u.targeting)
        : "declaration is not a plain object, so coverage cannot be established.";
      if (reason) {
        diagnostics.push({
          code: "coverage-undeterminable",
          declarationId: readable ? u.decl.declarationId : null,
          scope: readable ? u.decl.scope : null,
          reason
        });
      }
      diagnostics.push({
        code: "declaration-invalid-coverage-uncertain",
        declarationId: readable ? u.decl.declarationId : null,
        errors: u.errors
      });
    }
    return writeAssetRights(asset, {
      rightsStatus: STATUS_REVIEW,
      permittedUses: [],
      coveringDeclarations: [],
      diagnostics,
      eligibility: buildIneligibleFor(ctx.requestedUses, "rightsStatus is review"),
      verificationBasis: null
    });
  }

  // Step 4: discard non-covering.
  const covering = applicable.filter((a) => a.class === CLASS_VALID_COVERING);
  const nonCoveringValid = applicable.filter((a) => a.class === CLASS_VALID_NON_COVERING);
  const nonCoveringInvalid = applicable.filter((a) => a.class === CLASS_INVALID_NON_COVERING);
  for (const n of nonCoveringValid) diagnostics.push({ code: "valid-non-covering-ignored", declarationId: n.decl.declarationId });
  for (const n of nonCoveringInvalid) diagnostics.push({ code: "declaration-invalid-non-covering", declarationId: n.decl.declarationId, errors: n.errors });

  if (covering.length === 0) {
    // If any valid source/assetGroup declaration targeted this source/group but
    // its snapshot omitted the hash, use hash-not-covered. Otherwise, use
    // no-applicable-declaration.
    const hashNotCovered = nonCoveringValid.some((n) => (n.decl.scope === "source" || n.decl.scope === "assetGroup") && isValidInventorySnapshot(n.decl.inventorySnapshot));
    diagnostics.push({ code: hashNotCovered ? "hash-not-covered" : "no-applicable-declaration" });
    return writeAssetRights(asset, {
      rightsStatus: STATUS_UNKNOWN,
      permittedUses: [],
      coveringDeclarations: [],
      diagnostics,
      eligibility: buildIneligibleFor(ctx.requestedUses, "rightsStatus is unknown"),
      verificationBasis: null
    });
  }

  // Step 5: the policy's genuineConflictDefinition categories require structured
  // assertions about ownership or licensing authority, licence status, asset
  // identity, or the non-existence of a recorded restriction. The declaration
  // schema defines no such fields. Different declaring organisations are not a
  // conflict, so the evaluator asserts no conflict it cannot establish.

  // Step 6: verified; compute intersection.
  const intersected = intersectPermissions(covering.map((c) => c.decl));
  // Report permission-not-common for any requested use missing.
  const effective = new Set(intersected);
  const notCommon = ctx.requestedUses.filter((u) => !effective.has(u));
  if (notCommon.length) {
    diagnostics.push({ code: "permission-not-common", missingUses: notCommon });
  }

  // Step 7: production-context limitation evaluation per requested use.
  const perUseEligibility = {};
  for (const use of ctx.requestedUses) {
    if (!effective.has(use)) {
      perUseEligibility[use] = { eligible: false, reasons: [{ code: "permission-not-common", message: `use ${use} is not in effective permittedUses.` }] };
      continue;
    }
    const reasons = [];
    for (const appl of covering) {
      const decl = appl.decl;
      const limitations = (isArr(decl.limitations) ? decl.limitations.slice() : []).concat(translateAliases(decl));
      for (const lim of limitations) {
        const affected = affectedUsesOrAll(lim, Array.from(effective));
        if (!affected.has(use)) continue;
        const r = evaluateLimitation(lim, ctx, decl.declarationId, decl.attributionMatch);
        if (r.status === "fail") {
          reasons.push({
            code: r.diagnostic || "limitation-not-satisfied",
            declarationId: decl.declarationId,
            limitationType: lim.type,
            operator: lim.operator,
            alias: lim.__alias || null,
            message: r.reason
          });
        }
      }
    }
    // Development override gating: if this is a development context, the specific
    // dev permission must be present in intersection; and development can never
    // override unknown/review/restricted (already short-circuited above).
    if (ctx.developmentContext) {
      const requiredDevUse = policy.developmentOverride.contextRequirements[ctx.developmentContext];
      if (!effective.has(requiredDevUse)) {
        reasons.push({
          code: "development-context-not-granted",
          message: `development context ${ctx.developmentContext} requires effective permittedUses to include ${requiredDevUse}.`
        });
      }
      // Development override must not imply commercial/distribution use.
      // Nothing to add here: those permissions require explicit intersection membership.
    }
    perUseEligibility[use] = { eligible: reasons.length === 0, reasons };
  }

  // Determine declarative verificationBasis for the asset:
  // If all covering declarations share a basis, use it; otherwise mark as the
  // weakest (user-declaration beats documented beats independent-review for
  // reporting honesty purposes — we never claim stronger than the weakest).
  const bases = new Set(covering.map((c) => c.decl.verificationBasis));
  let verificationBasis;
  if (bases.has(BASIS_USER_DECLARATION)) verificationBasis = BASIS_USER_DECLARATION;
  else if (bases.has(BASIS_DOCUMENTED)) verificationBasis = BASIS_DOCUMENTED;
  else if (bases.has(BASIS_INDEPENDENT_REVIEW)) verificationBasis = BASIS_INDEPENDENT_REVIEW;
  else {
    throw new VisualSkillsRightsError(
      "INVALID_DECLARATION",
      `asset ${asset.assetId} has valid covering declarations with no supported verificationBasis.`
    );
  }

  return writeAssetRights(asset, {
    rightsStatus: STATUS_VERIFIED,
    permittedUses: intersected,
    coveringDeclarations: covering.map((c) => c.decl.declarationId),
    diagnostics,
    eligibility: perUseEligibility,
    verificationBasis
  });
}

function buildIneligibleFor(uses, reasonMessage) {
  const out = {};
  for (const u of uses) out[u] = { eligible: false, reasons: [{ code: "rights-not-cleared", message: reasonMessage }] };
  return out;
}

/* ------------------------------------------------------------------------- */
/* Writing the new asset record                                              */
/* ------------------------------------------------------------------------- */

function writeAssetRights(asset, patch) {
  return {
    ...asset,
    rightsStatus: patch.rightsStatus,
    permittedUses: patch.permittedUses.slice(),
    rightsResolution: {
      evaluated: true,
      declarationIds: patch.coveringDeclarations.slice(),
      verificationBasis: patch.verificationBasis
    },
    rightsDiagnostics: patch.diagnostics.slice(),
    productionEligibility: patch.eligibility
  };
}
