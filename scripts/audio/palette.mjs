/**
 * VisualSkills audio palette loading and resolution.
 *
 * Accepts the parsed contents of `audio/palettes.json`, validates its structure
 * against the project's palette schema (version 1.0), and resolves a palette by
 * its exact id. Returns a deep defensive copy so callers cannot mutate the
 * source document through the returned object.
 *
 * Scope boundaries (enforced by omission):
 *   - Does not read the filesystem, network, environment variables or clock.
 *   - Does not select audio files, rank catalogue records, evaluate rights,
 *     infer permissions or modify selectionStatus.
 *   - Palette data is creative guidance only. It never implies classification,
 *     selectionStatus, rightsStatus, permittedUses, licence permission or
 *     commercial-use permission. Every asset must still pass
 *     config/audio-policy.json and productionEligibility independently.
 *
 * Native Node.js only. No third-party dependencies.
 *
 * @module scripts/audio/palette
 */

/** Palette document schema version this module is written for. */
export const PALETTE_SCHEMA_VERSION = "1.0";

/** Allowed vocabulary field names inside `document.vocabularies`. */
const VOCABULARY_SIMPLE_KEYS = Object.freeze([
  "energyLevelValues",
  "cutRhythmValues",
  "sfxDensityValues",
  "silenceUseValues",
  "tempoFeelValues",
  "musicRoleValues",
  "roleUsageValues"
]);

/** Required top-level palette fields in each entry of `palettes`. */
const REQUIRED_PALETTE_FIELDS = Object.freeze([
  "id",
  "name",
  "description",
  "moodTags",
  "energyLevel",
  "energyCurve",
  "pacing",
  "music",
  "sfx",
  "mixGuidance",
  "suitableContexts",
  "unsuitableContexts"
]);

/** Required pacing fields. */
const REQUIRED_PACING_FIELDS = Object.freeze([
  "cutRhythm",
  "sfxDensity",
  "silenceUse",
  "guidance"
]);

/** Required music fields. */
const REQUIRED_MUSIC_FIELDS = Object.freeze([
  "role",
  "tempoFeel",
  "tempoRangeBpm",
  "instrumentation",
  "texture",
  "structureGuidance",
  "avoid"
]);

/** Required sfx fields. */
const REQUIRED_SFX_FIELDS = Object.freeze([
  "character",
  "roleGuidance",
  "avoid"
]);

/** Required fields within each sfx.roleGuidance entry. */
const REQUIRED_ROLE_GUIDANCE_FIELDS = Object.freeze(["usage", "guidance"]);

/**
 * Error thrown for any palette validation or resolution problem. The `code`
 * lets callers branch without string matching; the message is actionable.
 */
export class VisualSkillsPaletteError extends Error {
  /**
   * @param {string} code    Short machine-readable code, e.g. "PALETTE_NOT_FOUND".
   * @param {string} message Actionable description.
   */
  constructor(code, message) {
    super(message);
    this.name = "VisualSkillsPaletteError";
    this.code = code;
  }
}

/**
 * One palette, as exported by `resolvePalette()`. Shape mirrors
 * `audio/palettes.json`; values are deep copies of the source document.
 * @typedef {Object} ResolvedPalette
 * @property {string} id
 * @property {string} name
 * @property {string} description
 * @property {string[]} moodTags
 * @property {string} energyLevel
 * @property {string} energyCurve
 * @property {{cutRhythm: string, sfxDensity: string, silenceUse: string, guidance: string}} pacing
 * @property {{
 *   role: string,
 *   tempoFeel: string,
 *   tempoRangeBpm: {min: number, max: number},
 *   instrumentation: string[],
 *   texture: string[],
 *   structureGuidance: string,
 *   avoid: string[]
 * }} music
 * @property {{
 *   character: string[],
 *   roleGuidance: Record<string, {usage: string, guidance: string}>,
 *   avoid: string[]
 * }} sfx
 * @property {string} mixGuidance
 * @property {string[]} suitableContexts
 * @property {string[]} unsuitableContexts
 */

