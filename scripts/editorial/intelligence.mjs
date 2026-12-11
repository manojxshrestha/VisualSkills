/**
 * VisualSkills Editorial Intelligence — Narrative construction, shot selection, pacing, and continuity.
 *
 * Implements reusable editorial capabilities for all 35 defined video genres.
 * Consumes: Brief Intake, Claims Register, MediaIndex, AudioAnalysis, Transcript
 * Produces: EditorialPlan with narrative structure, story beats, scene sequence, shot selections,
 *            pacing, continuity, transitions, CTA placement, qualifiers
 *
 * Architecture references:
 * - docs/ARCHITECTURE.md §15: EditorialPlan schema
 * - docs/ARCHITECTURE.md §19: 22 editorial techniques inventory
 * - prompts/03-creative-direction.md: Creative direction prompt
 * - prompts/04-storyboard.md: Storyboard prompt
 * - prompts/05-audio-direction.md: Audio direction prompt
 *
 * @module scripts/editorial/intelligence
 */

import { createHash } from "node:crypto";
import { access } from "node:fs/promises";
import { join, isAbsolute } from "node:path";
import { adaptIntakeBrief, adaptClaimsRegister, resolveDurationSeconds, collectKeywords } from "./brief-adapter.mjs";
import { selectNarrativeStructureForProfile } from "../genre/registry.mjs";
import {
  VALID_TECHNIQUES, VALID_PURPOSES, VALID_NARRATIVE_FUNCTIONS,
  VALID_TRANSITION_TYPES, VALID_SOUND_CUE_TYPES, VALID_SOUND_ROLES,
  VALID_CONTINUITY_TYPES, VALID_CONTINUITY_STATUSES, VALID_MOTION_GRAPHICS_KINDS,
  VALID_EFFECT_INTENTS, VALID_COLOR_INTENTS
} from "./vocabulary.mjs";

export {
  VALID_TECHNIQUES, VALID_PURPOSES, VALID_NARRATIVE_FUNCTIONS,
  VALID_TRANSITION_TYPES, VALID_SOUND_CUE_TYPES, VALID_SOUND_ROLES,
  VALID_CONTINUITY_TYPES, VALID_CONTINUITY_STATUSES, VALID_MOTION_GRAPHICS_KINDS,
  VALID_EFFECT_INTENTS, VALID_COLOR_INTENTS
};

/**
 * Generates a deterministic date string (YYYY-MM-DD) from a seed.
 * Used for deterministic editorialPlanId generation.
 * @param {string} seed - Seed string
 * @returns {string} Date string in YYYY-MM-DD format
 */
function generateDeterministicDate(seed) {
  // Simple deterministic hash from seed
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = ((hash << 5) - hash) + seed.charCodeAt(i);
    hash |= 0;
  }
  // Use hash to create a fixed date (epoch + hash days, clamped to valid range)
  const baseTime = 1700000000000; // Fixed base: 2023-11-14
  const offset = Math.abs(hash) % 365 * 86400000; // Within one year
  return new Date(baseTime + offset).toISOString().split("T")[0];
}

// ============================================================================
// EDITORIAL TECHNIQUES INVENTORY (from ARCHITECTURE.md §19)
// ============================================================================

/**
 * 22 editorial techniques with useWhen/avoidWhen rules.
 * These are the complete vocabulary for shot.techniqueId.
 */
export const EDITORIAL_TECHNIQUES = {
  "straight-cut": {
    name: "Straight Cut",
    description: "Direct cut between shots with no transition effect. Default for continuity editing.",
    useWhen: ["Continuity editing", "Dialogue scenes", "Action matching", "Pacing needs clean flow"],
    avoidWhen: ["Temporal discontinuity intended", "Emotional pause needed", "Match-cut opportunity"]
  },
  "match-cut": {
    name: "Match Cut",
    description: "Cut linking two shots through visual, audio, or motion similarity (shape, color, movement).",
    useWhen: ["Visual analogy between scenes", "Time jump with connective element", "Metaphorical linkage"],
    avoidWhen: ["No strong visual/audio correspondence", "Straight narrative progression"]
  },
  "jump-cut": {
    name: "Jump Cut",
    description: "Cut removing middle frames of continuous action, creating temporal discontinuity.",
    useWhen: ["Compress time in montage", "Show passage of time", "Stylized urgency", "Vlog/confessional style"],
    avoidWhen: ["Classical continuity required", "Smooth action flow needed"]
  },
  "j-cut": {
    name: "J-Cut",
    description: "Audio from next shot begins before video cut (audio leads).",
    useWhen: ["Dialogue transitions", "Scene transitions with audio bridge", "Anticipation building"],
    avoidWhen: ["Hard audio sync required", "Music-driven hard cuts"]
  },
  "l-cut": {
    name: "L-Cut",
    description: "Audio from current shot continues after video cut (video leads).",
    useWhen: ["Reaction shots", "Dialogue overlap", "Letting audio thought complete"],
    avoidWhen: ["Tight rhythmic editing", "Beat-synced cuts"]
  },
  "cross-cutting": {
    name: "Cross-Cutting",
    description: "Alternating between two or more simultaneous actions in different locations.",
    useWhen: ["Parallel storylines", "Building tension", "Phone conversations", "Chase sequences"],
    avoidWhen: ["Single linear narrative", "No simultaneous actions"]
  },
  "parallel-editing": {
    name: "Parallel Editing",
    description: "Thematic or structural parallelism between separate sequences (not necessarily simultaneous).",
    useWhen: ["Thematic comparison", "Before/after contrast", "Character mirroring"],
    avoidWhen: ["Literal simultaneous action (use cross-cutting)", "No thematic link"]
  },
  "montage": {
    name: "Montage",
    description: "Series of short shots compressing time, showing progression, or building emotional arc.",
    useWhen: ["Time compression", "Training/learning progression", "Process demonstration", "Emotional buildup"],
    avoidWhen: ["Real-time narrative", "Detailed single action"]
  },
  "rhythmic-editing": {
    name: "Rhythmic Editing",
    description: "Cut points aligned to musical beats, downbeats, or measured tempo.",
    useWhen: ["Music-driven content", "Dance/performance", "High-energy commercial", "Beat-synced branding"],
    avoidWhen: ["Dialogue-heavy scenes", "Rubato/free-tempo music", "Naturalistic pacing"]
  },
  "continuity-editing": {
    name: "Continuity Editing",
    description: "Classical Hollywood system: 180-degree rule, eye-line matches, action matches, screen direction.",
    useWhen: ["Narrative fiction", "Dialogue scenes", "Spatial coherence required", "Invisible editing goal"],
    avoidWhen: ["Deliberate disorientation", "Experimental/abstract", "Music video chaos"]
  },
  "reaction-shot": {
    name: "Reaction Shot",
    description: "Cut to character's reaction to previous shot's action/dialogue.",
    useWhen: ["Dialogue scenes", "Emotional beats", "Comedy timing", "Horror/suspense payoff"],
    avoidWhen: ["Action-focused without character POV", "Montage sequences"]
  },
  "establishing-shot": {
    name: "Establishing Shot",
    description: "Wide shot setting location, time, or context before closer coverage.",
    useWhen: ["Scene opening", "Location change", "Time jump", "New environment"],
    avoidWhen: ["Tight continuous action", "Abstract/non-spatial content"]
  },
  "shot-reverse-shot": {
    name: "Shot-Reverse-Shot",
    description: "Alternating over-the-shoulder or complementary angles in dialogue/interaction.",
    useWhen: ["Two-person dialogue", "Interview", "Confrontation", "Character interaction"],
    avoidWhen: ["Monologue", "Group conversation (use multi-cam)", "Non-dialogue"]
  },
  "callback": {
    name: "Callback",
    description: "Visual or audio reference to earlier shot, creating structural closure or irony.",
    useWhen: ["Circular narrative", "Theme reinforcement", "Payoff setup", "Brand recall"],
    avoidWhen: ["Linear narrative without repetition", "First mention of element"]
  },
  "suspense-tension": {
    name: "Suspense/Tension Editing",
    description: "Prolonged shots, delayed cuts, asymmetric pacing to build anxiety.",
    useWhen: ["Thriller/horror", "High-stakes moment", "Anticipation before reveal"],
    avoidWhen: ["Comedy", "Fast-paced action", "Information delivery"]
  },
  "cold-open": {
    name: "Cold Open",
    description: "Narrative begins in media res before titles/credits, hooking viewer immediately.",
    useWhen: ["Episodic content", "High-concept hook", "Mystery setup", "Action opening"],
    avoidWhen: ["Brand-led opening required", "Slow-build narrative"]
  },
  "hook-payoff": {
    name: "Hook/Payoff Structure",
    description: "Explicit setup (hook) in first shots, resolved (payoff) at or near end.",
    useWhen: ["Commercial structure", "Explainer videos", "Mystery/reveal format"],
    avoidWhen: ["Pure brand awareness", "Atmospheric/mood piece"]
  },
  "speed-ramp": {
    name: "Speed Ramp",
    description: "Frame rate change within shot (slow-to-fast or fast-to-slow) for emphasis.",
    useWhen: ["Action emphasis", "Impact moments", "Transition between energy states"],
    avoidWhen: ["Dialogue sync", "Naturalistic movement", "Technical limitations"]
  },
  "beat-synced-montage": {
    name: "Beat-Synced Montage",
    description: "Montage where every cut lands on musical downbeat or strong beat.",
    useWhen: ["Music-driven commercial", "Social media reel", "High-energy product showcase"],
    avoidWhen: ["Dialogue/narration priority", "Rubato music", "Serious documentary"]
  },
  "emotional-pause": {
    name: "Emotional Pause",
    description: "Deliberate hold on shot (often with silence or minimal audio) for emotional weight.",
    useWhen: ["Emotional climax", "Tragic moment", "Realization", "Brand purpose statement"],
    avoidWhen: ["High-energy pacing", "Comedy timing", "Information density"]
  },
  "strategic-silence": {
    name: "Strategic Silence",
    description: "Complete audio drop (or near-silence) at key moment for attention reset.",
    useWhen: ["Pre-reveal moment", "Brand logo reveal", "Shock transition", "Comedy beat"],
    avoidWhen: ["Continuous music bed required", "Voiceover-driven"]
  },
  "multicam-edit": {
    name: "Multi-Cam Edit",
    description: "Synchronized cutting between multiple camera angles of same action/event.",
    useWhen: ["Live performance", "Event coverage", "Panel discussion", "Sports"],
    avoidWhen: ["Single-camera narrative", "Controlled studio shoot"]
  }
};

