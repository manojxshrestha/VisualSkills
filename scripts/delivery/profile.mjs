/**
 * VisualSkills delivery-profile loading and resolution.
 *
 * Accepts the parsed contents of `config/delivery-profiles.json`, validates the
 * document against the schema that file actually uses (schemaVersion 1.0), and
 * resolves a profile by its exact id. Returns deep defensive copies so callers
 * cannot mutate the source document through anything they receive.
 *
 * Scope boundaries (enforced by omission):
 *   - Accepts parsed data only. Never reads files, resolves paths, touches the
 *     filesystem or network, reads environment variables, or reads the clock.
 *   - Never renders video, inspects media, measures loudness or true peak, or
 *     performs any audio or video QA. A profile is a target specification; this
 *     module only reads and validates it.
 *   - Never modifies project configuration. `visualskills.config.json` and the
 *     delivery-profile document itself are read-only inputs.
 *   - Never invents a default profile, never falls back to another profile, and
 *     never guesses a delivery class from an id prefix or description text.
 *
 * Duration independence:
 *   - Delivery profiles describe resolution, frame rate, container, codecs,
 *     pixel format and audio targets. They never describe duration.
 *   - The profile schema has no duration field, and this module rejects any
 *     profile that introduces one, because every profile key is checked against
 *     an exact allowed set. Duration comes from the production brief alone.
 *
 * Preview and final are distinct:
 *   - `deliveryClass` is the only authority on whether a profile is for final
 *     delivery. It is never inferred from the id, the name or the description.
 *   - `resolveFinalDeliveryProfile()` refuses a preview profile, so a preview
 *     render can never be reported as final delivery.
 *
 * Native Node.js only. No third-party dependencies.
 *
 * @module scripts/delivery/profile
 */

/** Delivery-profile document schema version this module is written for. */
export const DELIVERY_PROFILE_SCHEMA_VERSION = "1.0";

/** The only delivery classes the schema defines. */
export const DELIVERY_CLASS_FINAL = "final";
export const DELIVERY_CLASS_PREVIEW = "preview";

/** Allowed `deliveryClass` values, in document order of significance. */
const DELIVERY_CLASS_VALUES = Object.freeze([
  DELIVERY_CLASS_FINAL,
  DELIVERY_CLASS_PREVIEW
]);

/** Exact set of keys every profile must have. No more, no fewer. */
const REQUIRED_PROFILE_KEYS = Object.freeze([
  "id",
  "name",
  "deliveryClass",
  "description",
  "dimensions",
  "frameRate",
  "container",
  "videoCodec",
  "pixelFormat",
  "audioCodec",
  "audio"
]);

/** Exact set of keys every `dimensions` object must have. */
const REQUIRED_DIMENSIONS_KEYS = Object.freeze(["width", "height", "aspectRatio", "unit"]);

/** Exact set of keys every `frameRate` object must have. */
const REQUIRED_FRAME_RATE_KEYS = Object.freeze(["value", "unit"]);

/** Exact set of keys every `audio` object must have. */
const REQUIRED_AUDIO_KEYS = Object.freeze([
  "integratedLoudnessTarget",
  "truePeakLimit",
  "channels",
  "sampleRate"
]);

/** Optional keys for `audio` object. */
const OPTIONAL_AUDIO_KEYS = Object.freeze([
  "loudnessRangeTarget"
]);

/** Required and optional keys of `audio.integratedLoudnessTarget`. */
const REQUIRED_LOUDNESS_KEYS = Object.freeze(["value", "unit", "tolerance"]);
const OPTIONAL_LOUDNESS_KEYS = Object.freeze(["reference"]);

/** Exact set of keys for `audio.integratedLoudnessTarget.tolerance`. */
const REQUIRED_TOLERANCE_KEYS = Object.freeze(["value", "unit"]);

/** Exact set of keys for `audio.truePeakLimit`. */
const REQUIRED_TRUE_PEAK_KEYS = Object.freeze(["value", "unit"]);

/** Exact set of keys for `audio.sampleRate`. */
const REQUIRED_SAMPLE_RATE_KEYS = Object.freeze(["value", "unit"]);