/**
 * The loaded palette document, ready for repeated resolution. All exposed
 * members are deep copies of the source document.
 * @typedef {Object} LoadedPaletteDocument
 * @property {string} schemaVersion
 * @property {string} purpose
 * @property {string[]} usageRules
 * @property {{
 *   energyLevelValues: string[],
 *   cutRhythmValues: string[],
 *   sfxDensityValues: string[],
 *   silenceUseValues: string[],
 *   tempoFeelValues: string[],
 *   musicRoleValues: string[],
 *   roleUsageValues: string[],
 *   soundRoles: Record<string, string>,
 *   musicRoles: Record<string, string>
 * }} vocabularies
 * @property {string[]} paletteIds
 * @property {(id: string) => ResolvedPalette} getPalette
 * @property {() => ResolvedPalette[]} listPalettes
 */

/** True when a value is a plain object (not null, not an array). */
function isPlainObject(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** True when a value is a non-empty, non-whitespace string. */
function isNonEmptyString(value) {
  return typeof value === "string" && value.trim().length > 0;
}

/** True when every array entry is a non-empty, non-whitespace string. */
function isStringArray(value, { allowEmpty } = { allowEmpty: true }) {
  if (!Array.isArray(value)) return false;
  if (!allowEmpty && value.length === 0) return false;
  for (const entry of value) {
    if (!isNonEmptyString(entry)) return false;
  }
  return true;
}

/** True when a value is a finite number. */
function isFiniteNumber(value) {
  return typeof value === "number" && Number.isFinite(value);
}

/**
 * Deep clone a plain-JSON value: plain objects, arrays, strings, finite
 * numbers, booleans and null. Rejects anything else so a malformed document
 * cannot slip through as a shared reference.
 * @param {unknown} value
 * @param {string} where Context for error messages.
 * @returns {unknown}
 */
function cloneJson(value, where) {
  if (value === null) return null;
  if (typeof value === "string" || typeof value === "boolean") return value;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      throw new VisualSkillsPaletteError(
        "PALETTE_DOCUMENT_INVALID",
        `${where} must be a finite number.`
      );
    }
    return value;
  }
  if (Array.isArray(value)) {
    const out = new Array(value.length);
    for (let i = 0; i < value.length; i++) {
      out[i] = cloneJson(value[i], `${where}[${i}]`);
    }
    return out;
  }
  if (isPlainObject(value)) {
    const out = {};
    for (const key of Object.keys(value)) {
      out[key] = cloneJson(value[key], `${where}.${key}`);
    }
    return out;
  }
  throw new VisualSkillsPaletteError(
    "PALETTE_DOCUMENT_INVALID",
    `${where} has an unsupported value type: ${typeof value}.`
  );
}

/** Require a non-empty string at `document[field]`. */
function requireNonEmptyString(parent, field, where) {
  if (!isNonEmptyString(parent[field])) {
    throw new VisualSkillsPaletteError(
      "PALETTE_DOCUMENT_INVALID",
      `${where}.${field} must be a non-empty string.`
    );
  }
}

/** Require a non-empty array of non-empty strings at `document[field]`. */
function requireStringArray(parent, field, where, { allowEmpty } = { allowEmpty: false }) {
  if (!isStringArray(parent[field], { allowEmpty })) {
    throw new VisualSkillsPaletteError(
      "PALETTE_DOCUMENT_INVALID",
      `${where}.${field} must be ${allowEmpty ? "an array of strings" : "a non-empty array of strings"}.`
    );
  }
}

/** Require a plain object at `document[field]`. */
function requireObject(parent, field, where) {
  if (!isPlainObject(parent[field])) {
    throw new VisualSkillsPaletteError(
      "PALETTE_DOCUMENT_INVALID",
      `${where}.${field} must be an object.`
    );
  }
}

/** Require that `value` is included in the given vocabulary. */
function requireInVocabulary(value, vocabulary, field, where) {
  if (!vocabulary.includes(value)) {
    throw new VisualSkillsPaletteError(
      "PALETTE_DOCUMENT_INVALID",
      `${where}.${field} "${value}" is not one of the allowed values: ${vocabulary.join(", ")}.`
    );
  }
}