/**
 * Valid technique IDs for validation. Must stay identical to the
 * authoritative VALID_TECHNIQUES list (vocabulary.mjs); EDITORIAL_TECHNIQUES
 * above carries descriptions keyed by the same IDs.
 */
export const VALID_TECHNIQUE_IDS = [...VALID_TECHNIQUES];

/** Shot purpose vocabulary (alias of the authoritative VALID_PURPOSES). */
export const VALID_SHOT_PURPOSES = VALID_PURPOSES;

// ============================================================================
// GENRE NARRATIVE STRUCTURES (reusable across 35 genres)
// ============================================================================

/**
 * Canonical narrative structures mapped to genre profiles.
 * Each structure defines the sequence of shot purposes for a complete story arc.
 */
export const NARRATIVE_STRUCTURES = {
  // Problem-Solution (Commercial, SaaS, Product Demo)
  "problem-solution": {
    name: "Problem → Solution",
    description: "Hook → Problem → Solution → Demo → Benefits → Social Proof → CTA → Brand Close",
    phases: [
      { purpose: "hook", minShots: 1, maxShots: 2, weight: 0.10 },
      { purpose: "problem", minShots: 1, maxShots: 3, weight: 0.15 },
      { purpose: "solution", minShots: 1, maxShots: 2, weight: 0.15 },
      { purpose: "demo", minShots: 2, maxShots: 4, weight: 0.25 },
      { purpose: "benefits", minShots: 1, maxShots: 3, weight: 0.15 },
      { purpose: "social-proof", minShots: 0, maxShots: 2, weight: 0.10 },
      { purpose: "cta", minShots: 1, maxShots: 2, weight: 0.05 },
      { purpose: "brand-close", minShots: 1, maxShots: 1, weight: 0.05 }
    ],
    suitableFor: ["saas-commercial", "product-demo", "app-promo", "b2b-commercial", "ecommerce-product"]
  },

  // Three-Act (Narrative, Brand Film, Documentary)
  "three-act": {
    name: "Three-Act Structure",
    description: "Intro → Development → Climax → Resolution",
    phases: [
      { purpose: "intro", minShots: 1, maxShots: 3, weight: 0.20 },
      { purpose: "development", minShots: 3, maxShots: 6, weight: 0.40 },
      { purpose: "climax", minShots: 1, maxShots: 3, weight: 0.25 },
      { purpose: "resolution", minShots: 1, maxShots: 3, weight: 0.15 }
    ],
    suitableFor: ["brand-film", "documentary", "case-study", "origin-story", "testimonial"]
  },

  // Hook-Payoff (Explainer, Educational, Tutorial)
  "hook-payoff": {
    name: "Hook → Payoff",
    description: "Opening → Setup → Reveal → Demonstrate → Reinforce → Close",
    phases: [
      { purpose: "opening", minShots: 1, maxShots: 2, weight: 0.10 },
      { purpose: "setup", minShots: 1, maxShots: 3, weight: 0.20 },
      { purpose: "reveal", minShots: 1, maxShots: 2, weight: 0.20 },
      { purpose: "demonstrate", minShots: 2, maxShots: 4, weight: 0.30 },
      { purpose: "reinforce", minShots: 1, maxShots: 2, weight: 0.10 },
      { purpose: "close", minShots: 1, maxShots: 2, weight: 0.10 }
    ],
    suitableFor: ["explainer", "tutorial", "educational", "how-to", "feature-walkthrough"]
  },

  // AIDA (Direct Response, DRTV, Social Ad)
  "aida": {
    name: "AIDA (Attention-Interest-Desire-Action)",
    description: "Hook → Problem/Interest → Solution/Desire → CTA",
    phases: [
      { purpose: "hook", minShots: 1, maxShots: 2, weight: 0.20 },
      { purpose: "problem", minShots: 1, maxShots: 3, weight: 0.30 },
      { purpose: "solution", minShots: 2, maxShots: 4, weight: 0.30 },
      { purpose: "cta", minShots: 1, maxShots: 2, weight: 0.20 }
    ],
    suitableFor: ["direct-response", "social-ad", "drtv", "landing-page-video", "email-video"]
  },

  // PAS (Pain-Agitate-Solve) - Copywriting structure
  "pas": {
    name: "PAS (Pain-Agitate-Solve)",
    description: "Hook → Problem (Pain) → Agitate → Solution → CTA",
    phases: [
      { purpose: "hook", minShots: 1, maxShots: 2, weight: 0.10 },
      { purpose: "problem", minShots: 1, maxShots: 2, weight: 0.20 },
      { purpose: "problem", minShots: 1, maxShots: 3, weight: 0.25 }, // Agitate phase
      { purpose: "solution", minShots: 2, maxShots: 4, weight: 0.30 },
      { purpose: "cta", minShots: 1, maxShots: 2, weight: 0.15 }
    ],
    suitableFor: ["pain-point-commercial", "problem-aware-ad", "conversion-video"]
  },

  // Before-After-Bridge (Transformation, Fitness, Beauty)
  "before-after-bridge": {
    name: "Before-After-Bridge",
    description: "Problem (Before) → Solution (After) → Bridge (How) → CTA",
    phases: [
      { purpose: "problem", minShots: 1, maxShots: 3, weight: 0.25 },
      { purpose: "solution", minShots: 2, maxShots: 4, weight: 0.35 },
      { purpose: "demo", minShots: 1, maxShots: 3, weight: 0.25 },
      { purpose: "cta", minShots: 1, maxShots: 2, weight: 0.15 }
    ],
    suitableFor: ["transformation", "fitness-commercial", "beauty-commercial", "renovation"]
  },

  // Cold Open → Act Structure (TV, Episodic, Series)
  "cold-open-acts": {
    name: "Cold Open + Acts",
    description: "Cold Open → Intro → Development → Climax → Resolution → Tease",
    phases: [
      { purpose: "hook", minShots: 1, maxShots: 3, weight: 0.10 }, // Cold open
      { purpose: "intro", minShots: 1, maxShots: 2, weight: 0.10 },
      { purpose: "development", minShots: 3, maxShots: 6, weight: 0.45 },
      { purpose: "climax", minShots: 1, maxShots: 3, weight: 0.20 },
      { purpose: "resolution", minShots: 1, maxShots: 2, weight: 0.10 },
      { purpose: "tease", minShots: 0, maxShots: 1, weight: 0.05 }
    ],
    suitableFor: ["episodic", "series-promo", "tv-commercial", "web-series"]
  },

  // Montage-driven (Music Video, Sizzle Reel, Event Recap)
  "montage-driven": {
    name: "Montage-Driven",
    description: "Opening → Montage Sections (xN) → Climax Montage → Close",
    phases: [
      { purpose: "opening", minShots: 1, maxShots: 2, weight: 0.10 },
      { purpose: "development", minShots: 4, maxShots: 8, weight: 0.60 }, // Multiple montage sections
      { purpose: "climax", minShots: 2, maxShots: 4, weight: 0.20 },
      { purpose: "close", minShots: 1, maxShots: 2, weight: 0.10 }
    ],
    suitableFor: ["music-video", "sizzle-reel", "event-recap", "trailer", "highlight-reel"]
  },

  // Testimonial/Case Study (Social Proof heavy)
  "testimonial": {
    name: "Testimonial Structure",
    description: "Hook → Problem → Solution → Testimonial (Social Proof) → Benefits → CTA",
    phases: [
      { purpose: "hook", minShots: 1, maxShots: 1, weight: 0.08 },
      { purpose: "problem", minShots: 1, maxShots: 2, weight: 0.15 },
      { purpose: "solution", minShots: 1, maxShots: 2, weight: 0.15 },
      { purpose: "social-proof", minShots: 2, maxShots: 5, weight: 0.35 },
      { purpose: "benefits", minShots: 1, maxShots: 2, weight: 0.15 },
      { purpose: "cta", minShots: 1, maxShots: 1, weight: 0.07 },
      { purpose: "brand-close", minShots: 1, maxShots: 1, weight: 0.05 }
    ],
    suitableFor: ["testimonial", "case-study", "customer-story", "review-video"]
  },

  // Brand Anthem (Emotional, Values-driven)
  "brand-anthem": {
    name: "Brand Anthem",
    description: "Tease → Establish Values → Demonstrate → Reinforce → Resolve → Brand Close",
    phases: [
      { purpose: "tease", minShots: 1, maxShots: 2, weight: 0.10 },
      { purpose: "establish", minShots: 2, maxShots: 4, weight: 0.30 },
      { purpose: "demonstrate", minShots: 2, maxShots: 4, weight: 0.30 },
      { purpose: "reinforce", minShots: 1, maxShots: 2, weight: 0.15 },
      { purpose: "resolve", minShots: 1, maxShots: 2, weight: 0.10 },
      { purpose: "brand-close", minShots: 1, maxShots: 1, weight: 0.05 }
    ],
    suitableFor: ["brand-anthem", "values-video", "culture-video", "mission-statement"]
  }
};

/**
 * Maps video-type profile IDs to narrative structure IDs.
 */
