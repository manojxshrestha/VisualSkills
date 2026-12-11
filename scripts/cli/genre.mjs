/**
 * Genre CLI — Command handlers for genre intelligence operations.
 *
 * @module scripts/cli/genre
 */

import { readJSON, writeJSON, resolveProjectRoot, resolveConfigPath } from "./utils/paths.mjs";
import { resolve, join, isAbsolute } from "node:path";
import { exitError, exitSuccess, ERROR_CODES, createError } from "./utils/errors.mjs";
import {
  GENRE_TAXONOMY,
  VALID_CATEGORIES,
  VALID_PHASES,
  loadGenreSchema,
  validateGenreProfile,
  loadGenreProfile,
  loadAllGenreProfiles,
  getGenreProfile,
  listGenres,
  getGenresByCategory,
  validateAllGenres,
  getNarrativeStructures,
  getTechniquePreferences,
  getShotTypes,
  getPacingConfig,
  getAudioConfig,
  getMotionConfig,
  getQARequirements,
  getDeliveryConfig,
  isGenreImplemented,
  createGenreEnhancer
} from "../genre/registry.mjs";

/**
 * Handles the genre list subcommand.
 * @param {object} globalFlags - Parsed global flags
 * @param {string[]} subcommandArgs - Remaining args
 * @returns {Promise<object>} Result object
 */
export async function handleGenreList(globalFlags, subcommandArgs) {
  const flags = parseGenreListFlags(subcommandArgs);

  if (flags.help) {
    return { help: "genre list" };
  }

  const genres = await listGenres();

  // Filter by category if specified
  let filtered = genres;
  if (flags.category) {
    if (!VALID_CATEGORIES.has(flags.category)) {
      throw createError(ERROR_CODES.INVALID_ARGUMENT, `Invalid category: ${flags.category}. Valid: ${Array.from(VALID_CATEGORIES).join(", ")}`);
    }
    filtered = genres.filter(g => g.categoryId === flags.category);
  }

  // Filter by phase if specified
  if (flags.phase) {
    const phaseNum = parseInt(flags.phase, 10);
    if (!VALID_PHASES.has(phaseNum)) {
      throw createError(ERROR_CODES.INVALID_ARGUMENT, `Invalid phase: ${phaseNum}. Valid: ${Array.from(VALID_PHASES).join(", ")}`);
    }
    filtered = filtered.filter(g => g.phase === phaseNum);
  }

  // Filter by implementation status
  if (flags.implemented !== undefined) {
    filtered = filtered.filter(g => g.implemented === flags.implemented);
  }

  return {
    success: true,
    action: "genre list",
    count: filtered.length,
    genres: filtered.map(g => ({
      id: g.id,
      displayName: g.displayName,
      categoryId: g.categoryId,
      phase: g.phase,
      implemented: g.implemented
    }))
  };
}

/**
 * Parses flags for genre list subcommand.
 * @param {string[]} args - Subcommand args
 * @returns {object} Parsed flags
 */
function parseGenreListFlags(args) {
  const flags = {};
  let i = 0;
  while (i < args.length) {
    const arg = args[i];
    if (arg.startsWith("--category")) {
      const value = arg.includes("=") ? arg.split("=")[1] : args[i + 1];
      if (!value || value.startsWith("-")) {
        throw createError(ERROR_CODES.MISSING_REQUIRED, "--category requires a value");
      }
      flags.category = value;
      i += arg.includes("=") ? 1 : 2;
    } else if (arg.startsWith("--phase")) {
      const value = arg.includes("=") ? arg.split("=")[1] : args[i + 1];
      if (!value || value.startsWith("-")) {
        throw createError(ERROR_CODES.MISSING_REQUIRED, "--phase requires a value");
      }
      flags.phase = value;
      i += arg.includes("=") ? 1 : 2;
    } else if (arg.startsWith("--implemented")) {
      const value = arg.includes("=") ? arg.split("=")[1] : args[i + 1];
      if (value === undefined || value === "true") {
        flags.implemented = true;
      } else if (value === "false") {
        flags.implemented = false;
      } else {
        flags.implemented = true; // flag present without value = true
        i--; // don't consume next arg
      }
      i += arg.includes("=") ? 1 : (value === undefined ? 1 : 2);
    } else if (arg === "--help" || arg === "-h") {
      flags.help = true;
      i++;
    } else if (arg.startsWith("--")) {
      throw createError(ERROR_CODES.UNKNOWN_FLAG, `Unknown flag: ${arg}`);
    } else {
      throw createError(ERROR_CODES.INVALID_ARGUMENT, `Unexpected positional argument: ${arg}`);
    }
  }
  return flags;
}