/** Validate the vocabularies block and return it (reference to the source). */
function validateVocabularies(document) {
  const where = "document.vocabularies";
  requireObject(document, "vocabularies", "document");
  const v = document.vocabularies;

  for (const key of VOCABULARY_SIMPLE_KEYS) {
    requireStringArray(v, key, where);
    const set = new Set(v[key]);
    if (set.size !== v[key].length) {
      throw new VisualSkillsPaletteError(
        "PALETTE_DOCUMENT_INVALID",
        `${where}.${key} must not contain duplicate values.`
      );
    }
  }

  for (const vocabField of ["soundRoles", "musicRoles"]) {
    requireObject(v, vocabField, where);
    const map = v[vocabField];
    const keys = Object.keys(map);
    if (keys.length === 0) {
      throw new VisualSkillsPaletteError(
        "PALETTE_DOCUMENT_INVALID",
        `${where}.${vocabField} must contain at least one entry.`
      );
    }
    for (const key of keys) {
      if (!isNonEmptyString(key) || !isNonEmptyString(map[key])) {
        throw new VisualSkillsPaletteError(
          "PALETTE_DOCUMENT_INVALID",
          `${where}.${vocabField}["${key}"] must be a non-empty string description.`
        );
      }
    }
  }

  return v;
}

/** Validate pacing on one palette entry. */
function validatePacing(palette, vocabularies, where) {
  requireObject(palette, "pacing", where);
  const pacing = palette.pacing;
  for (const field of REQUIRED_PACING_FIELDS) {
    if (!(field in pacing)) {
      throw new VisualSkillsPaletteError(
        "PALETTE_DOCUMENT_INVALID",
        `${where}.pacing.${field} is required.`
      );
    }
  }
  requireInVocabulary(pacing.cutRhythm, vocabularies.cutRhythmValues, "pacing.cutRhythm", where);
  requireInVocabulary(pacing.sfxDensity, vocabularies.sfxDensityValues, "pacing.sfxDensity", where);
  requireInVocabulary(pacing.silenceUse, vocabularies.silenceUseValues, "pacing.silenceUse", where);
  requireNonEmptyString(pacing, "guidance", `${where}.pacing`);
}

/** Validate the music block on one palette entry. */
function validateMusic(palette, vocabularies, where) {
  requireObject(palette, "music", where);
  const music = palette.music;
  for (const field of REQUIRED_MUSIC_FIELDS) {
    if (!(field in music)) {
      throw new VisualSkillsPaletteError(
        "PALETTE_DOCUMENT_INVALID",
        `${where}.music.${field} is required.`
      );
    }
  }
  requireInVocabulary(music.role, vocabularies.musicRoleValues, "music.role", where);
  if (!Object.hasOwn(vocabularies.musicRoles, music.role)) {
    throw new VisualSkillsPaletteError(
      "PALETTE_DOCUMENT_INVALID",
      `${where}.music.role "${music.role}" has no description in vocabularies.musicRoles.`
    );
  }
  requireInVocabulary(music.tempoFeel, vocabularies.tempoFeelValues, "music.tempoFeel", where);

  if (!isPlainObject(music.tempoRangeBpm)) {
    throw new VisualSkillsPaletteError(
      "PALETTE_DOCUMENT_INVALID",
      `${where}.music.tempoRangeBpm must be an object with min and max.`
    );
  }
  const { min, max } = music.tempoRangeBpm;
  if (!isFiniteNumber(min) || !isFiniteNumber(max) || min <= 0 || max <= 0 || min > max) {
    throw new VisualSkillsPaletteError(
      "PALETTE_DOCUMENT_INVALID",
      `${where}.music.tempoRangeBpm must have positive, finite min and max with min <= max.`
    );
  }

  requireStringArray(music, "instrumentation", `${where}.music`);
  requireStringArray(music, "texture", `${where}.music`);
  requireNonEmptyString(music, "structureGuidance", `${where}.music`);
  requireStringArray(music, "avoid", `${where}.music`, { allowEmpty: true });
}