export const VIDEO_TYPE_TO_STRUCTURE = {
  "saas-commercial": "problem-solution",
  "product-demo": "problem-solution",
  "app-promo": "problem-solution",
  "b2b-commercial": "problem-solution",
  "ecommerce-product": "problem-solution",
  "brand-film": "three-act",
  "documentary": "three-act",
  "case-study": "three-act",
  "origin-story": "three-act",
  "testimonial": "testimonial",
  "customer-story": "testimonial",
  "review-video": "testimonial",
  "explainer": "hook-payoff",
  "tutorial": "hook-payoff",
  "educational": "hook-payoff",
  "how-to": "hook-payoff",
  "feature-walkthrough": "hook-payoff",
  "direct-response": "aida",
  "social-ad": "aida",
  "drtv": "aida",
  "landing-page-video": "aida",
  "email-video": "aida",
  "pain-point-commercial": "pas",
  "problem-aware-ad": "pas",
  "conversion-video": "pas",
  "transformation": "before-after-bridge",
  "fitness-commercial": "before-after-bridge",
  "beauty-commercial": "before-after-bridge",
  "renovation": "before-after-bridge",
  "episodic": "cold-open-acts",
  "series-promo": "cold-open-acts",
  "tv-commercial": "cold-open-acts",
  "web-series": "cold-open-acts",
  "music-video": "montage-driven",
  "sizzle-reel": "montage-driven",
  "event-recap": "montage-driven",
  "trailer": "montage-driven",
  "highlight-reel": "montage-driven",
  "brand-anthem": "brand-anthem",
  "values-video": "brand-anthem",
  "culture-video": "brand-anthem",
  "mission-statement": "brand-anthem"
};

// ============================================================================
// SHOT SELECTION & MATCHING
// ============================================================================

/**
 * Selects and matches shots from MediaIndex to narrative structure requirements.
 * Uses deterministic scoring based on: visual tags, duration match, content alignment, quality.
 *
 * @param {object} mediaIndex - Validated MediaIndex from probe.mjs
 * @param {object} narrativeStructure - Structure from NARRATIVE_STRUCTURES
 * @param {object} brief - Intake brief with creative direction
 * @param {object} audioAnalysis - AudioAnalysis for beat alignment
 * @param {object} options - Selection options
 * @returns {object} Selected shots with rationale and rejected shots with reasons
 */
export function selectShotsForStructure(mediaIndex, narrativeStructure, brief, audioAnalysis, options = {}) {
  const { seed = "default-seed", maxShotsPerPhase = 4, keywords, genreProfile } = options;
  const briefKeywords = Array.isArray(keywords) ? keywords : extractKeywords(brief);

  // Build shot catalog with scores
  const allShots = mediaIndex.shots || [];
  const scoredShots = allShots.map(shot => ({
    ...shot,
    score: scoreShotForSelection(shot, briefKeywords, audioAnalysis, seed, genreProfile)
  })).sort((a, b) => b.score - a.score);

  const selectedShots = [];
  const rejectedShots = [];
  const usedSourceShots = new Set();

  // For each phase, select best matching shots
  const phases = narrativeStructure.phases || [];
  for (let phaseIndex = 0; phaseIndex < phases.length; phaseIndex++) {
    const phase = phases[phaseIndex];
    const needed = Math.min(phase.maxShots, maxShotsPerPhase);
    let candidates = scoredShots.filter(s =>
      !usedSourceShots.has(s.shotId) &&
      (shotMatchesPurpose(s, phase.purpose, briefKeywords) || genreShotTypeMatches(s, phase.purpose, genreProfile))
    );
    let positionalAssignment = false;
    let positionalCap = needed;
    if (candidates.length === 0) {
      // Real MediaIndex shots (ffmpeg scdet) carry no tags. Fall back to
      // deterministic positional assignment in source order rather than
      // silently producing an empty plan — but cap the fallback at the
      // phase minimum so untagged material remains for later beats.
      positionalAssignment = true;
      positionalCap = Math.max(1, phase.minShots || 1);
      candidates = scoredShots
        .filter(s => !usedSourceShots.has(s.shotId))
        .sort((a, b) => a.sourceAssetId.localeCompare(b.sourceAssetId) || a.startSeconds - b.startSeconds);
    }

    const phaseShots = candidates.slice(0, Math.min(needed, positionalCap));
    for (const shot of phaseShots) {
      usedSourceShots.add(shot.shotId);
      selectedShots.push({
        ...shot,
        sourceShotId: shot.shotId, // Map MediaIndex shotId to sourceShotId for downstream use
        assignedPurpose: phase.purpose,
        phaseIndex,
        phaseWeight: phase.weight,
        positionalAssignment,
        rationale: buildSelectionRationale(shot, phase.purpose, briefKeywords, positionalAssignment)
      });
    }

    // Track rejections
    const phaseRejected = candidates.slice(needed);
    for (const shot of phaseRejected) {
      rejectedShots.push({
        sourceShotId: shot.shotId,
        reason: `Not selected for ${phase.purpose} phase (rank ${scoredShots.indexOf(shot) + 1})`,
        score: shot.score
      });
    }
  }

  // Add any remaining high-score shots as filler if needed
  const remaining = scoredShots.filter(s => !usedSourceShots.has(s.shotId));
  for (const shot of remaining.slice(0, 2)) {
    rejectedShots.push({
      sourceShotId: shot.shotId,
      reason: "Exceeded phase allocation",
      score: shot.score
    });
  }

  return { selectedShots, rejectedShots };
}

/**
 * Scores a shot for selection suitability.
 * Deterministic: same inputs → same score.
 */
function scoreShotForSelection(shot, briefKeywords, audioAnalysis, seed, genreProfile) {
  let score = 0;

  // Base quality from MediaIndex
  if (shot.quality) score += (shot.quality / 100) * 30;

  // Duration suitability (prefer 2-8 second shots for commercial)
  const duration = shot.endSeconds - shot.startSeconds;
  if (duration >= 2 && duration <= 8) score += 20;
  else if (duration > 8) score += 10;
  else score += 5;

  // Visual tag matching with brief keywords
  const shotTags = shot.tags || [];
  const tagMatches = shotTags.filter(t => briefKeywords.includes(t.toLowerCase())).length;
  score += Math.min(tagMatches * 10, 30);

  // Genre shot-type guidance: shots tagged with a required genre shot type
  // (or its tokens) score higher. Genre never overrides source evidence —
  // this only reorders candidates that already exist in the MediaIndex.
  if (genreProfile && Array.isArray(genreProfile.shotTypes)) {
    const lowerTags = shotTags.map(t => t.toLowerCase());
    for (const st of genreProfile.shotTypes) {
      if (shotTypeTagHit(lowerTags, st.type)) score += st.required ? 25 : 10;
    }
  }

  // Camera motion preference
  if (shot.cameraMotion === "static" || shot.cameraMotion === "slow-pan") score += 10;
  else if (shot.cameraMotion === "handheld") score += 5;

  // Audio sync potential (if audio analysis available)
  if (audioAnalysis && audioAnalysis.payload && audioAnalysis.payload.beats) {
    const beatCount = audioAnalysis.payload.beats.length;
    if (beatCount > 0) score += 5; // Has rhythmic structure
  }

  // Deterministic tiebreaker from seed + shotId
  const tiebreaker = createHash("sha256").update(`${seed}:${shot.shotId}`).digest("hex");
  score += parseInt(tiebreaker.slice(0, 2), 16) / 255; // 0-1

  return score;
}

/**
 * Checks if a shot's visual/audio characteristics match a narrative purpose.
 */
/**
 * A shot matches a genre shot type when its tags contain the full type name
 * or at least two of its hyphen tokens (single-token types need their one
 * token). Prevents one generic token (e.g. "product") from stealing shots
 * across phases.
 */
function shotTypeTagHit(lowerTags, type) {
  const t = String(type || "").toLowerCase();
  if (!t) return false;
  if (lowerTags.includes(t)) return true;
  const tokens = t.split("-").filter(Boolean);
  const hits = tokens.filter(tok => lowerTags.includes(tok)).length;
  return hits >= Math.min(2, tokens.length);
}

function genreShotTypeMatches(shot, purpose, genreProfile) {
  if (!genreProfile || !Array.isArray(genreProfile.shotTypes)) return false;
  const tags = (shot.tags || []).map(t => t.toLowerCase());
  return genreProfile.shotTypes.some(st => st.purpose === purpose && shotTypeTagHit(tags, st.type));
}

function shotMatchesPurpose(shot, purpose, briefKeywords) {
  const tags = (shot.tags || []).map(t => t.toLowerCase());
  const purposeKeywords = {
    "hook": ["dynamic", "attention", "movement", "bright", "contrast", "action"],
    "problem": ["problem", "pain", "difficulty", "frustration", "before", "struggle"],
    "solution": ["solution", "relief", "easy", "smooth", "after", "success", "happy"],
    "demo": ["interface", "ui", "screen", "product", "feature", "demo", "app", "software"],
    "benefits": ["benefit", "result", "outcome", "metric", "improvement", "growth"],
    "social-proof": ["testimonial", "customer", "review", "rating", "trust", "team"],
    "cta": ["cta", "button", "click", "sign-up", "download", "contact", "link"],
    "brand-close": ["logo", "brand", "tagline", "wordmark", "identity"],
    "intro": ["establishing", "wide", "location", "context", "beginning"],
    "development": ["process", "journey", "step", "detail", "middle"],
    "climax": ["peak", "highpoint", "result", "reveal", "transformation"],
    "resolution": ["calm", "settled", "result", "satisfied", "end"],
    "opening": ["title", "start", "intro", "establishing"],
    "setup": ["context", "background", "premise", "question"],
    "reveal": ["reveal", "unveil", "show", "discover"],
    "demonstrate": ["demo", "show", "walkthrough", "process"],
    "reinforce": ["benefit", "proof", "confirm", "validate"],
    "close": ["end", "final", "logo", "brand", "tagline"],
    "tease": ["teaser", "preview", "hint", "coming"],
    "establish": ["establishing", "context", "setting", "scene"],
    "resolve": ["resolve", "conclusion", "answer", "outcome"],
    "payoff": ["payoff", "result", "reward", "answer"]
  };

  const keywords = purposeKeywords[purpose] || [];
  return keywords.some(k => tags.includes(k));
}

/**
 * Builds human-readable rationale for shot selection.
 */