/** Fixed units the schema uses. Values are compared exactly. */
const UNIT_DIMENSIONS = "pixels";
const UNIT_FRAME_RATE = "fps";
const UNIT_LOUDNESS = "LUFS";
const UNIT_TOLERANCE = "LU";
const UNIT_TRUE_PEAK = "dBTP";
const UNIT_SAMPLE_RATE = "Hz";

/** Aspect-ratio string format, for example "9:16". */
const ASPECT_RATIO_PATTERN = /^[1-9][0-9]*:[1-9][0-9]*$/;

/**
 * A resolved delivery profile. Shape mirrors one entry of
 * `config/delivery-profiles.json`; every value is a deep copy.
 * @typedef {Object} ResolvedDeliveryProfile
 * @property {string} id
 * @property {string} name
 * @property {"final"|"preview"} deliveryClass
 * @property {string} description
 * @property {{width: number, height: number, aspectRatio: string, unit: "pixels"}} dimensions
 * @property {{value: number, unit: "fps"}} frameRate
 * @property {string} container
 * @property {string} videoCodec
 * @property {string} pixelFormat
 * @property {string} audioCodec
 * @property {{
 *   integratedLoudnessTarget: {
 *     value: number,
 *     unit: "LUFS",
 *     tolerance: {value: number, unit: "LU"},
 *     reference?: string
 *   },
 *   truePeakLimit: {value: number, unit: "dBTP"},
 *   channels: number,
 *   sampleRate: {value: number, unit: "Hz"},
 *   loudnessRangeTarget?: {value: number, unit: "LU", reference?: string}
 * }} audio
 */

/**
 * A validated delivery-profile document with resolution helpers. Every value
 * exposed here, and everything returned by its methods, is a deep copy.
 * @typedef {Object} LoadedDeliveryProfiles
 * @property {string} schemaVersion
 * @property {string|null} note
 * @property {string[]} profileIds                 All ids, in document order.
 * @property {string[]} finalProfileIds            Ids whose deliveryClass is "final".
 * @property {string[]} previewProfileIds          Ids whose deliveryClass is "preview".
 * @property {(id: string) => ResolvedDeliveryProfile} getProfile
 * @property {(id: string) => ResolvedDeliveryProfile} getFinalDeliveryProfile
 * @property {(id: string) => ResolvedDeliveryProfile} getPreviewProfile
 * @property {() => ResolvedDeliveryProfile[]} listProfiles
 */

/**
 * Error thrown for any delivery-profile validation or resolution problem.
 * The `code` lets callers branch without string matching; the message is
 * actionable.
 */
export class VisualSkillsDeliveryProfileError extends Error {
  /**
   * @param {string} code    Short machine-readable code, e.g. "PROFILE_NOT_FOUND".
   * @param {string} message Actionable description.
   */
  constructor(code, message) {
    super(message);
    this.name = "VisualSkillsDeliveryProfileError";
    this.code = code;
  }
}

/** True when a value is a plain object (not null, not an array). */
function isPlainObject(value) {
  if (value === null || typeof value !== "object") return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

/** True when a value is a non-empty, non-whitespace string. */
function isNonEmptyString(value) {
  return typeof value === "string" && value.trim().length > 0;
}

/** True when a value is a finite number. */
function isFiniteNumber(value) {
  return typeof value === "number" && Number.isFinite(value);
}

/** True when a value is a positive integer. */
function isPositiveInteger(value) {
  return Number.isInteger(value) && value > 0;
}

/** Raise a document-invalid error. */
function invalid(message) {
  throw new VisualSkillsDeliveryProfileError("DELIVERY_PROFILE_DOCUMENT_INVALID", message);
}

/**
 * Deep clone a plain-JSON value: plain objects, arrays, strings, finite
 * numbers, booleans and null. Anything else is rejected, so a malformed
 * document cannot slip through as a shared reference.
 * @param {unknown} value
 * @param {string} where Context for error messages.
 * @returns {unknown}
 */
function cloneJson(value, where) {
  if (value === null) return null;
  if (typeof value === "string" || typeof value === "boolean") return value;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      invalid(`${where} must be a finite number.`);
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
      Object.defineProperty(out, key, {
        value: cloneJson(value[key], `${where}.${key}`),
        enumerable: true,
        configurable: true,
        writable: true
      });
    }
    return out;
  }
  invalid(`${where} has an unsupported value type: ${typeof value}.`);
  return undefined; // unreachable; keeps control flow explicit
}