/** Validate sfx on one palette entry. */
function validateSfx(palette, vocabularies, where) {
  requireObject(palette, "sfx", where);
  const sfx = palette.sfx;
  for (const field of REQUIRED_SFX_FIELDS) {
    if (!(field in sfx)) {
      throw new VisualSkillsPaletteError(
        "PALETTE_DOCUMENT_INVALID",
        `${where}.sfx.${field} is required.`
      );
    }
  }
  requireStringArray(sfx, "character", `${where}.sfx`);
  requireStringArray(sfx, "avoid", `${where}.sfx`, { allowEmpty: true });

  if (!isPlainObject(sfx.roleGuidance)) {
    throw new VisualSkillsPaletteError(
      "PALETTE_DOCUMENT_INVALID",
      `${where}.sfx.roleGuidance must be an object keyed by sound role.`
    );
  }
  const allowedRoles = Object.keys(vocabularies.soundRoles);
  for (const roleKey of Object.keys(sfx.roleGuidance)) {
    if (!allowedRoles.includes(roleKey)) {
      throw new VisualSkillsPaletteError(
        "PALETTE_DOCUMENT_INVALID",
        `${where}.sfx.roleGuidance has unknown role "${roleKey}". Allowed roles: ${allowedRoles.join(", ")}.`
      );
    }
    const entry = sfx.roleGuidance[roleKey];
    if (!isPlainObject(entry)) {
      throw new VisualSkillsPaletteError(
        "PALETTE_DOCUMENT_INVALID",
        `${where}.sfx.roleGuidance.${roleKey} must be an object.`
      );
    }
    for (const field of REQUIRED_ROLE_GUIDANCE_FIELDS) {
      if (!(field in entry)) {
        throw new VisualSkillsPaletteError(
          "PALETTE_DOCUMENT_INVALID",
          `${where}.sfx.roleGuidance.${roleKey}.${field} is required.`
        );
      }
    }
    requireInVocabulary(entry.usage, vocabularies.roleUsageValues, `sfx.roleGuidance.${roleKey}.usage`, where);
    requireNonEmptyString(entry, "guidance", `${where}.sfx.roleGuidance.${roleKey}`);
  }
}

/** Validate one palette entry. */
function validatePalette(palette, index, vocabularies) {
  const where = `document.palettes[${index}]`;
  if (!isPlainObject(palette)) {
    throw new VisualSkillsPaletteError(
      "PALETTE_DOCUMENT_INVALID",
      `${where} must be an object.`
    );
  }
  for (const field of REQUIRED_PALETTE_FIELDS) {
    if (!(field in palette)) {
      throw new VisualSkillsPaletteError(
        "PALETTE_DOCUMENT_INVALID",
        `${where}.${field} is required.`
      );
    }
  }
  requireNonEmptyString(palette, "id", where);
  requireNonEmptyString(palette, "name", where);
  requireNonEmptyString(palette, "description", where);
  requireStringArray(palette, "moodTags", where);
  requireInVocabulary(palette.energyLevel, vocabularies.energyLevelValues, "energyLevel", where);
  requireNonEmptyString(palette, "energyCurve", where);

  validatePacing(palette, vocabularies, where);
  validateMusic(palette, vocabularies, where);
  validateSfx(palette, vocabularies, where);

  requireNonEmptyString(palette, "mixGuidance", where);
  requireStringArray(palette, "suitableContexts", where);
  requireStringArray(palette, "unsuitableContexts", where, { allowEmpty: true });
}