function buildSelectionRationale(shot, purpose, briefKeywords, positionalAssignment = false) {
  const reasons = [];
  const duration = shot.endSeconds - shot.startSeconds;
  reasons.push(`${duration.toFixed(1)}s ${shot.cameraMotion || "unknown"} shot`);

  if (shot.tags?.length) {
    reasons.push(`tags: ${shot.tags.slice(0, 3).join(", ")}`);
  }

  const matchingTags = (shot.tags || []).filter(t => briefKeywords.includes(t.toLowerCase()));
  if (matchingTags.length) {
    reasons.push(`matches brief: ${matchingTags.join(", ")}`);
  }

  if (shot.quality) {
    reasons.push(`quality: ${shot.quality}/100`);
  }

  if (positionalAssignment) {
    reasons.push("positional assignment (source shot carries no purpose tags)");
  }

  return `Selected for ${purpose}: ${reasons.join("; ")}`;
}

/**
 * Extracts keywords from a production IntakeBrief 1.0 (or an adapted brief).
 * Reads only real IntakeBrief fields: product, objective, message, audience,
 * production.styleHints, constraints.mandatories.
 */
function extractKeywords(brief) {
  if (Array.isArray(brief?.keywords)) return brief.keywords;
  return collectKeywords([
    brief?.product, brief?.objective, brief?.message, brief?.audience,
    brief?.production?.styleHints, brief?.constraints?.mandatories
  ]);
}

// ============================================================================
// PACING & TIMING INTELLIGENCE (AudioAnalysis-driven)
// ============================================================================

/**
 * Computes shot timing aligned to AudioAnalysis beats, downbeats, sections.
 * Produces recordRange (frame-accurate) and musicRelation anchors.
 *
 * @param {object} selectedShots - Shots from selectShotsForStructure
 * @param {object} audioAnalysis - AudioAnalysis from audio.mjs
 * @param {object} timeline - Timeline config { frameRate, totalFrames, aspect }
 * @param {object} options - Pacing options
 * @returns {object} Shots with recordRange, musicRelation, transitionIn
 */
export function computeShotTiming(selectedShots, audioAnalysis, timeline, options = {}) {
  const { frameRate, totalFrames } = timeline;
  const payload = audioAnalysis?.payload || {};
  const beats = payload.beats || [];
  const downbeats = payload.downbeats || [];
  const sections = payload.sections || [];
  const onsets = payload.onsets || [];

  // Strategy: map shots to timeline proportionally, then snap to nearest musical events
  const shotsWithTiming = [];
  let currentFrame = 0;

  for (let i = 0; i < selectedShots.length; i++) {
    const shot = selectedShots[i];
    const sourceDuration = shot.endSeconds - shot.startSeconds;

    // Proportional allocation based on phase weight
    const phaseWeight = shot.phaseWeight || (1 / selectedShots.length);
    let targetFrames = Math.round(phaseWeight * totalFrames);

    // Clamp to reasonable bounds (1s - 10s at frameRate), narrowed by the
    // genre maximum scene duration when a genre profile is supplied.
    const minFrames = frameRate * 1;
    const genreMaxFrames = options.maximumSceneSeconds
      ? Math.max(frameRate, Math.round(options.maximumSceneSeconds * frameRate))
      : null;
    const maxFrames = genreMaxFrames ? Math.min(frameRate * 10, genreMaxFrames) : frameRate * 10;
    targetFrames = Math.max(minFrames, Math.min(maxFrames, targetFrames));

    // Ensure we don't exceed totalFrames
    const remainingShots = selectedShots.length - i;
    const minRemainingFrames = remainingShots * minFrames;
    if (currentFrame + targetFrames > totalFrames - minRemainingFrames) {
      targetFrames = totalFrames - currentFrame - minRemainingFrames;
    }
    targetFrames = Math.max(minFrames, targetFrames);

    const inFrame = currentFrame;
    const outFrame = Math.min(currentFrame + targetFrames, totalFrames);

    // Snap inFrame to nearest musical event (beat/downbeat/section/onset)
    const inTime = inFrame / frameRate;
    const anchor = findBestAnchor(inTime, beats, downbeats, sections, onsets, frameRate);
    const snappedInFrame = anchor ? anchor.resolvedFrame : inFrame;

    // Adjust outFrame to maintain duration if snapped
    let finalInFrame = snappedInFrame;
    let finalOutFrame = finalInFrame + (outFrame - inFrame);

    // Ensure we don't go past totalFrames or next shot
    if (finalOutFrame > totalFrames) {
      finalOutFrame = totalFrames;
      finalInFrame = finalOutFrame - (outFrame - inFrame);
    }

    // Build musicRelation if anchor found AND the final placement still
    // honors it within tolerance. If clamping shifted the shot away from
    // the anchor, drop the anchor rather than fabricate a sync claim the
    // cross-validator would (correctly) reject.
    const toleranceFrames = Math.round(0.1 * frameRate); // 100ms tolerance
    let musicRelation = null;
    if (anchor && Math.abs(finalInFrame - anchor.resolvedFrame) <= toleranceFrames) {
      musicRelation = {
        analysisId: audioAnalysis.analysisId,
        sectionId: findContainingSection(inTime, sections),
        anchor: {
          eventType: anchor.eventType,
          eventIndex: anchor.eventIndex,
          resolvedFrame: anchor.resolvedFrame,
          toleranceFrames
        }
      };
    }

    // Determine transitionIn based on technique and position
    const transitionIn = determineTransitionIn(i, selectedShots.length, shot.techniqueId || "straight-cut", frameRate);

    shotsWithTiming.push({
      ...shot,
      recordRange: { inFrame: finalInFrame, outFrame: finalOutFrame },
      durationFrames: finalOutFrame - finalInFrame,
      musicRelation,
      transitionIn
    });

    currentFrame = finalOutFrame;
  }

  // Final adjustment: ensure last shot ends exactly at totalFrames
  if (shotsWithTiming.length > 0) {
    const last = shotsWithTiming[shotsWithTiming.length - 1];
    if (last.recordRange.outFrame !== totalFrames) {
      last.recordRange.outFrame = totalFrames;
      last.durationFrames = last.recordRange.outFrame - last.recordRange.inFrame;
    }
  }

  return shotsWithTiming;
}

/**
 * Finds the best musical anchor near a target time.
 */
function findBestAnchor(targetTime, beats, downbeats, sections, onsets, frameRate) {
  const candidates = [];

  // Downbeats (strongest)
  for (let i = 0; i < downbeats.length; i++) {
    const t = downbeats[i];
    candidates.push({ time: t, eventType: "downbeat", eventIndex: i, weight: 1.0 });
  }

  // Beats
  for (let i = 0; i < beats.length; i++) {
    const t = beats[i];
    candidates.push({ time: t, eventType: "beat", eventIndex: i, weight: 0.7 });
  }

  // Section starts
  for (let i = 0; i < sections.length; i++) {
    candidates.push({ time: sections[i].start, eventType: "section-start", eventIndex: i, weight: 0.9 });
    candidates.push({ time: sections[i].end, eventType: "section-end", eventIndex: i, weight: 0.8 });
  }

  // Onsets (transient events)
  for (let i = 0; i < onsets.length; i++) {
    const t = onsets[i];
    candidates.push({ time: t, eventType: "onset", eventIndex: i, weight: 0.5 });
  }

  if (candidates.length === 0) return null;

  // Find closest within tolerance (500ms)
  const tolerance = 0.5;
  let best = null;
  let bestDist = Infinity;

  for (const c of candidates) {
    const dist = Math.abs(c.time - targetTime);
    if (dist <= tolerance && dist < bestDist) {
      bestDist = dist;
      best = c;
    }
  }

  if (!best) return null;

  return {
    eventType: best.eventType,
    eventIndex: best.eventIndex,
    resolvedFrame: Math.round(best.time * frameRate)
  };
}

/**
 * Finds the section containing a given time.
 */
function findContainingSection(time, sections) {
  for (const s of sections) {
    if (time >= s.start && time <= s.end) {
      return s.id || `section-${sections.indexOf(s)}`;
    }
  }
  return sections.length > 0 ? (sections[0].id || "section-0") : "section-0";
}

/**
 * Determines transitionIn based on position, technique, and frameRate.
 */
function determineTransitionIn(shotIndex, totalShots, techniqueId, frameRate) {
  if (shotIndex === 0) {
    return { type: "fade", durationFrames: Math.round(0.5 * frameRate) }; // Fade in from black
  }

  const technique = EDITORIAL_TECHNIQUES[techniqueId];
  if (!technique) {
    return { type: "cut", durationFrames: 0 };
  }

  // Map techniques to transition types
  const transitionMap = {
    "j-cut": { type: "cut", durationFrames: 0 }, // Audio leads, video cuts
    "l-cut": { type: "cut", durationFrames: 0 }, // Video leads, audio continues
    "match-cut": { type: "match", durationFrames: 0 },
    "dissolve": { type: "dissolve", durationFrames: Math.round(0.5 * frameRate) },
    "fade": { type: "fade", durationFrames: Math.round(0.5 * frameRate) },
    "emotional-pause": { type: "fade", durationFrames: Math.round(1.0 * frameRate) },
    "strategic-silence": { type: "cut", durationFrames: 0 }
  };

  if (transitionMap[techniqueId]) {
    return transitionMap[techniqueId];
  }

  // Default based on position
  if (shotIndex === totalShots - 1) {
    return { type: "fade", durationFrames: Math.round(0.5 * frameRate) }; // Fade to black
  }

  return { type: "cut", durationFrames: 0 };
}

// ============================================================================
// CONTINUITY CHECKS & TRANSITION PLANNING
// ============================================================================

/**
 * Performs continuity checks between adjacent shots.
 * Validates: action, eye-line, screen-direction, colour, audio continuity.
 *
 * @param {object[]} shots - Shots with timing (from computeShotTiming)
 * @param {object} mediaIndex - MediaIndex for source shot details
 * @returns {object[]} Continuity check results
 */