/**
 * Require that an object has exactly the given required keys, plus optionally
 * some of the given optional keys, and nothing else. Rejecting unknown keys is
 * what keeps a stray duration field, or any other unsupported field, out of a
 * profile.
 * @param {Record<string, unknown>} object
 * @param {readonly string[]} required
 * @param {readonly string[]} optional
 * @param {string} where
 */
function requireExactKeys(object, required, optional, where) {
  const present = Object.keys(object);
  const allowed = new Set([...required, ...optional]);

  for (const key of required) {
    if (!Object.prototype.hasOwnProperty.call(object, key)) {
      invalid(`${where}.${key} is required.`);
    }
  }
  for (const key of present) {
    if (!allowed.has(key)) {
      invalid(
        `${where}.${key} is not a supported field. Allowed fields: ${[...allowed].join(", ")}. ` +
          `Delivery profiles never describe duration; duration comes from the production brief.`
      );
    }
  }
}

/** Require a plain object at `parent[field]` and return it. */
function requireObject(parent, field, where) {
  const value = parent[field];
  if (!isPlainObject(value)) {
    invalid(`${where}.${field} must be an object.`);
  }
  return value;
}

/** Require a non-empty string at `parent[field]` and return it. */
function requireString(parent, field, where) {
  const value = parent[field];
  if (!isNonEmptyString(value)) {
    invalid(`${where}.${field} must be a non-empty string.`);
  }
  return value;
}

/** Require an exact unit string at `parent[field]`. */
function requireUnit(parent, field, expected, where) {
  const value = parent[field];
  if (value !== expected) {
    invalid(`${where}.${field} must be exactly "${expected}". Received: ${JSON.stringify(value)}.`);
  }
}

/** Reduce a width and height to their lowest integer ratio. */
function reduceRatio(width, height) {
  let a = width;
  let b = height;
  while (b !== 0) {
    const t = b;
    b = a % b;
    a = t;
  }
  const divisor = a || 1;
  return `${width / divisor}:${height / divisor}`;
}

/** Validate one profile's `dimensions` block. */
function validateDimensions(profile, where) {
  const dimensions = requireObject(profile, "dimensions", where);
  const at = `${where}.dimensions`;
  requireExactKeys(dimensions, REQUIRED_DIMENSIONS_KEYS, [], at);

  if (!isPositiveInteger(dimensions.width)) {
    invalid(`${at}.width must be a positive integer number of pixels.`);
  }
  if (!isPositiveInteger(dimensions.height)) {
    invalid(`${at}.height must be a positive integer number of pixels.`);
  }

  const aspectRatio = requireString(dimensions, "aspectRatio", at);
  if (!ASPECT_RATIO_PATTERN.test(aspectRatio)) {
    invalid(`${at}.aspectRatio must look like "16:9" or "9:16". Received: "${aspectRatio}".`);
  }

  const derived = reduceRatio(dimensions.width, dimensions.height);
  const declaredParts = aspectRatio.split(":").map(Number);
  const declared = reduceRatio(declaredParts[0], declaredParts[1]);
  if (derived !== declared) {
    invalid(
      `${at}.aspectRatio "${aspectRatio}" does not match ${dimensions.width}x${dimensions.height}, ` +
        `which reduces to "${derived}". Fix the declared ratio or the pixel dimensions.`
    );
  }

  requireUnit(dimensions, "unit", UNIT_DIMENSIONS, at);
}

/** Validate one profile's `frameRate` block. */
function validateFrameRate(profile, where) {
  const frameRate = requireObject(profile, "frameRate", where);
  const at = `${where}.frameRate`;
  requireExactKeys(frameRate, REQUIRED_FRAME_RATE_KEYS, [], at);

  if (!isFiniteNumber(frameRate.value) || frameRate.value <= 0) {
    invalid(`${at}.value must be a positive finite number of frames per second.`);
  }
  requireUnit(frameRate, "unit", UNIT_FRAME_RATE, at);
}

