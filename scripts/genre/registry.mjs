/**
 * Genre Registry — Loads, validates, and provides access to genre profiles.
 *
 * Implements the genre intelligence framework for VisualSkills Phase 4.
 * All 35 genres are registered; 5 implemented in Phase 4, 30 planned for Phase 8.
 *
 * @module scripts/genre/registry
 */

import { readFile } from "node:fs/promises";
import { join, resolve, dirname, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { VALID_TECHNIQUES, VALID_PURPOSES, VALID_TRANSITION_TYPES } from "../editorial/vocabulary.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = resolve(__dirname, "../..");
const PROFILES_DIR = join(PROJECT_ROOT, "profiles", "video-types");

const GENRE_SCHEMA_PATH = join(PROJECT_ROOT, "profiles", "genre.schema.json");

/**
 * Canonical 35-genre taxonomy from ARCHITECTURE.md §3
 * @type {ReadonlyArray<{id: string, displayName: string, categoryId: string, phase: number}>}
 */
export const GENRE_TAXONOMY = Object.freeze([
  // Category 1: Commercial, Ads & Product Videos
  { id: "commercial/product-commercial", displayName: "Product Commercials & Showcase Ads", categoryId: "commercial", phase: 8 },
  { id: "commercial/food-beverage", displayName: "Food & Beverage Promo Videos", categoryId: "commercial", phase: 8 },
  { id: "commercial/fashion-lookbook", displayName: "Fashion & Clothing Lookbooks", categoryId: "commercial", phase: 8 },
  { id: "commercial/ugc-tiktok", displayName: "UGC (User-Generated Content) & TikTok/Reels Ads", categoryId: "commercial", phase: 4 },
  { id: "commercial/dropshipping", displayName: "Drop-shipping / E-Commerce Problem-Solution Ads", categoryId: "commercial", phase: 8 },
  { id: "commercial/app-saas", displayName: "App & SaaS Promo Videos", categoryId: "commercial", phase: 4 },
  { id: "commercial/vsl", displayName: "Video Sales Letters (VSLs)", categoryId: "commercial", phase: 8 },
  { id: "commercial/crowdfunding", displayName: "Crowdfunding Videos (Kickstarter / Indiegogo)", categoryId: "commercial", phase: 8 },
  { id: "commercial/unboxing-review", displayName: "Unboxing & Tech Reviews", categoryId: "commercial", phase: 8 },

  // Category 2: Trailers, Intros & Brand Openers
  { id: "trailer/movie-game-book", displayName: "Movie, Game & Book Trailers", categoryId: "trailer", phase: 4 },
  { id: "trailer/event-festival", displayName: "Event & Festival Teasers / Aftermovies", categoryId: "trailer", phase: 8 },
  { id: "trailer/youtube-podcast-intro", displayName: "YouTube & Podcast Intros / Cold Opens", categoryId: "trailer", phase: 8 },
  { id: "trailer/logo-reveal", displayName: "Logo Reveals & Brand Stingers", categoryId: "trailer", phase: 8 },
  { id: "trailer/channel-trailer", displayName: "Channel Trailers", categoryId: "trailer", phase: 8 },
  { id: "trailer/stream-overlay", displayName: "Stream Overlays, Alerts & Stinger Transitions", categoryId: "trailer", phase: 8 },

  // Category 3: Social Media & Creator Content
  { id: "social/short-form-vertical", displayName: "Short-Form Vertical Videos (Reels, TikTok, Shorts)", categoryId: "social", phase: 8 },
  { id: "social/long-form-vlog", displayName: "Long-Form YouTube Vlogs & Storytelling", categoryId: "social", phase: 8 },
  { id: "social/talking-head-educational", displayName: "Talking-Head Educational & Commentary Videos", categoryId: "social", phase: 8 },
  { id: "social/gaming-montage", displayName: "Gaming Montages & Highlight Reels", categoryId: "social", phase: 8 },
  { id: "social/podcast-multicam", displayName: "Podcast Video Episodes (Multi-Cam)", categoryId: "social", phase: 8 },
  { id: "social/reaction-compilation", displayName: "Reaction, Compilation & Clip Channels", categoryId: "social", phase: 8 },

  // Category 4: Corporate, Real Estate & Events
  { id: "corporate/real-estate", displayName: "Real Estate & Architecture Walkthroughs", categoryId: "corporate", phase: 8 },
  { id: "corporate/brand-testimonial", displayName: "Corporate Brand Stories & Testimonials", categoryId: "corporate", phase: 8 },
  { id: "corporate/wedding-event", displayName: "Wedding & Event Highlights", categoryId: "corporate", phase: 8 },
  { id: "corporate/digital-signage", displayName: "Digital Signage & Billboards", categoryId: "corporate", phase: 8 },
  { id: "corporate/automotive-motorsport", displayName: "Automotive & Motorsports Edits", categoryId: "corporate", phase: 4 },
  { id: "corporate/fitness-follow-along", displayName: "Fitness & Workout Follow-Alongs", categoryId: "corporate", phase: 8 },

  // Category 5: Education, Training & Explainers
  { id: "education/online-course", displayName: "Online Courses & Tutorials", categoryId: "education", phase: 8 },
  { id: "education/explainer-2d3d", displayName: "2D/3D Explainer Videos", categoryId: "education", phase: 4 },
  { id: "education/sop-onboarding", displayName: "SOP (Standard Operating Procedure) & Onboarding Videos", categoryId: "education", phase: 8 },

  // Category 6: Entertainment, Film & Specialized Visuals
  { id: "film/short-film", displayName: "Short Films & Narrative Fiction", categoryId: "film", phase: 8 },
  { id: "film/mini-doc-video-essay", displayName: "Mini-Documentaries & Video Essays", categoryId: "film", phase: 8 },
  { id: "film/music-video", displayName: "Music Videos", categoryId: "film", phase: 8 },
  { id: "film/stand-up-live", displayName: "Stand-Up Comedy & Live Performance Specials", "categoryId": "film", phase: 8 },
  { id: "film/3d-cgi-vfx", displayName: "3D / CGI & VFX Compositing Edits", categoryId: "film", phase: 8 }
]);

/**
 * Valid phase values
 * @type {ReadonlySet<number>}
 */
export const VALID_PHASES = Object.freeze(new Set([4, 8]));

/**
 * Valid category IDs
 * @type {ReadonlySet<string>}
 */
export const VALID_CATEGORIES = Object.freeze(new Set([
  "commercial", "trailer", "social", "corporate", "education", "film"
]));

/**
 * Loads and parses the genre schema.
 * @returns {Promise<object>} Parsed JSON schema
 */
export async function loadGenreSchema() {
  try {
    const content = await readFile(GENRE_SCHEMA_PATH, "utf8");
    return JSON.parse(content);
  } catch (e) {
    const err = new Error(`Failed to load genre schema: ${e.message}`);
    err.code = "SCHEMA_LOAD_FAILED";
    err.details = { path: GENRE_SCHEMA_PATH, originalError: e.message };
    throw err;
  }
}

/**
 * Validates a genre profile against the schema.
 * Uses a simple structural validation (full JSON Schema validation would require ajv).
 * @param {object} profile - Genre profile to validate
 * @returns {{valid: boolean, errors: string[]}}
 */
export function validateGenreProfile(profile) {
  const errors = [];

  if (!profile || typeof profile !== "object") {
    errors.push("Genre profile must be an object");
    return { valid: false, errors };
  }

  // Required top-level fields
  const requiredFields = [
    "schemaVersion", "genreId", "displayName", "categoryId", "phase",
    "toneValues", "visualLanguage", "audienceExpectations", "platformNorms",
    "narrativeStructures", "scenePurposeValues", "hookTypes", "ctaStyles",
    "visualStyles", "shotTypes", "coverageRules", "sequencingConstraints",
    "transitionStyle", "averageSceneSeconds", "maximumSceneSeconds",
    "cutDensityRange", "rhythmProfile", "musicRole", "energyCurveShape",
    "sfxDensity", "silenceWindows", "duckingRules", "motionIdentityRef",
    "kineticTypographyRules", "titleStyle", "lowerThirdStyle", "colorContinuity",
    "requiredSourceAssets", "deliveryAspects", "platformOverrides",
    "genreSpecificQA", "techniquePreferences", "hardwareConstraints"
  ];

  for (const field of requiredFields) {
    if (!(field in profile)) {
      errors.push(`Missing required field: ${field}`);
    }
  }

  if (errors.length > 0) {
    return { valid: false, errors };
  }

  // Schema version
  if (profile.schemaVersion !== "1.0") {
    errors.push(`Invalid schemaVersion: expected "1.0", got "${profile.schemaVersion}"`);
  }

  // Genre ID format
  if (!/^[a-z0-9-]+\/[a-z0-9-]+$/.test(profile.genreId)) {
    errors.push(`Invalid genreId format: ${profile.genreId}. Must be 'category/video-type' with lowercase hyphenated parts.`);
  }

  // Category ID
  if (!VALID_CATEGORIES.has(profile.categoryId)) {
    errors.push(`Invalid categoryId: ${profile.categoryId}. Valid: ${Array.from(VALID_CATEGORIES).join(", ")}`);
  }

  // Phase
  if (!VALID_PHASES.has(profile.phase)) {
    errors.push(`Invalid phase: ${profile.phase}. Valid: ${Array.from(VALID_PHASES).join(", ")}`);
  }

  // genreId must match taxonomy
  const taxonomyEntry = GENRE_TAXONOMY.find(g => g.id === profile.genreId);
  if (!taxonomyEntry) {
    errors.push(`genreId ${profile.genreId} not found in canonical taxonomy`);
  } else {
    if (taxonomyEntry.categoryId !== profile.categoryId) {
      errors.push(`genreId category mismatch: taxonomy says ${taxonomyEntry.categoryId}, profile says ${profile.categoryId}`);
    }
    if (taxonomyEntry.phase !== profile.phase) {
      errors.push(`genreId phase mismatch: taxonomy says ${taxonomyEntry.phase}, profile says ${profile.phase}`);
    }
    if (taxonomyEntry.displayName !== profile.displayName) {
      errors.push(`genreId displayName mismatch: taxonomy says "${taxonomyEntry.displayName}", profile says "${profile.displayName}"`);
    }
  }

  // Array fields must have minItems
  const arrayFields = [
    "toneValues", "scenePurposeValues", "hookTypes", "ctaStyles", "visualStyles",
    "shotTypes", "silenceWindows", "requiredSourceAssets", "deliveryAspects",
    "genreSpecificQA"
  ];
  for (const field of arrayFields) {
    if (!Array.isArray(profile[field]) || profile[field].length === 0) {
      errors.push(`Field ${field} must be a non-empty array`);
    }
  }

  // Narrative structures validation
  if (Array.isArray(profile.narrativeStructures)) {
    for (let i = 0; i < profile.narrativeStructures.length; i++) {
      const ns = profile.narrativeStructures[i];
      if (!ns.structureId || !["problem-solution", "hero-journey", "three-act", "feature-benefit", "comparison", "listicle", "teaser-trailer"].includes(ns.structureId)) {
        errors.push(`narrativeStructures[${i}].structureId invalid: ${ns.structureId}`);
      }
      if (typeof ns.weight !== "number" || ns.weight < 0 || ns.weight > 1) {
        errors.push(`narrativeStructures[${i}].weight must be 0-1`);
      }
      if (!Array.isArray(ns.beats) || ns.beats.length === 0) {
        errors.push(`narrativeStructures[${i}].beats must be non-empty array`);
      }
    }
  }

  // Technique preferences - check all 22 techniques are represented
  // (VALID_TECHNIQUES imported from the authoritative vocabulary module)

  if (profile.techniquePreferences && typeof profile.techniquePreferences === "object") {
    for (const tech of VALID_TECHNIQUES) {
      if (!(tech in profile.techniquePreferences)) {
        errors.push(`techniquePreferences missing entry for: ${tech}`);
      } else {
        const pref = profile.techniquePreferences[tech];
        if (!["preferred", "neutral", "avoid", "required"].includes(pref.preference)) {
          errors.push(`techniquePreferences.${tech}.preference invalid: ${pref.preference}`);
        }
        if (!Array.isArray(pref.useWhen) || !Array.isArray(pref.avoidWhen)) {
          errors.push(`techniquePreferences.${tech}.useWhen/avoidWhen must be arrays`);
        }
      }
    }
    // Check for extra techniques not in VALID_TECHNIQUES
    for (const key of Object.keys(profile.techniquePreferences)) {
      if (!VALID_TECHNIQUES.includes(key)) {
        errors.push(`techniquePreferences contains unknown technique: ${key}`);
      }
    }
  }

  // Cross-validation against authoritative editorial vocabularies.
  // Genre profiles must speak the EditorialPlan vocabulary exactly:
  // shot purposes, scene purposes, beat purposes/techniques, transitions.
  const checkPurpose = (value, where) => {
    if (!VALID_PURPOSES.includes(value)) {
      errors.push(`${where}: purpose "${value}" not in editorial VALID_PURPOSES`);
    }
  };
  if (Array.isArray(profile.scenePurposeValues)) {
    profile.scenePurposeValues.forEach((p, i) => checkPurpose(p, `scenePurposeValues[${i}]`));
  }
  if (Array.isArray(profile.shotTypes)) {
    profile.shotTypes.forEach((s, i) => {
      if (s && typeof s === "object" && "purpose" in s) checkPurpose(s.purpose, `shotTypes[${i}].purpose`);
    });
  }
  if (Array.isArray(profile.narrativeStructures)) {
    profile.narrativeStructures.forEach((ns, i) => {
      const beats = Array.isArray(ns?.beats) ? ns.beats : [];
      beats.forEach((beat, j) => {
        if (beat && typeof beat === "object" && "purpose" in beat) {
          checkPurpose(beat.purpose, `narrativeStructures[${i}].beats[${j}].purpose`);
        }
        for (const field of ["requiredTechniques", "prohibitedTechniques"]) {
          const list = Array.isArray(beat?.[field]) ? beat[field] : [];
          for (const t of list) {
            if (!VALID_TECHNIQUES.includes(t)) {
              errors.push(`narrativeStructures[${i}].beats[${j}].${field}: technique "${t}" not in editorial VALID_TECHNIQUES`);
            }
          }
        }
      });
    });
  }
  const ts = profile.transitionStyle;
  if (ts && typeof ts === "object") {
    const transitionValues = [
      ...(ts.primary ? [ts.primary] : []),
      ...(Array.isArray(ts.secondary) ? ts.secondary : []),
      ...(Array.isArray(ts.avoid) ? ts.avoid : [])
    ];
    for (const t of transitionValues) {
      if (!VALID_TRANSITION_TYPES.includes(t)) {
        errors.push(`transitionStyle: "${t}" not in editorial VALID_TRANSITION_TYPES`);
      }
    }
  }

  // ---- Phase 8 completeness (production-grade bar) ----
  // Thresholds are calibrated to the five authoritative Phase 4 profiles
  // (their minima), so genuine profiles pass and thin stubs fail:
  // shot coverage, beat technique coverage, QA depth, technique stance
  // diversity, creative direction, and Remotion guidance substance.
  const nonEmptyStrings = (v) => Array.isArray(v) && v.filter(x => typeof x === "string" && x.trim().length > 0);
  if (Array.isArray(profile.shotTypes)) {
    if (profile.shotTypes.length < 5) errors.push(`Completeness: shotTypes must contain at least 5 entries (got ${profile.shotTypes.length})`);
    const requiredShots = profile.shotTypes.filter(s => s?.required === true).length;
    if (requiredShots < 3) errors.push(`Completeness: at least 3 shotTypes must be required (got ${requiredShots})`);
    const types = profile.shotTypes.map(s => s?.type);
    if (new Set(types).size !== types.length) errors.push("Completeness: shotTypes types must be unique");
  }
  if (Array.isArray(profile.narrativeStructures)) {
    const beats = profile.narrativeStructures.flatMap(ns => Array.isArray(ns?.beats) ? ns.beats : []);
    if (beats.length < 5) errors.push(`Completeness: narrativeStructures must contain at least 5 beats total (got ${beats.length})`);
    const withTechniques = beats.filter(b => Array.isArray(b?.requiredTechniques) && b.requiredTechniques.length > 0).length;
    if (beats.length > 0 && withTechniques / beats.length < 0.5) {
      errors.push(`Completeness: at least half of beats must declare requiredTechniques (got ${withTechniques}/${beats.length})`);
    }
  }
  if (Array.isArray(profile.genreSpecificQA) && profile.genreSpecificQA.length < 5) {
    errors.push(`Completeness: genreSpecificQA must contain at least 5 checks (got ${profile.genreSpecificQA.length})`);
  }
  if (profile.techniquePreferences && typeof profile.techniquePreferences === "object") {
    const prefs = Object.values(profile.techniquePreferences).map(p => p?.preference);
    const count = (v) => prefs.filter(x => x === v).length;
    if (count("required") + count("preferred") < 3) errors.push("Completeness: at least 3 techniques must be required/preferred");
    if (count("avoid") < 1) errors.push("Completeness: at least 1 technique must be marked avoid (explicit prohibitions are part of the intelligence)");
  }
  const cd = profile.creativeDirection;
  if (!cd || typeof cd !== "object") {
    errors.push("Completeness: creativeDirection section is required for an implemented profile");
  } else {
    if (!nonEmptyStrings(cd.objectives) || cd.objectives.filter(x => typeof x === "string" && x.trim()).length < 2) {
      errors.push("Completeness: creativeDirection.objectives must contain at least 2 non-empty strings");
    }
    if (typeof cd.audience !== "string" || cd.audience.trim().length < 10) errors.push("Completeness: creativeDirection.audience must be a substantive string");
    if (typeof cd.storytellingApproach !== "string" || cd.storytellingApproach.trim().length < 20) errors.push("Completeness: creativeDirection.storytellingApproach must be substantive");
    if (!nonEmptyStrings(cd.visualReferences) || cd.visualReferences.filter(x => typeof x === "string" && x.trim()).length < 2) {
      errors.push("Completeness: creativeDirection.visualReferences must contain at least 2 entries");
    }
    if (!nonEmptyStrings(cd.mistakesToAvoid) || cd.mistakesToAvoid.filter(x => typeof x === "string" && x.trim()).length < 2) {
      errors.push("Completeness: creativeDirection.mistakesToAvoid must contain at least 2 entries");
    }
  }
  const rg = profile.remotionGuidance;
  if (!rg || typeof rg !== "object") {
    errors.push("Completeness: remotionGuidance section is required for an implemented profile");
  } else {
    const keys = ["compositionStructure", "sequenceOrganization", "reusableComponents", "timingStrategy", "typography", "transitions", "animation", "audioIntegration", "responsiveLayout", "renderingConsiderations"];
    const substantive = keys.filter(k => {
      const v = rg[k];
      if (Array.isArray(v)) return v.some(x => typeof x === "string" && x.trim().length >= 10);
      return typeof v === "string" && v.trim().length >= 20;
    });
    if (substantive.length < 8) {
      errors.push(`Completeness: remotionGuidance must have at least 8 substantive keys (got ${substantive.length}: ${substantive.join(", ")})`);
    }
  }
  if (/TODO|Lorem ipsum|placeholder text|\bTBD\b/i.test(JSON.stringify(profile))) {
    errors.push("Completeness: profile contains placeholder markers (TODO/Lorem/TBD) — placeholder content is not production intelligence");
  }

  return { valid: errors.length === 0, errors };
}

/**
 * Loads a single genre profile from disk.
 * @param {string} genreId - Genre ID (e.g., "commercial/product-commercial")
 * @returns {Promise<object>} Parsed genre profile
 */
export async function loadGenreProfile(genreId) {
  // Hardened loader (Phase 4.1): only well-formed, registered taxonomy IDs
  // may be loaded. Path separators beyond the single category/name slash,
  // traversal sequences, absolute paths, and unknown IDs are rejected
  // before any filesystem access. Orphaned files on disk that are not in
  // GENRE_TAXONOMY are never served as registered profiles.
  const match = typeof genreId === "string" ? /^([a-z0-9-]+)\/([a-z0-9-]+)$/.exec(genreId) : null;
  if (!match) {
    const err = new Error(`Invalid genre ID: ${genreId}. Must be '<category>/<name>' with lowercase hyphenated parts and no path separators.`);
    err.code = "GENRE_INVALID_ID";
    err.details = { genreId };
    throw err;
  }
  const [, category, filename] = match;
  if (!VALID_CATEGORIES.has(category)) {
    const err = new Error(`Invalid genre category: ${category}. Valid: ${Array.from(VALID_CATEGORIES).join(", ")}`);
    err.code = "GENRE_INVALID_ID";
    err.details = { genreId, category };
    throw err;
  }
  if (!GENRE_TAXONOMY.some(g => g.id === genreId)) {
    const err = new Error(`Genre profile not found in registry: ${genreId}`);
    err.code = "GENRE_NOT_FOUND";
    err.details = { genreId };
    throw err;
  }
  const profilePath = resolve(join(PROFILES_DIR, category, `${filename}.json`));
  if (!profilePath.startsWith(resolve(PROFILES_DIR) + sep)) {
    const err = new Error(`Genre profile path escapes profiles directory: ${genreId}`);
    err.code = "GENRE_INVALID_ID";
    err.details = { genreId };
    throw err;
  }
  try {
    const content = await readFile(profilePath, "utf8");
    return JSON.parse(content);
  } catch (e) {
    if (e.code === "ENOENT") {
      const err = new Error(`Genre profile not found: ${genreId}`);
      err.code = "GENRE_NOT_FOUND";
      err.details = { genreId, path: profilePath };
      throw err;
    }
    const err = new Error(`Failed to load genre profile ${genreId}: ${e.message}`);
    err.code = "GENRE_LOAD_FAILED";
    err.details = { genreId, path: profilePath, originalError: e.message };
    throw err;
  }
}

/**
 * Loads all genre profiles from disk.
 * @returns {Promise<Map<string, object>>} Map of genreId -> profile
 */
export async function loadAllGenreProfiles() {
  const profiles = new Map();
  const errors = [];

  for (const taxonomyEntry of GENRE_TAXONOMY) {
    try {
      const profile = await loadGenreProfile(taxonomyEntry.id);
      profiles.set(taxonomyEntry.id, profile);
    } catch (e) {
      if (e.code === "GENRE_NOT_FOUND" && taxonomyEntry.phase === 8) {
        // Phase 8 profiles are expected to be missing
        profiles.set(taxonomyEntry.id, null);
      } else {
        errors.push({ genreId: taxonomyEntry.id, error: e.message, code: e.code });
      }
    }
  }

  return { profiles, errors };
}

/**
 * Gets a genre profile by ID, loading it if necessary.
 * @param {string} genreId - Genre ID
 * @param {Map<string, object>} [cache] - Optional cache of loaded profiles
 * @returns {Promise<object|null>} Genre profile or null if not implemented (Phase 8)
 */
export async function getGenreProfile(genreId, cache = null) {
  if (cache && cache.has(genreId)) {
    return cache.get(genreId);
  }
  return loadGenreProfile(genreId);
}

/**
 * Lists all genres with their implementation status.
 * @returns {Promise<Array<{id: string, displayName: string, categoryId: string, phase: number, implemented: boolean}>>}
 */
export async function listGenres() {
  const { profiles } = await loadAllGenreProfiles();
  return GENRE_TAXONOMY.map(entry => {
    const profile = profiles.get(entry.id);
    // Implemented = exists AND passes full completeness validation
    // (schema + vocabulary + Phase 8 completeness), not merely present.
    const implemented = profile !== null && profile !== undefined
      ? validateGenreProfile(profile).valid
      : false;
    return {
      id: entry.id,
      displayName: entry.displayName,
      categoryId: entry.categoryId,
      phase: entry.phase,
      implemented
    };
  });
}

/**
 * Gets all genres in a specific category.
 * @param {string} categoryId - Category ID
 * @returns {Promise<Array<{id: string, displayName: string, phase: number, implemented: boolean}>>}
 */
export async function getGenresByCategory(categoryId) {
  const all = await listGenres();
  return all.filter(g => g.categoryId === categoryId);
}

/**
 * Validates that all 35 genre profiles exist and are valid (for Phase 4, only 5 need to exist).
 * @param {boolean} strict - If true, all 35 must exist and validate. If false, only Phase 4 profiles required.
 * @returns {Promise<{valid: boolean, results: Array<{genreId: string, valid: boolean, errors: string[]}>, summary: {total: number, valid: number, missing: number, phase4Valid: number, phase4Required: number}>>}
 */
export async function validateAllGenres(strict = false) {
  const { profiles, errors: loadErrors } = await loadAllGenreProfiles();
  const results = [];
  let validCount = 0;
  let missingCount = 0;
  let phase4Valid = 0;
  let phase4Required = 0;

  for (const taxonomyEntry of GENRE_TAXONOMY) {
    const profile = profiles.get(taxonomyEntry.id);
    const isPhase4 = taxonomyEntry.phase === 4;

    if (isPhase4) phase4Required++;

    if (!profile) {
      results.push({
        genreId: taxonomyEntry.id,
        valid: false,
        errors: ["Profile not found (expected for Phase 8)"]
      });
      missingCount++;
      continue;
    }

    const validation = validateGenreProfile(profile);
    results.push({
      genreId: taxonomyEntry.id,
      valid: validation.valid,
      errors: validation.errors
    });

    if (validation.valid) {
      validCount++;
      if (isPhase4) phase4Valid++;
    }
  }

  const total = GENRE_TAXONOMY.length;
  const phase4Pass = phase4Valid === phase4Required;
  const allPass = strict ? (validCount === total) : phase4Pass;

  return {
    valid: allPass,
    results,
    summary: {
      total,
      valid: validCount,
      missing: missingCount,
      phase4Valid,
      phase4Required
    }
  };
}

/**
 * Gets the narrative structure definitions for a genre.
 * @param {string} genreId - Genre ID
 * @returns {Promise<Array<object>>} Narrative structures with beats
 */
export async function getNarrativeStructures(genreId) {
  const profile = await getGenreProfile(genreId);
  if (!profile) {
    throw new Error(`Genre profile not implemented: ${genreId}`);
  }
  return profile.narrativeStructures;
}

/**
 * Gets the technique preferences for a genre.
 * @param {string} genreId - Genre ID
 * @returns {Promise<object>} Technique preferences map
 */
export async function getTechniquePreferences(genreId) {
  const profile = await getGenreProfile(genreId);
  if (!profile) {
    throw new Error(`Genre profile not implemented: ${genreId}`);
  }
  return profile.techniquePreferences;
}

/**
 * Gets the shot type requirements for a genre.
 * @param {string} genreId - Genre ID
 * @returns {Promise<Array<object>>} Shot types array
 */
export async function getShotTypes(genreId) {
  const profile = await getGenreProfile(genreId);
  if (!profile) {
    throw new Error(`Genre profile not implemented: ${genreId}`);
  }
  return profile.shotTypes;
}

/**
 * Gets the pacing/rhythm configuration for a genre.
 * @param {string} genreId - Genre ID
 * @returns {Promise<object>} Pacing configuration
 */
export async function getPacingConfig(genreId) {
  const profile = await getGenreProfile(genreId);
  if (!profile) {
    throw new Error(`Genre profile not implemented: ${genreId}`);
  }
  return {
    averageSceneSeconds: profile.averageSceneSeconds,
    maximumSceneSeconds: profile.maximumSceneSeconds,
    cutDensityRange: profile.cutDensityRange,
    rhythmProfile: profile.rhythmProfile,
    transitionStyle: profile.transitionStyle
  };
}

/**
 * Gets the audio/sound design configuration for a genre.
 * @param {string} genreId - Genre ID
 * @returns {Promise<object>} Audio configuration
 */
export async function getAudioConfig(genreId) {
  const profile = await getGenreProfile(genreId);
  if (!profile) {
    throw new Error(`Genre profile not implemented: ${genreId}`);
  }
  return {
    musicRole: profile.musicRole,
    energyCurveShape: profile.energyCurveShape,
    sfxDensity: profile.sfxDensity,
    silenceWindows: profile.silenceWindows,
    duckingRules: profile.duckingRules
  };
}

/**
 * Gets the motion/visual continuity configuration for a genre.
 * @param {string} genreId - Genre ID
 * @returns {Promise<object>} Motion configuration
 */
export async function getMotionConfig(genreId) {
  const profile = await getGenreProfile(genreId);
  if (!profile) {
    throw new Error(`Genre profile not implemented: ${genreId}`);
  }
  return {
    motionIdentityRef: profile.motionIdentityRef,
    kineticTypographyRules: profile.kineticTypographyRules,
    titleStyle: profile.titleStyle,
    lowerThirdStyle: profile.lowerThirdStyle,
    colorContinuity: profile.colorContinuity
  };
}

/**
 * Gets the QA requirements for a genre.
 * @param {string} genreId - Genre ID
 * @returns {Promise<Array<object>>} QA checks array
 */
export async function getQARequirements(genreId) {
  const profile = await getGenreProfile(genreId);
  if (!profile) {
    throw new Error(`Genre profile not implemented: ${genreId}`);
  }
  return profile.genreSpecificQA;
}

/**
 * Gets the delivery/platform configuration for a genre.
 * @param {string} genreId - Genre ID
 * @returns {Promise<object>} Delivery configuration
 */
export async function getDeliveryConfig(genreId) {
  const profile = await getGenreProfile(genreId);
  if (!profile) {
    throw new Error(`Genre profile not implemented: ${genreId}`);
  }
  return {
    deliveryAspects: profile.deliveryAspects,
    platformOverrides: profile.platformOverrides,
    platformNorms: profile.platformNorms
  };
}

/**
 * Checks if a genre is implemented (Phase 4) or planned (Phase 8).
 * @param {string} genreId - Genre ID
 * @returns {Promise<boolean>}
 */
export async function isGenreImplemented(genreId) {
  const taxonomyEntry = GENRE_TAXONOMY.find(g => g.id === genreId);
  if (!taxonomyEntry) return false;
  try {
    const profile = await getGenreProfile(genreId);
    return validateGenreProfile(profile).valid;
  } catch {
    return false;
  }
}

/**
 * Selects the best narrative structure for a genre profile and duration.
 * Synchronous core shared by the enhancer and editorial assembly
 * (scripts/editorial/intelligence.mjs), so genre decisions are made once.
 * @param {object} profile - Validated genre profile
 * @param {number} durationSeconds - Target video duration
 * @param {number} [frameRate=30] - Timeline frame rate for beat frame bounds
 * @returns {{structureId: string, beats: Array<object>, originalWeight: number}}
 */
export function selectNarrativeStructureForProfile(profile, durationSeconds, frameRate = 30) {
  let bestStructure = profile.narrativeStructures[0];
  let bestScore = -1;

  for (const structure of profile.narrativeStructures) {
    const totalMin = structure.beats.reduce((sum, b) => sum + b.minSeconds, 0);
    const totalMax = structure.beats.reduce((sum, b) => sum + b.maxSeconds, 0);

    let fitScore = 0;
    if (durationSeconds >= totalMin && durationSeconds <= totalMax) {
      fitScore = 1.0;
    } else if (durationSeconds < totalMin) {
      fitScore = durationSeconds / totalMin;
    } else {
      fitScore = totalMax / durationSeconds;
    }

    const score = fitScore * structure.weight;
    if (score > bestScore) {
      bestScore = score;
      bestStructure = structure;
    }
  }

  const totalTargetShare = bestStructure.beats.reduce((sum, b) => sum + b.targetShare, 0);
  const scaledBeats = bestStructure.beats.map(beat => ({
    ...beat,
    targetSeconds: Math.round((beat.targetShare / totalTargetShare) * durationSeconds),
    minFrames: Math.ceil(beat.minSeconds * frameRate),
    maxFrames: Math.ceil(beat.maxSeconds * frameRate)
  }));

  return {
    structureId: bestStructure.structureId,
    beats: scaledBeats,
    originalWeight: bestStructure.weight
  };
}

/**
 * Creates a genre-aware editorial plan enhancer.
 * Used by `genre recommend` for post-hoc analysis; editorial assembly uses
 * selectNarrativeStructureForProfile + profile fields directly.
 * @param {string} genreId - Genre ID
 * @returns {Promise<object>} Enhancement functions and data
 */
export async function createGenreEnhancer(genreId) {
  const profile = await getGenreProfile(genreId);
  if (!profile) {
    throw new Error(`Genre profile not implemented: ${genreId}`);
  }

  return {
    genreId,
    profile,
    /**
     * Selects the best narrative structure for a given duration.
     * @param {number} durationSeconds - Target video duration
     * @param {number} [frameRate=30] - Timeline frame rate for beat frame bounds
     * @returns {object} Selected structure with scaled beats
     */
    selectNarrativeStructure(durationSeconds, frameRate = 30) {
      return selectNarrativeStructureForProfile(profile, durationSeconds, frameRate);
    },

    /**
     * Gets technique preference for a specific technique.
     * @param {string} techniqueId - Technique ID
     * @returns {object|null} Preference object or null if not found
     */
    getTechniquePreference(techniqueId) {
      return profile.techniquePreferences[techniqueId] || null;
    },

    /**
     * Checks if a shot type is required for this genre.
     * @param {string} shotType - Shot type identifier
     * @returns {boolean}
     */
    isShotRequired(shotType) {
      const shot = profile.shotTypes.find(s => s.type === shotType);
      return shot?.required === true;
    },

    /**
     * Gets duration guidance for a shot type.
     * @param {string} shotType - Shot type identifier
     * @param {number} frameRate - Frame rate for frame calculations
     * @returns {object|null} Duration guidance in frames
     */
    getShotDurationGuidance(shotType, frameRate = 30) {
      const shot = profile.shotTypes.find(s => s.type === shotType);
      if (!shot) return null;
      return {
        minFrames: shot.durationGuidance.minFrames,
        maxFrames: shot.durationGuidance.maxFrames,
        optimalFrames: shot.durationGuidance.optimalFrames,
        minSeconds: shot.durationGuidance.minFrames / frameRate,
        maxSeconds: shot.durationGuidance.maxFrames / frameRate,
        optimalSeconds: shot.durationGuidance.optimalFrames / frameRate
      };
    },

    /**
     * Gets the primary transition style for this genre.
     * @returns {string}
     */
    getPrimaryTransition() {
      return profile.transitionStyle.primary;
    },

    /**
     * Gets the rhythm profile type for this genre.
     * @returns {string}
     */
    getRhythmType() {
      return profile.rhythmProfile.type;
    },

    /**
     * Gets the beat sync preference for this genre.
     * @returns {string}
     */
    getBeatSyncPreference() {
      return profile.rhythmProfile.beatSyncPreference;
    },

    /**
     * Gets anti-beat moments (where cuts should avoid beats).
     * @returns {Array<object>}
     */
    getAntiBeatMoments() {
      return profile.rhythmProfile.antiBeatMoments;
    },

    /**
     * Gets the motion identity reference for this genre.
     * @returns {string}
     */
    getMotionIdentityRef() {
      return profile.motionIdentityRef;
    },

    /**
     * Gets the kinetic typography rules for this genre.
     * @returns {object}
     */
    getKineticTypographyRules() {
      return profile.kineticTypographyRules;
    },

    /**
     * Gets the required source assets for this genre.
     * @returns {Array<object>}
     */
    getRequiredSourceAssets() {
      return profile.requiredSourceAssets;
    },

    /**
     * Gets genre-specific QA checks.
     * @returns {Array<object>}
     */
    getQAChecks() {
      return profile.genreSpecificQA;
    }
  };
}