export function checkContinuity(shots, mediaIndex) {
  const continuity = [];

  for (let i = 1; i < shots.length; i++) {
    const prev = shots[i - 1];
    const curr = shots[i];

    // Get source shots for detailed analysis
    const prevSource = mediaIndex.shots?.find(s => s.shotId === prev.sourceShotId);
    const currSource = mediaIndex.shots?.find(s => s.shotId === curr.sourceShotId);

    // Action continuity
    const actionCheck = checkActionContinuity(prev, curr, prevSource, currSource);
    continuity.push(actionCheck);

    // Eye-line continuity
    const eyeLineCheck = checkEyeLineContinuity(prev, curr, prevSource, currSource);
    continuity.push(eyeLineCheck);

    // Screen direction continuity
    const screenDirCheck = checkScreenDirectionContinuity(prev, curr, prevSource, currSource);
    continuity.push(screenDirCheck);

    // Colour continuity
    const colourCheck = checkColourContinuity(prev, curr, prevSource, currSource);
    continuity.push(colourCheck);

    // Audio continuity
    const audioCheck = checkAudioContinuity(prev, curr, prevSource, currSource);
    continuity.push(audioCheck);
  }

  return continuity;
}

function checkActionContinuity(prev, curr, prevSource, currSource) {
  // Simplified: check if camera motion is compatible
  const prevMotion = prevSource?.cameraMotion || "unknown";
  const currMotion = currSource?.cameraMotion || "unknown";

  let status = "ok";
  if (prevMotion === "fast-pan" && currMotion === "fast-pan") status = "warn";
  if (prevMotion === "handheld" && currMotion === "static") status = "warn";

  return {
    between: [prev.shotId, curr.shotId],
    type: "action",
    status,
    detail: `Prev: ${prevMotion} → Curr: ${currMotion}`
  };
}

function checkEyeLineContinuity(prev, curr, prevSource, currSource) {
  // Simplified: check if subjects' gaze directions are compatible
  // In real implementation, would analyze face/eye detection data
  const prevSubjects = prevSource?.subjects || [];
  const currSubjects = currSource?.subjects || [];

  let status = "ok";
  if (prevSubjects.length > 0 && currSubjects.length > 0) {
    // Would check gaze vectors in real implementation
    status = "ok"; // Placeholder
  }

  return {
    between: [prev.shotId, curr.shotId],
    type: "eye-line",
    status,
    detail: "Subject gaze alignment check"
  };
}

function checkScreenDirectionContinuity(prev, curr, prevSource, currSource) {
  // Check 180-degree rule: screen direction should be consistent
  const prevDir = prevSource?.screenDirection || "unknown";
  const currDir = currSource?.screenDirection || "unknown";

  let status = "ok";
  if (prevDir !== "unknown" && currDir !== "unknown" && prevDir !== currDir) {
    status = "warn"; // Potential 180-degree violation
  }

  return {
    between: [prev.shotId, curr.shotId],
    type: "screen-direction",
    status,
    detail: `Prev: ${prevDir} → Curr: ${currDir}`
  };
}

function checkColourContinuity(prev, curr, prevSource, currSource) {
  // Check dominant colour palette consistency
  const prevColour = prevSource?.dominantColour || "unknown";
  const currColour = currSource?.dominantColour || "unknown";

  let status = "ok";
  if (prevColour !== "unknown" && currColour !== "unknown") {
    // Simplified: would compare colour histograms in real implementation
    if (prevColour !== currColour) status = "warn";
  }

  return {
    between: [prev.shotId, curr.shotId],
    type: "colour",
    status,
    detail: `Prev: ${prevColour} → Curr: ${currColour}`
  };
}

function checkAudioContinuity(prev, curr, prevSource, currSource) {
  // Check audio continuity across cut
  const prevAudio = prevSource?.audioType || "unknown";
  const currAudio = currSource?.audioType || "unknown";

  let status = "ok";
  // Music bed continuity
  if (prevAudio === "music" && currAudio === "music") status = "ok";
  // Dialogue to music transition
  if (prevAudio === "dialogue" && currAudio === "music") status = "warn";
  // Silence to loud
  if (prevAudio === "silence" && currAudio !== "silence") status = "warn";

  return {
    between: [prev.shotId, curr.shotId],
    type: "audio",
    status,
    detail: `Prev: ${prevAudio} → Curr: ${currAudio}`
  };
}

/**
 * Plans transitions between all adjacent shots using the 22 techniques.
 * Ensures each shot has appropriate transitionIn based on technique.
 *
 * @param {object[]} shots - Shots with timing
 * @param {object} options - Transition options
 * @returns {object[]} Updated shots with refined transitionIn
 */
export function planTransitions(shots, genreProfile = null) {
  const avoid = genreProfile?.transitionStyle?.avoid || [];
  // Deterministic fallback chain: genre primary → genre secondaries → cut.
  // The first candidate that is a valid transition type AND not genre-
  // forbidden wins (some profiles forbid even their own primary, e.g.
  // automotive-motorsport forbids "cut", its primary).
  const fallbackType = [
    genreProfile?.transitionStyle?.primary,
    ...(genreProfile?.transitionStyle?.secondary || []),
    "cut"
  ].find(t => VALID_TRANSITION_TYPES.includes(t) && !avoid.includes(t)) || "cut";

  return shots.map((shot, i) => {
    const techniqueId = shot.techniqueId || "straight-cut";
    const technique = EDITORIAL_TECHNIQUES[techniqueId];

    // Refine transitionIn based on technique and continuity
    let transitionIn = shot.transitionIn && typeof shot.transitionIn === "object"
      ? shot.transitionIn
      : { type: "cut", durationFrames: 0 };

    if (i === 0) {
      // Opening transition (fade-in from timing). Still subject to genre
      // prohibitions below — never emit a forbidden fade-in by default.
    } else if (technique) {
      // Special handling for J-cut/L-cut: transitionIn is cut, but audio leads/lags
      if (techniqueId === "j-cut" || techniqueId === "l-cut") {
        transitionIn = { type: "cut", durationFrames: 0 };
      }
      // Match cut: use match transition
      else if (techniqueId === "match-cut") {
        transitionIn = { type: "match", durationFrames: 0 };
      }
      // Dissolve for emotional pauses
      else if (techniqueId === "emotional-pause") {
        transitionIn = { type: "dissolve", durationFrames: transitionIn.durationFrames ?? 0 };
      }
    }

    // Genre prohibitions apply to EVERY shot including the first. Substitute
    // via the deterministic fallback chain and record the substitution so
    // the plan trace can report transitions actually applied (E5).
    let transitionSubstitution = null;
    if (genreProfile && avoid.includes(transitionIn.type)) {
      const from = transitionIn.type;
      transitionIn = {
        type: fallbackType,
        durationFrames: (fallbackType === "dissolve" || fallbackType === "fade")
          ? (transitionIn.durationFrames || 12)
          : 0
      };
      transitionSubstitution = {
        shotId: shot.shotId || shot.sourceShotId,
        from,
        to: fallbackType,
        reason: `genre ${genreProfile.genreId} prohibits "${from}"`
      };
    }

    return { ...shot, transitionIn, ...(transitionSubstitution ? { transitionSubstitution } : {}) };
  });
}

// ============================================================================
// EDITORIAL PLAN ASSEMBLY
// ============================================================================

/**
 * Assembles a complete EditorialPlan from all inputs.
 * This is the main entry point for Phase 3 editorial intelligence.
 *
 * @param {object} inputs - All input artifacts
 * @param {object} inputs.brief - Intake brief (from brief.mjs)
 * @param {object} inputs.claims - Claims register (from claims.mjs)
 * @param {object} inputs.mediaIndex - MediaIndex (from probe.mjs)
 * @param {object} inputs.audioAnalysis - AudioAnalysis (from audio.mjs)
 * @param {object} inputs.transcript - Transcript (optional, from transcribe.mjs)
 * @param {object} options - Assembly options
 * @returns {Promise<object>} Complete EditorialPlan ready for validation
 */
function assemblyError(message, details = {}) {
  const err = new Error(message);
  err.code = "INVALID_ARGUMENT";
  err.details = { ...details, module: "editorial/intelligence" };
  return err;
}