/** Validate one profile's `audio` block. */
function validateAudio(profile, where) {
  const audio = requireObject(profile, "audio", where);
  const at = `${where}.audio`;
  requireExactKeys(audio, REQUIRED_AUDIO_KEYS, OPTIONAL_AUDIO_KEYS, at);

  // integratedLoudnessTarget
  const loudness = requireObject(audio, "integratedLoudnessTarget", at);
  const loudnessAt = `${at}.integratedLoudnessTarget`;
  requireExactKeys(loudness, REQUIRED_LOUDNESS_KEYS, OPTIONAL_LOUDNESS_KEYS, loudnessAt);
  if (!isFiniteNumber(loudness.value)) {
    invalid(`${loudnessAt}.value must be a finite number of LUFS.`);
  }
  requireUnit(loudness, "unit", UNIT_LOUDNESS, loudnessAt);
  if (Object.prototype.hasOwnProperty.call(loudness, "reference")) {
    requireString(loudness, "reference", loudnessAt);
  }

  const tolerance = requireObject(loudness, "tolerance", loudnessAt);
  const toleranceAt = `${loudnessAt}.tolerance`;
  requireExactKeys(tolerance, REQUIRED_TOLERANCE_KEYS, [], toleranceAt);
  if (!isFiniteNumber(tolerance.value) || tolerance.value <= 0) {
    invalid(`${toleranceAt}.value must be a positive finite number of loudness units.`);
  }
  requireUnit(tolerance, "unit", UNIT_TOLERANCE, toleranceAt);

  // truePeakLimit
  const truePeak = requireObject(audio, "truePeakLimit", at);
  const truePeakAt = `${at}.truePeakLimit`;
  requireExactKeys(truePeak, REQUIRED_TRUE_PEAK_KEYS, [], truePeakAt);
  if (!isFiniteNumber(truePeak.value)) {
    invalid(`${truePeakAt}.value must be a finite number of dBTP.`);
  }
  if (truePeak.value > 0) {
    invalid(`${truePeakAt}.value must not be above 0 dBTP. Received: ${truePeak.value}.`);
  }
  requireUnit(truePeak, "unit", UNIT_TRUE_PEAK, truePeakAt);

  // channels
  if (!isPositiveInteger(audio.channels)) {
    invalid(`${at}.channels must be a positive integer.`);
  }

  // sampleRate
  const sampleRate = requireObject(audio, "sampleRate", at);
  const sampleRateAt = `${at}.sampleRate`;
  requireExactKeys(sampleRate, REQUIRED_SAMPLE_RATE_KEYS, [], sampleRateAt);
  if (!isPositiveInteger(sampleRate.value)) {
    invalid(`${sampleRateAt}.value must be a positive integer number of hertz.`);
  }
  requireUnit(sampleRate, "unit", UNIT_SAMPLE_RATE, sampleRateAt);

  // loudnessRangeTarget (optional)
  if (Object.prototype.hasOwnProperty.call(audio, "loudnessRangeTarget")) {
    const lra = requireObject(audio, "loudnessRangeTarget", at);
    const lraAt = `${at}.loudnessRangeTarget`;
    const REQUIRED_LRA_KEYS = Object.freeze(["value", "unit"]);
    const OPTIONAL_LRA_KEYS = Object.freeze(["reference"]);
    requireExactKeys(lra, REQUIRED_LRA_KEYS, OPTIONAL_LRA_KEYS, lraAt);
    if (!isFiniteNumber(lra.value) || lra.value < 0) {
      invalid(`${lraAt}.value must be a non-negative finite number of LU.`);
    }
    requireUnit(lra, "unit", "LU", lraAt);
    if (Object.prototype.hasOwnProperty.call(lra, "reference")) {
      requireString(lra, "reference", lraAt);
    }
  }
}

/** Validate one profile entry. */
function validateProfile(profile, index) {
  const where = `document.profiles[${index}]`;
  if (!isPlainObject(profile)) {
    invalid(`${where} must be an object.`);
  }

  requireExactKeys(profile, REQUIRED_PROFILE_KEYS, [], where);

  requireString(profile, "id", where);

  if (profile.id !== profile.id.trim()) {
    invalid(`${where}.id must not contain leading or trailing whitespace.`);
  }

  requireString(profile, "name", where);
  requireString(profile, "description", where);

  if (!DELIVERY_CLASS_VALUES.includes(profile.deliveryClass)) {
    invalid(
      `${where}.deliveryClass must be exactly "${DELIVERY_CLASS_FINAL}" or "${DELIVERY_CLASS_PREVIEW}". ` +
        `Received: ${JSON.stringify(profile.deliveryClass)}. The delivery class is never inferred from an id or description.`
    );
  }

  validateDimensions(profile, where);
  validateFrameRate(profile, where);

  requireString(profile, "container", where);
  requireString(profile, "videoCodec", where);
  requireString(profile, "pixelFormat", where);
  requireString(profile, "audioCodec", where);

  validateAudio(profile, where);
}