/**
 * Handles the genre show subcommand.
 * @param {object} globalFlags - Parsed global flags
 * @param {string[]} subcommandArgs - Remaining args
 * @returns {Promise<object>} Result object
 */
export async function handleGenreShow(globalFlags, subcommandArgs) {
  const flags = parseGenreShowFlags(subcommandArgs);

  if (flags.help) {
    return { help: "genre show" };
  }

  if (!flags.genreId) {
    throw createError(ERROR_CODES.MISSING_REQUIRED, "--genre-id is required");
  }

  const profile = await getGenreProfile(flags.genreId);
  if (!profile) {
    throw createError(ERROR_CODES.ARTIFACT_NOT_FOUND, `Genre profile not implemented: ${flags.genreId}`);
  }

  // Optionally include only specific sections
  let result = { ...profile };
  if (flags.sections && flags.sections.length > 0) {
    result = {};
    for (const section of flags.sections) {
      if (section in profile) {
        result[section] = profile[section];
      }
    }
  }

  return {
    success: true,
    action: "genre show",
    genreId: flags.genreId,
    profile: result
  };
}

/**
 * Parses flags for genre show subcommand.
 * @param {string[]} args - Subcommand args
 * @returns {object} Parsed flags
 */
function parseGenreShowFlags(args) {
  const flags = { sections: [] };
  let i = 0;
  while (i < args.length) {
    const arg = args[i];
    if (arg.startsWith("--genre-id")) {
      const value = arg.includes("=") ? arg.split("=")[1] : args[i + 1];
      if (!value || value.startsWith("-")) {
        throw createError(ERROR_CODES.MISSING_REQUIRED, "--genre-id requires a value");
      }
      flags.genreId = value;
      i += arg.includes("=") ? 1 : 2;
    } else if (arg.startsWith("--section")) {
      const value = arg.includes("=") ? arg.split("=")[1] : args[i + 1];
      if (!value || value.startsWith("-")) {
        throw createError(ERROR_CODES.MISSING_REQUIRED, "--section requires a value");
      }
      flags.sections.push(value);
      i += arg.includes("=") ? 1 : 2;
    } else if (arg === "--help" || arg === "-h") {
      flags.help = true;
      i++;
    } else if (arg.startsWith("--")) {
      throw createError(ERROR_CODES.UNKNOWN_FLAG, `Unknown flag: ${arg}`);
    } else {
      throw createError(ERROR_CODES.INVALID_ARGUMENT, `Unexpected positional argument: ${arg}`);
    }
  }
  return flags;
}

/**
 * Handles the genre validate subcommand.
 * @param {object} globalFlags - Parsed global flags
 * @param {string[]} subcommandArgs - Remaining args
 * @returns {Promise<object>} Result object
 */
export async function handleGenreValidate(globalFlags, subcommandArgs) {
  const flags = parseGenreValidateFlags(subcommandArgs);

  if (flags.help) {
    return { help: "genre validate" };
  }

  const strict = flags.strict === true;
  const result = await validateAllGenres(strict);

  const output = {
    success: true,
    action: "genre validate",
    strict,
    valid: result.valid,
    summary: result.summary,
    results: result.results
  };

  if (!result.valid) {
    // Don't throw, just return valid: false in output
    return output;
  }

  return output;
}

/**
 * Parses flags for genre validate subcommand.
 * @param {string[]} args - Subcommand args
 * @returns {object} Parsed flags
 */
function parseGenreValidateFlags(args) {
  const flags = {};
  let i = 0;
  while (i < args.length) {
    const arg = args[i];
    if (arg === "--strict") {
      flags.strict = true;
      i++;
    } else if (arg === "--help" || arg === "-h") {
      flags.help = true;
      i++;
    } else if (arg.startsWith("--")) {
      throw createError(ERROR_CODES.UNKNOWN_FLAG, `Unknown flag: ${arg}`);
    } else {
      throw createError(ERROR_CODES.INVALID_ARGUMENT, `Unexpected positional argument: ${arg}`);
    }
  }
  return flags;
}

/**
 * Handles the genre resolve subcommand — validates a genre against a production project.
 * @param {object} globalFlags - Parsed global flags
 * @param {string[]} subcommandArgs - Remaining args
 * @returns {Promise<object>} Result object
 */