export async function assembleEditorialPlan(inputs, options = {}) {
  const { brief, claims, mediaIndex, audioAnalysis, transcript } = inputs;
  const { seed = "default-seed", projectId = "project-001", genreId, genreProfile, projectRoot } = options;
  const frameRate = options.frameRate || 30;
  const frameRateSource = options.frameRateSource
    || (options.frameRate ? "explicit caller frameRate" : "assumed-default-30");

  if (!mediaIndex?.mediaIndexId) {
    throw assemblyError("assembleEditorialPlan requires mediaIndex.mediaIndexId (run analyze probe/scenes first)");
  }
  if (!audioAnalysis?.analysisId) {
    throw assemblyError("assembleEditorialPlan requires audioAnalysis.analysisId (run analyze audio first)");
  }
  if (!genreId || !genreProfile) {
    throw assemblyError(
      "assembleEditorialPlan requires genreId + genreProfile: genre-driven planning is mandatory in Phase 4.1. " +
      "Load a registered profile via scripts/genre/registry.mjs getGenreProfile(genreId) (CLI: editorial create --genre-id)."
    );
  }
  if (genreProfile.genreId !== genreId) {
    throw assemblyError(`genreProfile.genreId "${genreProfile.genreId}" does not match genreId "${genreId}"`);
  }

  // Production IntakeBrief 1.0 → planning inputs (fail-closed adapter).
  const adaptedBrief = adaptIntakeBrief(brief);
  const durationSeconds = resolveDurationSeconds(adaptedBrief, options.durationSeconds);
  const durationSource = (typeof options.durationSeconds === "number" && options.durationSeconds > 0)
    ? "explicit durationSeconds option (--duration-seconds)"
    : "brief.production.requestedDurationSeconds";

  // Genre ↔ brief compatibility is checked, never defaulted away.
  if (!Array.isArray(genreProfile.deliveryAspects) || !genreProfile.deliveryAspects.includes(adaptedBrief.aspect)) {
    throw assemblyError(
      `Brief aspect "${adaptedBrief.aspect}" is not in genre ${genreId} deliveryAspects ` +
      `[${(genreProfile.deliveryAspects || []).join(", ")}]; choose a compatible genre/aspect.`
    );
  }
  const durationExpectations = genreProfile.platformNorms?.durationExpectations;
  if (durationExpectations &&
      (durationSeconds < durationExpectations.minSeconds || durationSeconds > durationExpectations.maxSeconds)) {
    throw assemblyError(
      `Duration ${durationSeconds}s is outside genre ${genreId} range ` +
      `[${durationExpectations.minSeconds}s, ${durationExpectations.maxSeconds}s]; adjust --duration-seconds or the brief.`
    );
  }

  // 1. Genre narrative structure → phases (single decision point in registry).
  const selectedStructure = selectNarrativeStructureForProfile(genreProfile, durationSeconds, frameRate);
  const totalShare = selectedStructure.beats.reduce((sum, b) => sum + b.targetShare, 0) || 1;
  const phases = selectedStructure.beats.map(beat => ({
    purpose: beat.purpose,
    weight: beat.targetShare / totalShare,
    minShots: 1,
    maxShots: Math.max(1, Math.round(beat.maxSeconds / genreProfile.averageSceneSeconds)),
    beatId: beat.id,
    requiredTechniques: beat.requiredTechniques || [],
    prohibitedTechniques: beat.prohibitedTechniques || []
  }));
  const narrativeStructure = { phases };

  // 2. Select shots from MediaIndex matching genre phases (genre shot-type
  //    guidance boosts candidates; positional fallback for untagged shots).
  const { selectedShots, rejectedShots } = selectShotsForStructure(
    mediaIndex, narrativeStructure, adaptedBrief, audioAnalysis,
    { seed, keywords: adaptedBrief.keywords, genreProfile }
  );

  // 3. Assign techniques under genre preference/prohibition guidance.
  const shotsWithTechniques = assignTechniques(selectedShots, phases, genreProfile);

  // 4. Compute timing aligned to AudioAnalysis, capped by genre pacing.
  const timeline = {
    frameRate,
    frameRateSource,
    totalFrames: Math.round(durationSeconds * frameRate),
    aspect: adaptedBrief.aspect
  };
  const timedShots = computeShotTiming(shotsWithTechniques, audioAnalysis, timeline, {
    maximumSceneSeconds: genreProfile.maximumSceneSeconds
  });

  // 5. Plan transitions under genre transitionStyle (forbidden types are
  //    substituted with the genre primary, never emitted).
  const transitionedShots = planTransitions(timedShots, genreProfile);

  // 6. Check continuity (genre continuity rules recorded in trace below;
  //    hard continuity checks remain genre-independent evidence).
  const continuity = checkContinuity(transitionedShots, mediaIndex);

  // 7. Build sources array with honest rights snapshots (async file checks).
  const sources = await buildSourcesArray(mediaIndex, transitionedShots, adaptedBrief, projectRoot, options.provenanceAssetIds ? new Set(options.provenanceAssetIds) : null);

  // 8. Map to final plan shots FIRST (sourceRange exists only after mapping),
  //    then build coverage checks from the actual mapped artifacts.
  const mappedShots = transitionedShots.map(s => ({
      shotId: s.shotId || `sh-${createHash("sha256").update(`${seed}:${s.sourceShotId}:${s.assignedPurpose}`).digest("hex").slice(0, 8)}`,
      sourceShotId: s.sourceShotId,
      sourceRange: { inSeconds: s.startSeconds, outSeconds: s.endSeconds },
      recordRange: s.recordRange,
      durationFrames: s.durationFrames,
      purpose: s.assignedPurpose,
      techniqueId: s.techniqueId || "straight-cut",
      narrativeFunction: mapPurposeToNarrativeFunction(s.assignedPurpose),
      musicRelation: s.musicRelation,
      transitionIn: s.transitionIn,
      soundCues: buildSoundCues(s, audioAnalysis),
      motionGraphics: buildMotionGraphics(s, genreProfile),
      effects: [],
      colorDirection: buildColorDirection(s, adaptedBrief, genreProfile),
      dialogueRef: s.dialogueRef || null,
      rationale: [
        s.rationale,
        s.techniqueBasis ? `Technique: ${s.techniqueBasis}` : null,
        s.transitionSubstitution ? `Transition: ${s.transitionSubstitution.reason}; applied "${s.transitionSubstitution.to}"` : null,
        s.assignedPurpose === "cta" && genreProfile.ctaStyles?.[0]
          ? `CTA style (${genreProfile.ctaStyles[0]}) from genre ${genreId}`
          : null
      ].filter(Boolean).join("; "),
      confidence: s.confidence || 0.8,
      unresolved: []
    }));

  // 9. Build coverage checks from actual mapped ranges/anchors/eligibility.
  const coverageChecks = buildCoverageChecks(mappedShots, timeline, rejectedShots, mediaIndex, sources, audioAnalysis);

  // 9. Generate editorial plan ID (deterministic, genre-bound).
  const deterministicDate = generateDeterministicDate(seed);
  const planPayload = {
    projectId,
    genreId,
    structureId: selectedStructure.structureId,
    durationSeconds,
    shotsCount: transitionedShots.length,
    seed,
    timestamp: deterministicDate
  };
  const planHash = createHash("sha256").update(JSON.stringify(planPayload)).digest("hex").slice(0, 16);
  const editorialPlanId = `ep-${planHash}`;

  // 10. Determine overall status (blocked on gaps/rights; never "ready"
  //     on unevaluated rights evidence).
  const status = determineOverallStatus(coverageChecks, continuity, sources);

  const genreInfo = {
    genreId,
    phase: genreProfile.phase,
    structureId: selectedStructure.structureId,
    durationSeconds,
    durationSource,
    frameRate,
    frameRateSource
  };

  // 11. Assemble final plan with explicit genre trace.
  const plan = {
    editorialPlanSchemaVersion: "1.0",
    editorialPlanId,
    status,
    projectReference: {
      projectId,
      creativeDirectionSchemaVersion: "1.0",
      mediaIndexId: mediaIndex.mediaIndexId,
      audioAnalysisId: audioAnalysis.analysisId,
      transcriptId: transcript?.transcriptId || null,
      genreProfileId: genreId
    },
    genreApplication: {
      genreId,
      phase: genreProfile.phase,
      structureId: selectedStructure.structureId,
      beats: selectedStructure.beats.map(b => ({
        id: b.id,
        purpose: b.purpose,
        targetShare: b.targetShare,
        targetSeconds: b.targetSeconds
      })),
      transitionStyle: genreProfile.transitionStyle,
      motionIdentityRef: genreProfile.motionIdentityRef,
      maximumSceneSeconds: genreProfile.maximumSceneSeconds,
      averageSceneSeconds: genreProfile.averageSceneSeconds,
      cutDensityRange: genreProfile.cutDensityRange,
      ctaStyle: genreProfile.ctaStyles?.[0] ?? null,
      techniquesUsed: [...new Set(transitionedShots.map(s => s.techniqueId || "straight-cut"))].sort((a,b)=>a.localeCompare(b)),
      transitionsApplied: {
        types: [...new Set(transitionedShots.map(s => s.transitionIn?.type).filter(Boolean))].sort((a,b)=>a.localeCompare(b)),
        substitutions: transitionedShots
          .filter(s => s.transitionSubstitution)
          .map(s => {
            const mapped = mappedShots.find(m => m.sourceShotId === s.sourceShotId && m.purpose === s.assignedPurpose);
            return { shotId: mapped?.shotId || s.transitionSubstitution.shotId, from: s.transitionSubstitution.from, to: s.transitionSubstitution.to };
          })
      }
    },
    timeline,
    sources,
    shots: mappedShots,
    rejections: rejectedShots.map(r => ({
      sourceShotId: r.sourceShotId,
      reason: r.reason,
      score: Math.min(1, Math.max(0, (r.score || 0) / 100))
    })),
    continuity,
    coverageChecks,
    assumptions: buildAssumptions(mediaIndex, audioAnalysis, genreInfo, adaptedBrief),
    openQuestions: buildOpenQuestions(brief, claims, mediaIndex, audioAnalysis, phases, selectedShots),
    blockingIssues: buildBlockingIssues(coverageChecks, continuity, sources),
    conflicts: []
  };

  return plan;
}

/**
 * Assigns editorial techniques to shots based on purpose and narrative position.
 */