/**
 * Validate a palette document and return a `LoadedPaletteDocument` with
 * resolution helpers. The returned object and every value returned by its
 * methods are deep copies of the input: callers cannot mutate the source
 * document through any returned reference.
 *
 * Palette ids must be unique. An unknown or duplicate id is rejected with
 * `PALETTE_DOCUMENT_INVALID`. Resolution with an unknown id throws
 * `PALETTE_NOT_FOUND`. There is no fallback palette.
 *
 * Palette guidance describes creative direction only. It never grants or
 * implies classification, selectionStatus, rightsStatus, permittedUses or
 * licensing approval.
 *
 * @param {unknown} document The parsed contents of `audio/palettes.json`.
 * @returns {LoadedPaletteDocument}
 * @throws {VisualSkillsPaletteError} For a malformed document or unknown schema version.
 */
export function loadPalettes(document) {
  if (!isPlainObject(document)) {
    throw new VisualSkillsPaletteError(
      "PALETTE_DOCUMENT_INVALID",
      "loadPalettes requires the parsed palette document as an object. Pass the result of JSON.parse(audio/palettes.json)."
    );
  }

  if (document.schemaVersion !== PALETTE_SCHEMA_VERSION) {
    throw new VisualSkillsPaletteError(
      "PALETTE_SCHEMA_UNSUPPORTED",
      `Palette document schemaVersion must be "${PALETTE_SCHEMA_VERSION}". Received: ${JSON.stringify(document.schemaVersion)}.`
    );
  }

  requireNonEmptyString(document, "purpose", "document");
  requireStringArray(document, "usageRules", "document");

  const vocabularies = validateVocabularies(document);

  if (!Array.isArray(document.palettes) || document.palettes.length === 0) {
    throw new VisualSkillsPaletteError(
      "PALETTE_DOCUMENT_INVALID",
      "document.palettes must be a non-empty array."
    );
  }

  const seenIds = new Set();
  document.palettes.forEach((palette, index) => {
    validatePalette(palette, index, vocabularies);
    if (seenIds.has(palette.id)) {
      throw new VisualSkillsPaletteError(
        "PALETTE_DOCUMENT_INVALID",
        `Duplicate palette id "${palette.id}" at document.palettes[${index}]. Palette ids must be unique.`
      );
    }
    seenIds.add(palette.id);
  });

  // Build a defensive deep copy so the loaded document is independent of the input.
  const copy = cloneJson(document, "document");
  const palettesById = new Map();
  for (const palette of copy.palettes) {
    palettesById.set(palette.id, palette);
  }
  const paletteIds = Array.from(palettesById.keys()); // insertion order == document order.

  /**
   * Resolve one palette by its exact id and return a fresh deep copy.
   * @param {string} id
   * @returns {ResolvedPalette}
   */
  function getPalette(id) {
    if (!isNonEmptyString(id)) {
      throw new VisualSkillsPaletteError(
        "PALETTE_ID_INVALID",
        "getPalette requires a non-empty palette id string."
      );
    }
    const palette = palettesById.get(id);
    if (!palette) {
      throw new VisualSkillsPaletteError(
        "PALETTE_NOT_FOUND",
        `No palette with id "${id}". Available palette ids: ${paletteIds.join(", ")}.`
      );
    }
    return /** @type {ResolvedPalette} */ (cloneJson(palette, `palettes["${id}"]`));
  }

  /**
   * Return a fresh deep copy of every palette in document order.
   * @returns {ResolvedPalette[]}
   */
  function listPalettes() {
    return copy.palettes.map((palette, index) =>
      /** @type {ResolvedPalette} */ (cloneJson(palette, `palettes[${index}]`))
    );
  }

  return {
    schemaVersion: copy.schemaVersion,
    purpose: copy.purpose,
    usageRules: copy.usageRules,
    vocabularies: copy.vocabularies,
    paletteIds: paletteIds.slice(),
    getPalette,
    listPalettes
  };
}

/**
 * Convenience: load a palette document and resolve one palette by id in one
 * step. Equivalent to `loadPalettes(document).getPalette(id)`.
 *
 * @param {unknown} document Parsed palette document.
 * @param {string} id        Exact palette id to resolve.
 * @returns {ResolvedPalette} Deep copy of the matching palette.
 * @throws {VisualSkillsPaletteError}
 */
export function resolvePalette(document, id) {
  return loadPalettes(document).getPalette(id);
}