export async function handleGenreResolve(globalFlags, subcommandArgs) {
  const flags = parseGenreResolveFlags(subcommandArgs);

  if (flags.help) {
    return { help: "genre resolve" };
  }

  if (!flags.genreId) {
    throw createError(ERROR_CODES.MISSING_REQUIRED, "--genre-id is required");
  }
  if (!flags.briefPath) {
    throw createError(ERROR_CODES.MISSING_REQUIRED, "--brief-path is required");
  }

  const config = await readJSON(resolveConfigPath(globalFlags.config, resolveProjectRoot(globalFlags.projectRoot, {})));
  const projectRoot = resolveProjectRoot(globalFlags.projectRoot, config);

  // Resolve paths
  const briefPath = isAbsolute(flags.briefPath) ? resolve(flags.briefPath) : join(projectRoot, flags.briefPath);

  // Validate containment
  const { validateContainment } = await import("./utils/paths.mjs");
  validateContainment(projectRoot, briefPath);

  // Load + validate the brief with the production IntakeBrief validator.
  // Invalid briefs are rejected with the validator's coded error — resolve
  // never guesses at fields a real brief does not have.
  const brief = await readJSON(briefPath);
  const { validateBrief } = await import("./brief.mjs");
  validateBrief(brief, briefPath);

  const { adaptIntakeBrief, resolveDurationSeconds } = await import("../editorial/brief-adapter.mjs");
  let adapted;
  try {
    adapted = adaptIntakeBrief(brief);
  } catch (e) {
    throw createError(ERROR_CODES.INVALID_ARGUMENT, e.message, e.details);
  }

  // Load genre profile (hardened taxonomy-gated loader throws on unknown).
  const profile = await getGenreProfile(flags.genreId);

  const validationErrors = [];
  const warnings = [];

  // Aspect: brief deliverable/production aspect must be a genre delivery aspect.
  if (!profile.deliveryAspects.includes(adapted.aspect)) {
    validationErrors.push(
      `Brief aspect "${adapted.aspect}" not in genre ${flags.genreId} deliveryAspects: ${profile.deliveryAspects.join(", ")}`
    );
  }

  // Duration: explicit --duration-seconds wins, else brief-stated duration.
  // When neither exists this is recorded as a warning, not silently matched.
  const durationExpectations = profile.platformNorms?.durationExpectations || {};
  let durationSeconds = null;
  if (typeof flags.durationSeconds === "number") {
    durationSeconds = flags.durationSeconds;
  } else if (adapted.durationSeconds) {
    durationSeconds = adapted.durationSeconds;
  }
  if (durationSeconds !== null) {
    if (typeof durationExpectations.minSeconds === "number" && durationSeconds < durationExpectations.minSeconds) {
      validationErrors.push(`Duration ${durationSeconds}s below genre minimum ${durationExpectations.minSeconds}s`);
    }
    if (typeof durationExpectations.maxSeconds === "number" && durationSeconds > durationExpectations.maxSeconds) {
      validationErrors.push(`Duration ${durationSeconds}s above genre maximum ${durationExpectations.maxSeconds}s`);
    }
  } else {
    warnings.push("No duration stated (pass --duration-seconds or set production.requestedDurationSeconds with durationStated:true); duration compatibility not evaluated");
  }

  // Style/tone: brief styleHints should intersect the genre's declared
  // tone/visual vocabulary. Advisory only — vocabularies differ in kind.
  const genreVocab = new Set([
    ...(profile.toneValues || []),
    ...(profile.visualStyles || [])
  ].map(v => String(v).toLowerCase()));
  const styleHints = adapted.styleHints || [];
  if (styleHints.length > 0 && !styleHints.some(h => genreVocab.has(String(h).toLowerCase()))) {
    warnings.push(
      `Brief styleHints [${styleHints.join(", ")}] do not intersect genre tone/visual vocabulary; ` +
      `review creative fit (genre toneValues: ${(profile.toneValues || []).join(", ")})`
    );
  }

  const matched = validationErrors.length === 0;

  return {
    success: true,
    action: "genre resolve",
    advisory: true,
    readiness: "not-evaluated",
    genreId: flags.genreId,
    matched,
    validationErrors,
    warnings,
    durationSeconds,
    aspect: adapted.aspect,
    genreConstraints: {
      minDurationSeconds: durationExpectations.minSeconds ?? null,
      maxDurationSeconds: durationExpectations.maxSeconds ?? null,
      requiredAspectRatios: profile.deliveryAspects,
      toneValues: profile.toneValues
    }
  };
}