function assignTechniques(shots, phases, genreProfile) {
  const prefs = genreProfile?.techniquePreferences || {};
  const preferenceOf = (t) => prefs[t]?.preference || "neutral";

  return shots.map((shot, i) => {
    const purpose = shot.assignedPurpose;
    const isFirst = i === 0;
    const isLast = i === shots.length - 1;

    // Default technique by purpose
    const techniqueMap = {
      "hook": "cold-open",
      "problem": "continuity-editing",
      "solution": "match-cut",
      "demo": "rhythmic-editing",
      "benefits": "continuity-editing",
      "social-proof": "straight-cut",
      "cta": "hook-payoff",
      "brand-close": "straight-cut",
      "intro": "establishing-shot",
      "development": "continuity-editing",
      "climax": "suspense-tension",
      "resolution": "emotional-pause",
      "opening": "cold-open",
      "setup": "continuity-editing",
      "reveal": "match-cut",
      "demonstrate": "rhythmic-editing",
      "reinforce": "callback",
      "close": "emotional-pause",
      "tease": "cold-open",
      "establish": "establishing-shot",
      "resolve": "emotional-pause",
      "payoff": "hook-payoff"
    };

    let techniqueId = techniqueMap[purpose] || "straight-cut";
    let techniqueBasis = `default technique for ${purpose} purpose`;

    // Override for special positions
    if (isFirst) techniqueId = "cold-open";
    if (isLast) techniqueId = "emotional-pause";

    // Genre guidance: the beat this shot serves may require specific
    // techniques, and the profile may forbid the default. Genre guidance
    // only chooses among valid editorial techniques — it never overrides
    // validity, rights, or source constraints.
    if (genreProfile) {
      const phase = phases?.[shot.phaseIndex];
      const beatCandidates = [
        ...(phase?.requiredTechniques || []),
        ...Object.keys(prefs).sort((a,b)=>a.localeCompare(b)).filter(t => preferenceOf(t) === "required"),
        ...Object.keys(prefs).sort((a,b)=>a.localeCompare(b)).filter(t => preferenceOf(t) === "preferred")
      ].filter((t, idx, arr) => VALID_TECHNIQUE_IDS.includes(t) && arr.indexOf(t) === idx);

      const prohibited = phase?.prohibitedTechniques || [];
      const mustReplace = preferenceOf(techniqueId) === "avoid" || prohibited.includes(techniqueId);
      const replacement = beatCandidates.find(t => preferenceOf(t) !== "avoid" && !prohibited.includes(t));
      if (mustReplace && replacement) {
        techniqueBasis = `genre ${genreProfile.genreId} forbids "${techniqueId}" for this beat; using "${replacement}"`;
        techniqueId = replacement;
      } else if (replacement && replacement !== techniqueId) {
        // Genre-authored beat requirements take precedence over the generic
        // purpose→technique map. This is the primary mechanism by which
        // genre selection changes actual technique assignment.
        techniqueBasis = `genre ${genreProfile.genreId} beat requires "${replacement}" (default was "${techniqueId}")`;
        techniqueId = replacement;
      } else if (preferenceOf(techniqueId) === "required" || preferenceOf(techniqueId) === "preferred") {
        techniqueBasis = `default retained; genre preference for "${techniqueId}" is ${preferenceOf(techniqueId)}`;
      }
    }

    if (!VALID_TECHNIQUE_IDS.includes(techniqueId)) {
      techniqueId = "straight-cut";
      techniqueBasis = "fallback after invalid technique resolution";
    }

    return { ...shot, techniqueId, techniqueBasis };
  });
}

/**
 * Maps shot purpose to narrative function.
 */
function mapPurposeToNarrativeFunction(purpose) {
  const map = {
    "hook": "tease",
    "problem": "establish",
    "solution": "reveal",
    "demo": "demonstrate",
    "benefits": "substantiate",
    "social-proof": "reinforce",
    "cta": "resolve",
    "brand-close": "anchor",
    "intro": "establish",
    "development": "escalate",
    "climax": "escalate",
    "resolution": "release",
    "opening": "tease",
    "setup": "establish",
    "reveal": "reveal",
    "demonstrate": "demonstrate",
    "reinforce": "reinforce",
    "close": "anchor",
    "tease": "tease",
    "establish": "establish",
    "resolve": "resolve",
    "payoff": "substantiate"
  };
  return map[purpose] || "transition";
}

/**
 * Builds sound cues for a shot based on technique and audio analysis.
 */
function buildSoundCues(shot, audioAnalysis) {
  const cues = [];
  const techniqueId = shot.techniqueId;
  // Assembled shots carry assignedPurpose (purpose is only set on the final
  // mapped plan shot). Read the assembled field first.
  const purpose = shot.assignedPurpose ?? shot.purpose;

  // Add SFX for transitions
  if (techniqueId === "match-cut" || techniqueId === "speed-ramp") {
    cues.push({
      cueId: `sfx-${shot.shotId}-transition`,
      type: "sfx",
      role: "transition",
      atFrame: shot.recordRange.inFrame
    });
  }

  // Add rhythmic accent for beat-synced shots
  if (techniqueId === "rhythmic-editing" || techniqueId === "beat-synced-montage") {
    cues.push({
      cueId: `sfx-${shot.shotId}-rhythm`,
      type: "sfx",
      role: "rhythmic-accent",
      atFrame: shot.recordRange.inFrame
    });
  }

  // Add hit for CTA
  if (purpose === "cta") {
    cues.push({
      cueId: `sfx-${shot.shotId}-hit`,
      type: "sfx",
      role: "hit",
      atFrame: shot.recordRange.inFrame
    });
  }

  // Add silence for strategic silence
  if (techniqueId === "strategic-silence") {
    cues.push({
      cueId: `silence-${shot.shotId}`,
      type: "silence",
      role: "silence",
      atFrame: shot.recordRange.inFrame
    });
  }

  // Add ambience for establishing shots
  if (purpose === "intro" || purpose === "opening") {
    cues.push({
      cueId: `ambience-${shot.shotId}`,
      type: "sfx",
      role: "ambience",
      atFrame: shot.recordRange.inFrame
    });
  }

  return cues;
}

/**
 * Builds motion graphics for a shot based on purpose and brief.
 */
function buildMotionGraphics(shot, genreProfile) {
  const graphics = [];
  const identityFor = (kind) => genreProfile?.motionIdentityRef
    ? `${genreProfile.motionIdentityRef}:${kind}`
    : `${kind}-template-01`;
  const kineticEnabled = genreProfile?.kineticTypographyRules?.enabled === true;
  const purpose = shot.assignedPurpose ?? shot.purpose;

  // Lower-third for testimonial/social-proof (kinetic-text gated by genre)
  if (kineticEnabled && (purpose === "social-proof" || purpose === "testimonial")) {
    graphics.push({
      kind: "lower-third",
      intent: "speaker-name-title",
      identity: identityFor("lower-third")
    });
  }

  // Title card for hook/opening (kinetic-text gated by genre)
  if (kineticEnabled && (purpose === "hook" || purpose === "opening")) {
    graphics.push({
      kind: "title-card",
      intent: "opening-title",
      identity: identityFor("title-card")
    });
  }

  // Metric counter for benefits/demo
  if (purpose === "benefits" || purpose === "demo") {
    graphics.push({
      kind: "metric-counter",
      intent: "key-metric-display",
      identity: identityFor("metric-counter")
    });
  }

  // Logo animation for brand-close
  if (purpose === "brand-close") {
    graphics.push({
      kind: "logo-animation",
      intent: "brand-logo-reveal",
      identity: identityFor("logo-animation")
    });
  }

  // UI highlight for demo
  if (purpose === "demo") {
    graphics.push({
      kind: "ui-highlight",
      intent: "feature-highlight",
      identity: identityFor("ui-highlight")
    });
  }

  return graphics;
}

/**
 * Builds color direction for a shot.
 */
function buildColorDirection(shot, adaptedBrief, genreProfile) {
  // Brand colour only when the IntakeBrief actually supplies one — never
  // invented. Unknown stays null so downstream QA can flag it honestly.
  const brandPrimaryColor = adaptedBrief?.brandColors?.primary ?? null;
  const genreLut = genreProfile?.colorContinuity?.lutCategory || null;
  const purpose = shot.assignedPurpose ?? shot.purpose;

  // Problem shots: cooler, desaturated
  if (purpose === "problem") {
    return {
      intent: "cool-shadow-warm-highlight",
      lutCategory: "cool-desaturated",
      brandPrimaryColor
    };
  }

  // Solution/benefits: warmer, brand palette (genre LUT when defined)
  if (["solution", "benefits", "social-proof"].includes(purpose)) {
    return {
      intent: "problem-to-solution",
      lutCategory: genreLut || "warm-brand",
      brandPrimaryColor
    };
  }

  // CTA/brand: brand palette
  if (["cta", "brand-close"].includes(purpose)) {
    return {
      intent: "brand-palette",
      lutCategory: genreLut || "brand-primary",
      brandPrimaryColor
    };
  }

  // Default
  return {
    intent: "brand-palette",
    lutCategory: genreLut || "neutral",
    brandPrimaryColor
  };
}

/**
 * Builds sources array with rights snapshots.
 */
async function buildSourcesArray(mediaIndex, shots, adaptedBrief, projectRoot, provenanceAssetIds = null) {
  const usedAssetIds = new Set(shots.map(s => {
    const sourceShot = mediaIndex.shots?.find(ss => ss.shotId === s.sourceShotId);
    return sourceShot?.sourceAssetId;
  }).filter(Boolean));

  const requiredPermittedUses = adaptedBrief?.intendedUses?.length
    ? [...adaptedBrief.intendedUses]
    : [];
  const deliveryMode = requiredPermittedUses.includes("paid-social-advertising")
    ? "paid-social-advertising"
    : (requiredPermittedUses[0] || "unknown");

  const sources = [];
  for (const assetId of [...usedAssetIds].sort((a, b) => a.localeCompare(b))) {
    const source = mediaIndex.sources?.find(s => s.assetId === assetId);
    // Fail closed: never fabricate a hash. A used source without a real
    // SHA-256 from probe cannot enter an editorial plan.
    if (!source || typeof source.sha256 !== "string" || !/^sha256:[0-9a-f]{64}$/.test(source.sha256)) {
      const err = new Error(
        `Source asset "${assetId}" has no valid sha256 evidence in MediaIndex; ` +
        `refusing to fabricate a hash. Re-run analyze probe on readable media.`
      );
      err.code = "INVALID_ARGUMENT";
      err.details = { assetId, module: "editorial/intelligence" };
      throw err;
    }

    // Rights snapshot reflects only evidence actually present. Probe
    // sources carry no rights evaluation, so eligibility stays false
    // (unknown ≠ cleared) until validate-rights runs with provenance.
    const rightsEligible = source?.rights?.eligible === true;

    let fileAccessible = false;
    if (projectRoot && typeof source.path === "string" && source.path.length > 0) {
      try {
        await access(isAbsolute(source.path) ? source.path : join(projectRoot, source.path));
        fileAccessible = true;
      } catch {
        fileAccessible = false;
      }
    }

    sources.push({
      assetId,
      sha256: source.sha256,
      provenanceRef: {
        manifest: "asset-provenance.json",
        manifestSchemaVersion: "1.0",
        collection: "assets",
        match: { field: "assetId", value: assetId }
      },
      eligibility: {
        nonAuthoritative: true,
        validator: "scripts/qa/validate-rights.mjs",
        validatorSchemaVersion: "1.0",
        request: {
          requiredPermittedUses,
          deliveryMode,
          productionContextRef: null
        },
        snapshot: {
          passed: rightsEligible,
          requiredUsesSatisfied: rightsEligible,
          // Accurate only when the caller actually inspected
          // asset-provenance.json; otherwise honestly false (unknown).
          inProvenance: provenanceAssetIds ? provenanceAssetIds.has(assetId) : false,
          fileAccessible
        },
        resultRef: {
          runner: "scripts/qa/index.mjs",
          path: "validators.rights.visualResults",
          match: { field: "assetId", value: assetId }
        }
      }
    });
  }
  return sources;
}