/**
 * Validate a delivery-profile document and return a `LoadedDeliveryProfiles`
 * object with resolution helpers.
 *
 * Validation covers the schema version, the top-level shape, and every field of
 * every profile: exact key sets, id uniqueness, delivery class, pixel
 * dimensions and their declared aspect ratio, frame rate, container, video and
 * audio codecs, pixel format, and the full audio block including loudness
 * target, tolerance, true-peak limit, channel count and sample rate. Unknown
 * fields are rejected, which is what keeps any duration field out of a profile.
 *
 * All returned data is a deep copy of the input, so the source document cannot
 * be mutated through anything the caller receives.
 *
 * @param {unknown} document The parsed contents of `config/delivery-profiles.json`.
 * @returns {LoadedDeliveryProfiles}
 * @throws {VisualSkillsDeliveryProfileError} For a malformed document or an
 *   unsupported schema version.
 */
export function loadDeliveryProfiles(document) {
  if (!isPlainObject(document)) {
    invalid(
      "loadDeliveryProfiles requires the parsed delivery-profile document as an object. " +
        "Pass the result of JSON.parse(config/delivery-profiles.json)."
    );
  }

  requireExactKeys(document, ["schemaVersion", "profiles"], ["note"], "document");

  if (document.schemaVersion !== DELIVERY_PROFILE_SCHEMA_VERSION) {
    throw new VisualSkillsDeliveryProfileError(
      "DELIVERY_PROFILE_SCHEMA_UNSUPPORTED",
      `Delivery-profile document schemaVersion must be "${DELIVERY_PROFILE_SCHEMA_VERSION}". ` +
        `Received: ${JSON.stringify(document.schemaVersion)}.`
    );
  }

  if (Object.prototype.hasOwnProperty.call(document, "note")) {
    requireString(document, "note", "document");
  }

  if (!Array.isArray(document.profiles) || document.profiles.length === 0) {
    invalid("document.profiles must be a non-empty array.");
  }

  const seenIds = new Set();
  document.profiles.forEach((profile, index) => {
    validateProfile(profile, index);
    if (seenIds.has(profile.id)) {
      invalid(
        `Duplicate profile id "${profile.id}" at document.profiles[${index}]. Profile ids must be unique.`
      );
    }
    seenIds.add(profile.id);
  });

  // Defensive deep copy: the loaded document is independent of the input.
  const copy = /** @type {{schemaVersion: string, note?: string, profiles: ResolvedDeliveryProfile[]}} */ (
    cloneJson(document, "document")
  );

  const profilesById = new Map();
  for (const profile of copy.profiles) {
    profilesById.set(profile.id, profile);
  }

  const profileIds = Array.from(profilesById.keys());
  const finalProfileIds = copy.profiles
    .filter((profile) => profile.deliveryClass === DELIVERY_CLASS_FINAL)
    .map((profile) => profile.id);
  const previewProfileIds = copy.profiles
    .filter((profile) => profile.deliveryClass === DELIVERY_CLASS_PREVIEW)
    .map((profile) => profile.id);

  /**
   * Resolve one profile by its exact id and return a fresh deep copy.
   * There is no fallback and no default; an unknown id is an error.
   * @param {string} id
   * @returns {ResolvedDeliveryProfile}
   */
  function getProfile(id) {
    if (!isNonEmptyString(id)) {
      throw new VisualSkillsDeliveryProfileError(
        "PROFILE_ID_INVALID",
        "getProfile requires a non-empty delivery-profile id string."
      );
    }
    const profile = profilesById.get(id);
    if (!profile) {
      throw new VisualSkillsDeliveryProfileError(
        "PROFILE_NOT_FOUND",
        `No delivery profile with id "${id}". Available profile ids: ${profileIds.join(", ")}. ` +
          `No default profile is selected; set deliveryProfile in visualskills.config.json or the brief to one of these ids.`
      );
    }
    return /** @type {ResolvedDeliveryProfile} */ (cloneJson(profile, `profiles["${id}"]`));
  }

  /**
   * Resolve a profile that is explicitly declared for final delivery.
   * A preview profile is refused, so a preview render can never be presented
   * or reported as final delivery.
   * @param {string} id
   * @returns {ResolvedDeliveryProfile}
   */
  function getFinalDeliveryProfile(id) {
    const profile = getProfile(id);
    if (profile.deliveryClass !== DELIVERY_CLASS_FINAL) {
      throw new VisualSkillsDeliveryProfileError(
        "PROFILE_NOT_FINAL_DELIVERY",
        `Delivery profile "${id}" has deliveryClass "${profile.deliveryClass}" and must not be used for final delivery. ` +
          `Final-delivery profile ids: ${finalProfileIds.length ? finalProfileIds.join(", ") : "(none declared)"}.`
      );
    }
    return profile;
  }

  /**
   * Resolve a profile that is explicitly declared as a preview profile.
   * A final profile is refused, so the two classes stay distinct in both
   * directions and a caller asking for a preview cannot silently receive a
   * final-delivery specification.
   * @param {string} id
   * @returns {ResolvedDeliveryProfile}
   */
  function getPreviewProfile(id) {
    const profile = getProfile(id);
    if (profile.deliveryClass !== DELIVERY_CLASS_PREVIEW) {
      throw new VisualSkillsDeliveryProfileError(
        "PROFILE_NOT_PREVIEW",
        `Delivery profile "${id}" has deliveryClass "${profile.deliveryClass}" and is not a preview profile. ` +
          `Preview profile ids: ${previewProfileIds.length ? previewProfileIds.join(", ") : "(none declared)"}.`
      );
    }
    return profile;
  }

  /**
   * Return a fresh deep copy of every profile, in document order.
   * @returns {ResolvedDeliveryProfile[]}
   */
  function listProfiles() {
    return copy.profiles.map((profile, index) =>
      /** @type {ResolvedDeliveryProfile} */ (cloneJson(profile, `profiles[${index}]`))
    );
  }

  return {
    schemaVersion: copy.schemaVersion,
    note: Object.prototype.hasOwnProperty.call(copy, "note") ? copy.note : null,
    profileIds: profileIds.slice(),
    finalProfileIds: finalProfileIds.slice(),
    previewProfileIds: previewProfileIds.slice(),
    getProfile,
    getFinalDeliveryProfile,
    getPreviewProfile,
    listProfiles
  };
}