/**
 * Parses flags for genre resolve subcommand.
 * @param {string[]} args - Subcommand args
 * @returns {object} Parsed flags
 */
function parseGenreResolveFlags(args) {
  const flags = {};
  let i = 0;
  while (i < args.length) {
    const arg = args[i];
    if (arg.startsWith("--genre-id")) {
      const value = arg.includes("=") ? arg.split("=")[1] : args[i + 1];
      if (!value || value.startsWith("-")) {
        throw createError(ERROR_CODES.MISSING_REQUIRED, "--genre-id requires a value");
      }
      flags.genreId = value;
      i += arg.includes("=") ? 1 : 2;
    } else if (arg.startsWith("--brief-path")) {
      const value = arg.includes("=") ? arg.split("=")[1] : args[i + 1];
      if (!value || value.startsWith("-")) {
        throw createError(ERROR_CODES.MISSING_REQUIRED, "--brief-path requires a value");
      }
      flags.briefPath = value;
      i += arg.includes("=") ? 1 : 2;
    } else if (arg.startsWith("--duration-seconds")) {
      const value = arg.includes("=") ? arg.split("=")[1] : args[i + 1];
      if (!value || value.startsWith("-")) {
        throw createError(ERROR_CODES.MISSING_REQUIRED, "--duration-seconds requires a value");
      }
      const parsed = Number(value);
      if (!Number.isFinite(parsed) || parsed <= 0) {
        throw createError(ERROR_CODES.INVALID_ARGUMENT, `--duration-seconds must be a positive number, got: ${value}`);
      }
      flags.durationSeconds = parsed;
      i += arg.includes("=") ? 1 : 2;
    } else if (arg === "--help" || arg === "-h") {
      flags.help = true;
      i++;
    } else if (arg.startsWith("--")) {
      throw createError(ERROR_CODES.UNKNOWN_FLAG, `Unknown flag: ${arg}`);
    } else {
      throw createError(ERROR_CODES.INVALID_ARGUMENT, `Unexpected positional argument: ${arg}`);
    }
  }
  return flags;
}

/**
 * Handles the genre recommend subcommand — produces genre-specific recommendations for an EditorialPlan.
 * @param {object} globalFlags - Parsed global flags
 * @param {string[]} subcommandArgs - Remaining args
 * @returns {Promise<object>} Result object
 */