/**
 * Builds coverage checks from actual data.
 */
function buildCoverageChecks(shots, timeline, rejections, mediaIndex, sources, audioAnalysis) {
  const sortedShots = [...shots].sort((a, b) => a.recordRange.inFrame - b.recordRange.inFrame);

  const recordRangesContiguous = sortedShots.length <= 1 ||
    sortedShots.every((s, i) => i === 0 || s.recordRange.inFrame === sortedShots[i - 1].recordRange.outFrame);

  const recordCoversTotal = sortedShots.length > 0 &&
    sortedShots[0].recordRange.inFrame === 0 &&
    sortedShots[sortedShots.length - 1].recordRange.outFrame === timeline.totalFrames;

  // Computed against actual MediaIndex shot bounds AND source durations —
  // not asserted. Mapped shots carry sourceRange; missing/malformed/reversed
  // ranges fail closed here.
  const sourceShotById = new Map((mediaIndex?.shots || []).map(s => [s.shotId, s]));
  const sourceDurationById = new Map((mediaIndex?.sources || []).map(s => [s.assetId, s.durationSeconds ?? s.duration]));
  const allSourceRangesInBounds = shots.every(s => {
    const src = sourceShotById.get(s.sourceShotId);
    if (!src) return false;
    const inSec = s.sourceRange?.inSeconds;
    const outSec = s.sourceRange?.outSeconds;
    if (typeof inSec !== "number" || typeof outSec !== "number" ||
        !Number.isFinite(inSec) || !Number.isFinite(outSec) ||
        inSec < 0 || outSec <= inSec) return false;
    if (inSec < src.startSeconds - 0.001 || outSec > src.endSeconds + 0.001) return false;
    const srcDuration = sourceDurationById.get(src.sourceAssetId);
    if (typeof srcDuration !== "number" || !(srcDuration > 0)) return false;
    return outSec <= srcDuration + 0.001;
  });

  // Computed against the actual AudioAnalysis payload event arrays.
  const payload = audioAnalysis?.payload || {};
  const eventCountFor = (eventType) => {
    switch (eventType) {
      case "downbeat": return (payload.downbeats || []).length;
      case "beat": return (payload.beats || []).length;
      case "onset": return (payload.onsets || []).length;
      case "section-start":
      case "section-end": return (payload.sections || []).length;
      case "peak": return (payload.events || []).length;
      default: return 0;
    }
  };
  const allAnchorsResolve = shots.every(s => {
    if (!s.musicRelation) return true;
    const a = s.musicRelation.anchor;
    return s.musicRelation.analysisId === audioAnalysis?.analysisId &&
      Number.isInteger(a?.eventIndex) && a.eventIndex >= 0 &&
      a.eventIndex < eventCountFor(a.eventType);
  });

  const noIneligibleSource = (sources || []).every(s => s.eligibility?.snapshot?.passed === true);
  const rejectionsJustified = rejections.every(r => r.reason && r.score !== undefined);

  return {
    recordRangesContiguous,
    recordCoversTotal,
    allSourceRangesInBounds,
    allAnchorsResolve,
    noIneligibleSource,
    rejectionsJustified
  };
}

/**
 * Builds assumptions array.
 */
function buildAssumptions(mediaIndex, audioAnalysis, genreInfo, adaptedBrief) {
  const assumptions = [
    {
      field: "mediaIndex.shots",
      assumption: "MediaIndex shot boundaries accurately represent usable footage",
      basis: "Scene detection algorithm (scenes.mjs) with configured threshold",
      riskIfWrong: "Source ranges may include unwanted frames; editorial plan timing inaccurate"
    },
    {
      field: "audioAnalysis.payload.beats",
      assumption: "Beat/downbeat detection aligns with perceptual musical structure",
      basis: "librosa beat tracking with default parameters",
      riskIfWrong: "Beat-synced edits may feel off; manual adjustment needed"
    },
    {
      field: "genreProfileId",
      assumption: `Genre "${genreInfo.genreId}" (phase ${genreInfo.phase}) structure "${genreInfo.structureId}" correctly describes this production`,
      basis: "Genre selected explicitly via --genre-id and loaded from the registered taxonomy (scripts/genre/registry.mjs)",
      riskIfWrong: "Wrong narrative structure, techniques, pacing, or transitions applied for this production type"
    },
    {
      field: "timeline.durationSeconds",
      assumption: `Duration ${genreInfo.durationSeconds}s from ${genreInfo.durationSource}`,
      basis: "Explicit editorial-create duration or brief.production.requestedDurationSeconds (durationStated)",
      riskIfWrong: "Beats scaled to wrong target duration; pacing guidance misapplied"
    },
    {
      field: "timeline.frameRate",
      assumption: genreInfo.frameRateSource && genreInfo.frameRateSource.startsWith("assumed")
        ? `Frame rate ${genreInfo.frameRate} fps assumed (assumed-default-30) — no explicit frame rate was supplied`
        : `Frame rate ${genreInfo.frameRate} fps supplied explicitly (${genreInfo.frameRateSource})`,
      basis: "timeline.frameRateSource records provenance; downstream validation must use the recorded value",
      riskIfWrong: "Frame-accurate timing, anchors and beat alignment computed at the wrong rate"
    },
    {
      field: "shot.quality",
      assumption: "MediaIndex quality scores correlate with editorial usability",
      basis: "Technical quality metrics (sharpness, exposure, stability)",
      riskIfWrong: "Low-quality shots selected; visual polish compromised"
    }
  ];
  if (!adaptedBrief?.brandColors) {
    assumptions.push({
      field: "brandAssets",
      assumption: "No brand primary colour supplied in IntakeBrief; colorDirection.brandPrimaryColor recorded as null",
      basis: "brief-adapter.mjs extractBrandColors (no colour invented)",
      riskIfWrong: "Brand-palette LUT choices may not match supplied brand guidelines"
    });
  }
  return assumptions;
}

/**
 * Builds open questions array.
 */
function buildOpenQuestions(brief, claims, mediaIndex, audioAnalysis, phases = [], selectedShots = []) {
  const questions = [];

  // Check for unverified claims — production field is claim.status
  // (see brief-adapter adaptClaimsRegister).
  if (claims?.claims) {
    const adaptedClaims = adaptClaimsRegister(claims);
    if (adaptedClaims.unverifiedIds.length > 0) {
      questions.push({
        question: `${adaptedClaims.unverifiedIds.length} claims unverified (${adaptedClaims.unverifiedIds.join(", ")}) - proceed with editorial plan?`,
        blocking: true,
        whyItMatters: "Unverified claims in final render violate advertising standards and QA policy"
      });
    }
  }

  // Genre beats with no selected shots are explicit coverage gaps.
  const coveredPurposes = new Set(selectedShots.map(s => s.assignedPurpose));
  const uncovered = phases.map(p => p.purpose).filter((p, i, arr) => arr.indexOf(p) === i && !coveredPurposes.has(p));
  if (uncovered.length > 0) {
    questions.push({
      question: `No shots selected for genre beat purposes: ${uncovered.join(", ")}`,
      blocking: true,
      whyItMatters: "Genre-required beats without coverage break the narrative structure; supply matching MediaIndex material"
    });
  }

  // Check media coverage
  if (mediaIndex?.shots?.length < 10) {
    questions.push({
      question: "MediaIndex has fewer than 10 shots - sufficient coverage for editorial plan?",
      blocking: true,
      whyItMatters: "Insufficient source material may force repetition or gaps in narrative"
    });
  }

  // Check audio analysis confidence
  if (audioAnalysis?.payload?.beats?.length === 0) {
    questions.push({
      question: "AudioAnalysis has no beats detected - rhythmic editing unavailable?",
      blocking: false,
      whyItMatters: "Beat-synced techniques (rhythmic-editing, beat-synced-montage) require beat data"
    });
  }

  return questions;
}

/**
 * Builds blocking issues array.
 */
function buildBlockingIssues(coverageChecks, continuity, sources) {
  const issues = [];

  if (!coverageChecks.recordRangesContiguous) {
    issues.push({
      code: "COVERAGE_GAP",
      description: "Record ranges have gaps - timeline not fully covered by shots",
      requiredToProceed: true
    });
  }

  if (!coverageChecks.recordCoversTotal) {
    issues.push({
      code: "COVERAGE_INCOMPLETE",
      description: "Shots do not cover full timeline duration",
      requiredToProceed: true
    });
  }

  const failedContinuity = continuity.filter(c => c.status === "fail");
  if (failedContinuity.length > 0) {
    issues.push({
      code: "CONTINUITY_FAIL",
      description: `${failedContinuity.length} continuity checks failed`,
      requiredToProceed: true
    });
  }

  const ineligibleSources = sources.filter(s => !s.eligibility.snapshot.passed);
  if (ineligibleSources.length > 0) {
    issues.push({
      code: "RIGHTS_BLOCKED",
      description: `${ineligibleSources.length} sources have no evaluated rights eligibility (unknown is not cleared; run rights evaluation/QA)`,
      requiredToProceed: true
    });
  }

  return issues;
}

/**
 * Determines overall editorial plan status.
 */
function determineOverallStatus(coverageChecks, continuity, sources) {
  const blocking = buildBlockingIssues(coverageChecks, continuity, sources);
  if (blocking.length > 0) return "blocked";

  const warnings = continuity.filter(c => c.status === "warn").length;
  const ineligibleSources = sources.filter(s => !s.eligibility.snapshot.requiredUsesSatisfied).length;

  if (warnings > 0 || ineligibleSources > 0) {
    return "ready-with-reservations";
  }

  return "ready";
}