/**
 * Convenience: validate a delivery-profile document and resolve one profile by
 * its exact id in a single call. Equivalent to
 * `loadDeliveryProfiles(document).getProfile(id)`.
 *
 * @param {unknown} document Parsed delivery-profile document.
 * @param {string} id        Exact profile id to resolve.
 * @returns {ResolvedDeliveryProfile} Deep copy of the matching profile.
 * @throws {VisualSkillsDeliveryProfileError}
 */
export function resolveDeliveryProfile(document, id) {
  return loadDeliveryProfiles(document).getProfile(id);
}

/**
 * Convenience: validate a delivery-profile document and resolve one profile
 * that is explicitly declared for final delivery. Refuses a preview profile.
 *
 * @param {unknown} document Parsed delivery-profile document.
 * @param {string} id        Exact profile id to resolve.
 * @returns {ResolvedDeliveryProfile} Deep copy of the matching final-delivery profile.
 * @throws {VisualSkillsDeliveryProfileError}
 */
export function resolveFinalDeliveryProfile(document, id) {
  return loadDeliveryProfiles(document).getFinalDeliveryProfile(id);
}

/**
 * True when a resolved profile is explicitly declared for final delivery.
 * Reads `deliveryClass` only; never infers the class from an id or description.
 *
 * @param {ResolvedDeliveryProfile} profile
 * @returns {boolean}
 */
export function isFinalDeliveryProfile(profile) {
  return isPlainObject(profile) && profile.deliveryClass === DELIVERY_CLASS_FINAL;
}

/**
 * True when a resolved profile is explicitly declared as a preview profile.
 *
 * @param {ResolvedDeliveryProfile} profile
 * @returns {boolean}
 */
export function isPreviewProfile(profile) {
  return isPlainObject(profile) && profile.deliveryClass === DELIVERY_CLASS_PREVIEW;
}