export async function handleGenreRecommend(globalFlags, subcommandArgs) {
  const flags = parseGenreRecommendFlags(subcommandArgs);

  if (flags.help) {
    return { help: "genre recommend" };
  }

  if (!flags.genreId) {
    throw createError(ERROR_CODES.MISSING_REQUIRED, "--genre-id is required");
  }
  if (!flags.planPath) {
    throw createError(ERROR_CODES.MISSING_REQUIRED, "--plan-path is required");
  }

  const config = await readJSON(resolveConfigPath(globalFlags.config, resolveProjectRoot(globalFlags.projectRoot, {})));
  const projectRoot = resolveProjectRoot(globalFlags.projectRoot, config);

  // Resolve paths
  const planPath = isAbsolute(flags.planPath) ? resolve(flags.planPath) : join(projectRoot, flags.planPath);

  // Validate containment
  const { validateContainment } = await import("./utils/paths.mjs");
  validateContainment(projectRoot, planPath);

  // Load editorial plan and validate it fully (not just the version
  // string): recommendations against a structurally invalid plan would
  // be fabricated guidance.
  const plan = await readJSON(planPath);
  const { validateEditorialPlan } = await import("../editorial/validate-editorial.mjs");
  const planValidation = validateEditorialPlan(plan, planPath);
  if (!planValidation.valid) {
    throw createError(
      ERROR_CODES.INVALID_ARGUMENT,
      `EditorialPlan at ${planPath} is invalid: ${planValidation.errors.join("; ")}`,
      { errors: planValidation.errors }
    );
  }

  // Load genre profile (hardened taxonomy-gated loader throws on unknown).
  const profile = await getGenreProfile(flags.genreId);

  // Create genre enhancer
  const enhancer = await createGenreEnhancer(flags.genreId);

  // Generate recommendations
  const frameRate = plan.timeline?.frameRate || 30;
  const recommendations = {
    narrativeStructure: enhancer.selectNarrativeStructure(plan.timeline?.totalFrames / frameRate, frameRate),
    pacing: {
      averageSceneSeconds: profile.averageSceneSeconds,
      maximumSceneSeconds: profile.maximumSceneSeconds,
      cutDensityRange: profile.cutDensityRange,
      rhythmProfile: profile.rhythmProfile,
      suggestions: []
    },
    transitions: {
      primary: profile.transitionStyle.primary,
      secondary: profile.transitionStyle.secondary,
      avoid: profile.transitionStyle.avoid,
      suggestions: []
    },
    techniques: {},
    shots: {
      required: profile.shotTypes.filter(s => s.required).map(s => s.type),
      recommended: profile.shotTypes.filter(s => !s.required).map(s => s.type),
      coverageRules: profile.coverageRules,
      suggestions: []
    },
    audio: {
      musicRole: profile.musicRole,
      energyCurveShape: profile.energyCurveShape,
      sfxDensity: profile.sfxDensity,
      silenceWindows: profile.silenceWindows,
      duckingRules: profile.duckingRules,
      suggestions: []
    },
    motion: {
      motionIdentityRef: profile.motionIdentityRef,
      kineticTypographyRules: profile.kineticTypographyRules,
      titleStyle: profile.titleStyle,
      lowerThirdStyle: profile.lowerThirdStyle,
      colorContinuity: profile.colorContinuity,
      suggestions: []
    },
    qa: {
      checks: profile.genreSpecificQA,
      suggestions: []
    },
    delivery: {
      deliveryAspects: profile.deliveryAspects,
      platformOverrides: profile.platformOverrides,
      suggestions: []
    }
  };

  // Analyze current plan against genre recommendations
  const analysis = analyzePlanAgainstGenre(plan, profile, enhancer);
  recommendations.pacing.suggestions = analysis.pacingSuggestions;
  recommendations.transitions.suggestions = analysis.transitionSuggestions;
  recommendations.techniques = analysis.techniqueAnalysis;
  recommendations.shots.suggestions = analysis.shotSuggestions;
  recommendations.audio.suggestions = analysis.audioSuggestions;
  recommendations.motion.suggestions = analysis.motionSuggestions;
  recommendations.qa.suggestions = analysis.qaSuggestions;
  recommendations.delivery.suggestions = analysis.deliverySuggestions;

  return {
    success: true,
    action: "genre recommend",
    advisory: true,
    readiness: "not-evaluated",
    genreId: flags.genreId,
    planPath,
    recommendations
  };
}

/**
 * Analyzes an editorial plan against genre recommendations.
 * @param {object} plan - EditorialPlan
 * @param {object} profile - Genre profile
 * @param {object} enhancer - Genre enhancer
 * @returns {object} Analysis with suggestions
 */
