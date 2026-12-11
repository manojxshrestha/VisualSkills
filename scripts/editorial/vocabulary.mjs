/**
 * Authoritative Editorial Vocabulary — single source of truth.
 *
 * Every shared editorial concept (techniques, shot purposes, transition
 * types, narrative functions, sound cues, continuity, motion graphics,
 * effects, colour intents) is defined exactly once, here. Consumers:
 * - scripts/editorial/intelligence.mjs (plan assembly)
 * - scripts/editorial/validate-editorial.mjs (EditorialPlan validation)
 * - scripts/genre/registry.mjs (genre profile cross-validation)
 *
 * Adding a value here is a contract decision: validators, assemblers, and
 * genre profiles must all agree. Do not re-declare these lists elsewhere.
 *
 * @module scripts/editorial/vocabulary
 */

export const VALID_STATUSES = ["ready", "ready-with-reservations", "blocked"];

/** 22 editorial techniques (ARCHITECTURE.md §19). */
export const VALID_TECHNIQUES = [
  "straight-cut", "match-cut", "jump-cut", "j-cut", "l-cut", "cross-cutting",
  "parallel-editing", "montage", "rhythmic-editing", "continuity-editing",
  "reaction-shot", "establishing-shot", "shot-reverse-shot", "callback",
  "suspense-tension", "cold-open", "hook-payoff", "speed-ramp",
  "beat-synced-montage", "emotional-pause", "strategic-silence", "multicam-edit"
];

/**
 * Shot purposes. The first 16 are the original EditorialPlan vocabulary;
 * reveal/demonstrate/reinforce/tease/establish/resolve complete the set
 * already used by narrative-structure phases in intelligence.mjs.
 */
export const VALID_PURPOSES = [
  "hook", "problem", "solution", "demo", "benefits", "social-proof", "cta", "brand-close",
  "intro", "development", "climax", "resolution", "opening", "setup", "payoff", "close",
  "reveal", "demonstrate", "reinforce", "tease", "establish", "resolve"
];

export const VALID_NARRATIVE_FUNCTIONS = [
  "tease", "establish", "reveal", "demonstrate", "substantiate", "reinforce",
  "resolve", "transition", "contrast", "escalate", "release", "anchor"
];

export const VALID_TRANSITION_TYPES = ["cut", "dissolve", "fade", "wipe", "slide", "push", "zoom", "match"];

export const VALID_SOUND_CUE_TYPES = ["sfx", "music", "voiceover", "silence"];

export const VALID_SOUND_ROLES = [
  "opening-impact", "transition", "rhythmic-accent", "interface", "riser",
  "hit", "ambience", "closing-resolution", "silence"
];

export const VALID_CONTINUITY_TYPES = ["action", "eye-line", "screen-direction", "colour", "audio"];

export const VALID_CONTINUITY_STATUSES = ["ok", "warn", "fail"];

export const VALID_MOTION_GRAPHICS_KINDS = ["spec-hud", "lower-third", "title-card", "metric-counter", "logo-animation", "ui-highlight"];

export const VALID_EFFECT_INTENTS = ["light-leak", "glitch", "film-grain", "vignette", "color-shift", "lens-flare"];

export const VALID_COLOR_INTENTS = ["cool-shadow-warm-highlight", "brand-palette", "problem-to-solution", "emotional-shift"];

export const VALID_CONFLICT_RESOLUTION = ["unresolved", "resolved"];