function analyzePlanAgainstGenre(plan, profile, enhancer) {
  const suggestions = {
    pacingSuggestions: [],
    transitionSuggestions: [],
    techniqueAnalysis: {},
    shotSuggestions: [],
    audioSuggestions: [],
    motionSuggestions: [],
    qaSuggestions: [],
    deliverySuggestions: []
  };

  // Analyze techniques used in plan vs genre preferences
  const usedTechniques = new Map();
  for (const shot of plan.shots || []) {
    if (shot.techniqueId) {
      usedTechniques.set(shot.techniqueId, (usedTechniques.get(shot.techniqueId) || 0) + 1);
    }
  }

  for (const [techId, pref] of Object.entries(profile.techniquePreferences)) {
    const count = usedTechniques.get(techId) || 0;
    let status = "unused";
    if (count > 0) {
      if (pref.preference === "required" || pref.preference === "preferred") status = "aligned";
      else if (pref.preference === "avoid") status = "discouraged";
      else status = "neutral";
    } else if (pref.preference === "required") {
      status = "missing-required";
    }
    suggestions.techniqueAnalysis[techId] = {
      preference: pref.preference,
      count,
      status,
      useWhen: pref.useWhen,
      avoidWhen: pref.avoidWhen
    };
  }

  // Pacing analysis
  if (plan.shots && plan.shots.length > 0) {
    const totalFrames = plan.shots.reduce((sum, s) => sum + (s.durationFrames || 0), 0);
    const frameRate = plan.timeline?.frameRate || 30;
    const totalSeconds = totalFrames / frameRate;
    const cutsPerMinute = (plan.shots.length / totalSeconds) * 60;

    if (cutsPerMinute < profile.cutDensityRange.minCutsPerMinute) {
      suggestions.pacingSuggestions.push(`Cut density (${cutsPerMinute.toFixed(1)}/min) below genre minimum (${profile.cutDensityRange.minCutsPerMinute}/min)`);
    } else if (cutsPerMinute > profile.cutDensityRange.maxCutsPerMinute) {
      suggestions.pacingSuggestions.push(`Cut density (${cutsPerMinute.toFixed(1)}/min) above genre maximum (${profile.cutDensityRange.maxCutsPerMinute}/min)`);
    }

    const avgSceneSeconds = totalSeconds / plan.shots.length;
    if (avgSceneSeconds > profile.maximumSceneSeconds) {
      suggestions.pacingSuggestions.push(`Average scene duration (${avgSceneSeconds.toFixed(1)}s) exceeds genre maximum (${profile.maximumSceneSeconds}s)`);
    }
  }

  // Transition analysis
  const usedTransitions = new Set();
  for (const shot of plan.shots || []) {
    if (shot.transitionIn?.type) {
      usedTransitions.add(shot.transitionIn.type);
    }
  }
  for (const trans of usedTransitions) {
    if (profile.transitionStyle.avoid.includes(trans)) {
      suggestions.transitionSuggestions.push(`Transition "${trans}" is in genre avoid list`);
    } else if (![profile.transitionStyle.primary, ...profile.transitionStyle.secondary].includes(trans)) {
      suggestions.transitionSuggestions.push(`Transition "${trans}" not in genre preferred list (primary: ${profile.transitionStyle.primary})`);
    }
  }

  // Shot coverage analysis
  const shotPurposes = new Set();
  for (const shot of plan.shots || []) {
    if (shot.purpose) shotPurposes.add(shot.purpose);
  }
  for (const shotType of profile.shotTypes) {
    if (shotType.required && !shotPurposes.has(shotType.purpose)) {
      suggestions.shotSuggestions.push(`Required shot purpose "${shotType.purpose}" (${shotType.type}) not found in plan`);
    }
  }

  // Audio analysis
  if (plan.shots) {
    const hasMusicRelation = plan.shots.some(s => s.musicRelation);
    if (profile.musicRole !== "sparse-or-none" && !hasMusicRelation) {
      suggestions.audioSuggestions.push(`Genre expects music role "${profile.musicRole}" but no musicRelation anchors found in shots`);
    }
  }

  // Motion analysis
  if (profile.kineticTypographyRules.enabled) {
    const hasKineticText = plan.shots?.some(s =>
      s.motionGraphics?.some(m => m.kind === "title-card" || m.kind === "lower-third")
    );
    if (!hasKineticText) {
      suggestions.motionSuggestions.push(`Genre enables kinetic typography but no title/lower-third motion graphics found`);
    }
  }

  // QA suggestions
  for (const qa of profile.genreSpecificQA) {
    suggestions.qaSuggestions.push(`QA Check: ${qa.checkId} - ${qa.description} [${qa.severity}]`);
  }

  // Delivery suggestions
  if (plan.timeline?.aspect && !profile.deliveryAspects.includes(plan.timeline.aspect)) {
    suggestions.deliverySuggestions.push(`Plan aspect ratio "${plan.timeline.aspect}" not in genre delivery aspects: ${profile.deliveryAspects.join(", ")}`);
  }

  return suggestions;
}

/**
 * Parses flags for genre recommend subcommand.
 * @param {string[]} args - Subcommand args
 * @returns {object} Parsed flags
 */
function parseGenreRecommendFlags(args) {
  const flags = {};
  let i = 0;
  while (i < args.length) {
    const arg = args[i];
    if (arg.startsWith("--genre-id")) {
      const value = arg.includes("=") ? arg.split("=")[1] : args[i + 1];
      if (!value || value.startsWith("-")) {
        throw createError(ERROR_CODES.MISSING_REQUIRED, "--genre-id requires a value");
      }
      flags.genreId = value;
      i += arg.includes("=") ? 1 : 2;
    } else if (arg.startsWith("--plan-path")) {
      const value = arg.includes("=") ? arg.split("=")[1] : args[i + 1];
      if (!value || value.startsWith("-")) {
        throw createError(ERROR_CODES.MISSING_REQUIRED, "--plan-path requires a value");
      }
      flags.planPath = value;
      i += arg.includes("=") ? 1 : 2;
    } else if (arg === "--help" || arg === "-h") {
      flags.help = true;
      i++;
    } else if (arg.startsWith("--")) {
      throw createError(ERROR_CODES.UNKNOWN_FLAG, `Unknown flag: ${arg}`);
    } else {
      throw createError(ERROR_CODES.INVALID_ARGUMENT, `Unexpected positional argument: ${arg}`);
    }
  }
  return flags;
}