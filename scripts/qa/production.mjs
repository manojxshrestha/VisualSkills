/**
 * Unified Production QA — evidence-based readiness for the CLI pipeline.
 *
 * Validates the real production artefacts
 * (IntakeBrief → Claims → MediaIndex → AudioAnalysis → Genre → EditorialPlan)
 * by independently recomputing every claim the EditorialPlan makes:
 * genre taxonomy membership and trace accuracy, source ranges, audio
 * anchors, claims status, rights evidence, coverage assertions, and the
 * plan's own readiness status. A plan that asserts `ready`, full coverage,
 * or cleared rights without evidence behind it is reported, not believed.
 *
 * Report contract: qaReportSchemaVersion "1.1" (1.1 binds media-byte
 * fingerprints; 1.0 reports fail freshness closed). Deterministic: no
 * timestamps, no absolute paths, stable finding order. Readiness is a
 * pure function of findings (see computeReadiness) — the single readiness
 * policy for the production pipeline.
 *
 * Legacy prompt-workflow QA (`scripts/qa/index.mjs` runQA over
 * storyboard/production-spec/claim-registry/video artefacts) is a separate
 * scope and is NOT executed here; the report says so explicitly instead of
 * implying a pass.
 *
 * @module scripts/qa/production
 */

import { readFile, realpath } from "node:fs/promises";
import { createReadStream } from "node:fs";
import { createHash } from "node:crypto";
import { join, relative, isAbsolute, resolve, sep } from "node:path";
import { validateEditorialPlan, validateEditorialPlanAgainstMediaIndex, validateEditorialPlanAgainstAudioAnalysis } from "../editorial/validate-editorial.mjs";
import { validateMediaIndex, generateMediaIndexId } from "../analyze/probe.mjs";
import { validateAudioAnalysis } from "../analyze/audio.mjs";
import { validateBrief } from "../cli/brief.mjs";
import { validateClaimsRegister } from "../cli/claims.mjs";
import { adaptIntakeBrief, adaptClaimsRegister } from "../editorial/brief-adapter.mjs";
import { getGenreProfile, validateGenreProfile, selectNarrativeStructureForProfile, GENRE_TAXONOMY } from "../genre/registry.mjs";

export const QA_REPORT_SCHEMA_VERSION = "1.1";

/**
 * Central readiness policy (single source of truth):
 * - any error finding  -> "blocked"
 * - else any warning   -> "ready-with-warnings"
 * - else               -> "ready"
 * Info findings never block. Warnings never override errors.
 */
export function computeReadiness(findings) {
  if (findings.some(f => f.severity === "error")) return "blocked";
  if (findings.some(f => f.severity === "warning")) return "ready-with-warnings";
  return "ready";
}

function relPath(projectRoot, p) {
  if (!p) return null;
  const abs = isAbsolute(p) ? p : join(projectRoot, p);
  return relative(projectRoot, abs);
}

async function loadJSONFile(absPath) {
  const raw = await readFile(absPath, "utf8");
  return JSON.parse(raw);
}

/**
 * Streaming SHA-256 of a file's actual bytes. Never loads whole media
 * into memory; never trusts a digest written in JSON.
 */
export async function streamSha256File(absPath) {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(absPath)) {
    hash.update(chunk);
  }
  return `sha256:${hash.digest("hex")}`;
}

/**
 * Resolves a production-relative source path with containment enforced on
 * the REAL path (symlinks resolved): the file must live under the real
 * project root. Throws coded errors distinguishing missing / inaccessible /
 * escape so findings can state exactly what the evidence supports.
 */
export async function resolveContainedFile(projectRoot, relOrAbs) {
  const candidate = isAbsolute(relOrAbs) ? relOrAbs : join(projectRoot, relOrAbs);
  let realRoot;
  try {
    realRoot = await realpath(projectRoot);
  } catch {
    realRoot = resolve(projectRoot);
  }
  let realFile;
  try {
    realFile = await realpath(candidate);
  } catch (e) {
    const err = new Error(e.message);
    err.kind = e.code === "ENOENT" ? "missing" : "inaccessible";
    err.causeCode = e.code;
    throw err;
  }
  if (realFile !== realRoot && !realFile.startsWith(realRoot + sep)) {
    const err = new Error(`Path escapes production root: ${relOrAbs}`);
    err.kind = "escape";
    throw err;
  }
  return realFile;
}

/** Deterministic JSON serialization with recursively sorted keys. */
function stableStringify(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  const keys = Object.keys(value).sort((a, b) => a.localeCompare(b));
  return `{${keys.map(k => `${JSON.stringify(k)}:${stableStringify(value[k])}`).join(",")}}`;
}

function sha256OfText(text) {
  return `sha256:${createHash("sha256").update(text).digest("hex")}`;
}

/**
 * Loads asset-provenance.json records by assetId (full records, not just
 * IDs). Returns {records: Map, fingerprint} — fingerprint is the file's
 * SHA-256 when present, else null.
 */
async function loadProvenanceRecords(projectRoot) {
  const provPath = join(projectRoot, "asset-provenance.json");
  try {
    const sha256 = await streamSha256File(provPath);
    const doc = await loadJSONFile(provPath);
    const records = new Map();
    for (const a of Array.isArray(doc.assets) ? doc.assets : []) {
      if (a && typeof a.assetId === "string") records.set(a.assetId, a);
    }
    return { records, fingerprint: { path: "asset-provenance.json", sha256 } };
  } catch {
    return { records: new Map(), fingerprint: null };
  }
}

/**
 * Runs production QA over loaded artefacts.
 * @param {object} options
 * @param {string} options.projectRoot
 * @param {string} options.planPath
 * @param {string} options.mediaIndexPath
 * @param {string} options.audioAnalysisPath
 * @param {string} [options.briefPath]
 * @param {string} [options.claimsPath]
 * @param {string} [options.manifestPath]
 * @returns {Promise<object>} Deterministic QA report
 */
export async function runProductionQA(options) {
  const { projectRoot, planPath, mediaIndexPath, audioAnalysisPath, briefPath, claimsPath, manifestPath } = options;
  if (!projectRoot || !planPath || !mediaIndexPath || !audioAnalysisPath) {
    const err = new Error("runProductionQA requires projectRoot, planPath, mediaIndexPath and audioAnalysisPath");
    err.code = "INVALID_ARGUMENT";
    throw err;
  }

  const findings = [];
  const add = (severity, category, title, explanation, extra = {}) => {
    findings.push({
      severity,
      category,
      title,
      explanation,
      artifact: extra.artifact ?? null,
      subject: extra.subject ?? null,
      expected: extra.expected ?? null,
      actual: extra.actual ?? null,
      evidence: extra.evidence ?? [],
      action: extra.action ?? null
    });
  };

  const abs = (p) => isAbsolute(p) ? resolve(p) : join(projectRoot, p);

  // ---- Load artefacts (failures become blocked-evidence findings) ----
  let plan = null, mediaIndex = null, audioAnalysis = null, brief = null, claims = null;
  try {
    plan = await loadJSONFile(abs(planPath));
  } catch (e) {
    add("error", "io", "EditorialPlan unreadable", `Cannot load EditorialPlan: ${e.message}`, { artifact: "plan", actual: relPath(projectRoot, planPath) });
  }
  if (!briefPath) {
    add("error", "evidence", "Brief evidence missing", "No IntakeBrief supplied (--brief): production readiness cannot be established without the brief", { artifact: "brief", action: "Pass --brief=<path to validated intake.json>" });
  } else {
    try { brief = await loadJSONFile(abs(briefPath)); }
    catch (e) { add("error", "io", "IntakeBrief unreadable", `Cannot load IntakeBrief: ${e.message}`, { artifact: "brief" }); }
  }
  if (!claimsPath) {
    add("error", "evidence", "Claims evidence missing", "No claims register supplied (--claims): claim status cannot be verified", { artifact: "claims", action: "Pass --claims=<path to claims-register.json>" });
  } else {
    try { claims = await loadJSONFile(abs(claimsPath)); }
    catch (e) { add("error", "io", "Claims register unreadable", `Cannot load claims register: ${e.message}`, { artifact: "claims" }); }
  }
  try {
    mediaIndex = await loadJSONFile(abs(mediaIndexPath));
  } catch (e) {
    add("error", "io", "MediaIndex unreadable", `Cannot load MediaIndex: ${e.message}`, { artifact: "mediaIndex" });
  }
  try {
    audioAnalysis = await loadJSONFile(abs(audioAnalysisPath));
  } catch (e) {
    add("error", "io", "AudioAnalysis unreadable", `Cannot load AudioAnalysis: ${e.message}`, { artifact: "audioAnalysis" });
  }

  // ---- Individual schema validation ----
  if (plan) {
    const v = validateEditorialPlan(plan, abs(planPath));
    for (const msg of v.valid ? [] : v.errors) {
      add("error", "schema", "EditorialPlan structural validation failed", msg, { artifact: "plan" });
    }
  }
  let adaptedBrief = null;
  if (brief) {
    try {
      validateBrief(brief, abs(briefPath));
      adaptedBrief = adaptIntakeBrief(brief);
    } catch (e) {
      add("error", "schema", "IntakeBrief invalid", e.message, { artifact: "brief", evidence: [relPath(projectRoot, briefPath)] });
    }
  }
  let adaptedClaims = null;
  if (claims) {
    try {
      validateClaimsRegister(claims, abs(claimsPath));
      adaptedClaims = adaptClaimsRegister(claims);
    } catch (e) {
      add("error", "schema", "Claims register invalid", e.message, { artifact: "claims", evidence: [relPath(projectRoot, claimsPath)] });
    }
  }
  if (mediaIndex) {
    const v = validateMediaIndex(mediaIndex);
    for (const msg of v.valid ? [] : v.errors) {
      add("error", "schema", "MediaIndex validation failed", msg, { artifact: "mediaIndex" });
    }
  }
  if (audioAnalysis) {
    const v = validateAudioAnalysis(audioAnalysis);
    for (const msg of v.valid ? [] : v.errors) {
      add("error", "schema", "AudioAnalysis validation failed", msg, { artifact: "audioAnalysis" });
    }
  }

  // ---- Genre: taxonomy membership + profile validity + trace accuracy ----
  let genreProfile = null;
  let selectedStructure = null;
  const declaredGenreId = plan?.projectReference?.genreProfileId ?? null;
  if (plan && declaredGenreId) {
    if (!GENRE_TAXONOMY.some(g => g.id === declaredGenreId)) {
      add("error", "genre", "Unregistered genre ID", `EditorialPlan declares genre "${declaredGenreId}" which is not in the registered taxonomy`, {
        artifact: "plan", subject: declaredGenreId, expected: "registered taxonomy genre id", actual: declaredGenreId,
        action: "Re-assemble with editorial create --genre-id=<registered id from `genre list`>"
      });
    } else {
      try {
        genreProfile = await getGenreProfile(declaredGenreId);
        const gv = validateGenreProfile(genreProfile);
        for (const msg of gv.valid ? [] : gv.errors) {
          add("error", "genre", "Genre profile invalid", msg, { artifact: "genre", subject: declaredGenreId });
        }
      } catch (e) {
        add("error", "genre", "Genre profile unloadable", e.message, { artifact: "genre", subject: declaredGenreId });
      }
    }
  }

  const fps = plan?.timeline?.frameRate || 30;
  if (plan && genreProfile) {
    const durationSeconds = plan.timeline?.totalFrames && fps ? plan.timeline.totalFrames / fps : 0;
    try {
      selectedStructure = selectNarrativeStructureForProfile(genreProfile, durationSeconds, fps);
    } catch { /* profile structures invalid — already flagged above */ }

    const ga = plan.genreApplication;
    if (!ga) {
      add("error", "genre", "genreApplication trace missing", "Plan carries no genreApplication trace; genre-driven assembly cannot be evidenced", { artifact: "plan", subject: declaredGenreId });
    } else {
      if (ga.genreId !== declaredGenreId) {
        add("error", "genre", "Genre trace identity mismatch", `genreApplication.genreId "${ga.genreId}" != projectReference.genreProfileId "${declaredGenreId}"`, { artifact: "plan", subject: declaredGenreId });
      }
      if (selectedStructure) {
        if (ga.structureId !== selectedStructure.structureId) {
          add("error", "genre", "Declared structure does not match recomputed selection", `Trace declares "${ga.structureId}"; recomputed best structure for ${durationSeconds}s is "${selectedStructure.structureId}"`, {
            artifact: "plan", subject: declaredGenreId, expected: selectedStructure.structureId, actual: ga.structureId
          });
        }
        const tracePurposes = (ga.beats || []).map(b => b.purpose).join(",");
        const actualPurposes = selectedStructure.beats.map(b => b.purpose).join(",");
        if (tracePurposes !== actualPurposes) {
          add("error", "genre", "Genre trace beats do not match profile structure", `Trace beats [${tracePurposes}] != recomputed beats [${actualPurposes}]`, { artifact: "plan", subject: declaredGenreId });
        }
      }
      const actualTechniques = [...new Set((plan.shots || []).map(s => s.techniqueId))].sort((a, b) => a.localeCompare(b));
      const tracedTechniques = [...(ga.techniquesUsed || [])].sort((a, b) => a.localeCompare(b));
      if (JSON.stringify(actualTechniques) !== JSON.stringify(tracedTechniques)) {
        add("error", "genre", "techniquesUsed trace inaccurate", `Trace lists [${tracedTechniques.join(", ")}] but shots actually use [${actualTechniques.join(", ")}]`, { artifact: "plan", subject: declaredGenreId });
      }
      const actualTransitionTypes = [...new Set((plan.shots || []).map(s => s.transitionIn?.type).filter(Boolean))].sort((a, b) => a.localeCompare(b));
      const ta = ga.transitionsApplied;
      if (!ta) {
        add("error", "genre", "transitionsApplied trace missing", "Plan has no transitionsApplied record of actual transitions", { artifact: "plan", subject: declaredGenreId });
      } else {
        const tracedTypes = [...(ta.types || [])].sort((a, b) => a.localeCompare(b));
        if (JSON.stringify(actualTransitionTypes) !== JSON.stringify(tracedTypes)) {
          add("error", "genre", "transitionsApplied types inaccurate", `Trace lists [${tracedTypes.join(", ")}] but shots actually use [${actualTransitionTypes.join(", ")}]`, { artifact: "plan", subject: declaredGenreId });
        }
        for (const sub of ta.substitutions || []) {
          const shot = (plan.shots || []).find(s => s.shotId === sub.shotId);
          if (!shot) {
            add("error", "genre", "Transition substitution references unknown shot", `Substitution for shot "${sub.shotId}" (${sub.from} -> ${sub.to}) has no matching plan shot`, { artifact: "plan", subject: sub.shotId });
          } else if (shot.transitionIn?.type !== sub.to) {
            add("error", "genre", "Transition substitution not applied", `Shot ${sub.shotId} transition is "${shot.transitionIn?.type}" but trace claims substitution to "${sub.to}"`, { artifact: "plan", subject: sub.shotId });
          }
          if ((genreProfile.transitionStyle?.avoid || []).includes(sub.to)) {
            add("error", "genre", "Transition substitution targets prohibited type", `Substitution applies "${sub.to}" which genre ${declaredGenreId} prohibits`, { artifact: "plan", subject: sub.shotId });
          }
        }
      }
    }

    // Applied techniques/transitions vs profile prohibitions (recomputed from shots).
    const prefs = genreProfile.techniquePreferences || {};
    const beatByPurpose = new Map();
    if (selectedStructure) {
      for (const b of selectedStructure.beats) {
        if (!beatByPurpose.has(b.purpose)) beatByPurpose.set(b.purpose, b);
      }
    }
    for (const shot of plan.shots || []) {
      if (prefs[shot.techniqueId]?.preference === "avoid") {
        add("error", "genre", "Prohibited technique applied", `Shot ${shot.shotId} uses "${shot.techniqueId}" which genre ${declaredGenreId} marks avoid`, { artifact: "plan", subject: shot.shotId });
      }
      const beat = beatByPurpose.get(shot.purpose);
      if (beat && (beat.prohibitedTechniques || []).includes(shot.techniqueId)) {
        add("error", "genre", "Beat-prohibited technique applied", `Shot ${shot.shotId} uses "${shot.techniqueId}" prohibited by beat "${beat.id}"`, { artifact: "plan", subject: shot.shotId });
      }
      if ((genreProfile.transitionStyle?.avoid || []).includes(shot.transitionIn?.type)) {
        add("error", "genre", "Prohibited transition applied", `Shot ${shot.shotId} uses transition "${shot.transitionIn.type}" prohibited by genre ${declaredGenreId}`, { artifact: "plan", subject: shot.shotId });
      }
      const capFrames = genreProfile.maximumSceneSeconds ? Math.round(genreProfile.maximumSceneSeconds * fps) : null;
      if (capFrames !== null && shot.durationFrames > capFrames) {
        add("error", "genre", "Pacing cap exceeded", `Shot ${shot.shotId} duration ${shot.durationFrames}f exceeds genre maximum ${genreProfile.maximumSceneSeconds}s (${capFrames}f)`, { artifact: "plan", subject: shot.shotId, expected: `<= ${capFrames}f`, actual: `${shot.durationFrames}f` });
      }
    }

    // Motion: kinetic restrictions actually applied?
    const kineticEnabled = genreProfile.kineticTypographyRules?.enabled === true;
    const allMotion = (plan.shots || []).flatMap(s => (s.motionGraphics || []).map(m => ({ shot: s, m })));
    if (!kineticEnabled) {
      for (const { shot, m } of allMotion) {
        if (m.kind === "title-card" || m.kind === "lower-third") {
          add("error", "genre", "Kinetic motion applied despite genre prohibition", `Shot ${shot.shotId} has ${m.kind} but genre ${declaredGenreId} disables kinetic typography`, { artifact: "plan", subject: shot.shotId });
        }
      }
    } else if (allMotion.length === 0) {
      add("warning", "genre", "Kinetic motion expected but none applied", `Genre ${declaredGenreId} enables kinetic typography but no shot carries motion graphics`, { artifact: "plan", subject: declaredGenreId });
    }
    for (const { shot, m } of allMotion) {
      if (genreProfile.motionIdentityRef && typeof m.identity === "string" && !m.identity.startsWith(`${genreProfile.motionIdentityRef}:`)) {
        add("warning", "genre", "Motion identity not genre-derived", `Shot ${shot.shotId} ${m.kind} identity "${m.identity}" does not use genre motion identity "${genreProfile.motionIdentityRef}"`, { artifact: "plan", subject: shot.shotId });
      }
    }

    // CTA compatibility with the selected structure.
    if (selectedStructure && selectedStructure.beats.some(b => b.purpose === "cta")) {
      if (!(plan.shots || []).some(s => s.purpose === "cta")) {
        add("error", "genre", "Required CTA beat has no shot", `Selected structure "${selectedStructure.structureId}" includes a cta beat but no plan shot has purpose "cta"`, { artifact: "plan", subject: declaredGenreId });
      }
    }
  }

  // ---- Cross-artifact: plan vs MediaIndex / AudioAnalysis (recomputed) ----
  if (plan && mediaIndex) {
    // MediaIndex identity is re-derived from its sources with the probe's
    // own algorithm — agreement between two editable documents proves
    // nothing about identity.
    try {
      const recomputedId = generateMediaIndexId(mediaIndex.sources || []);
      if (mediaIndex.mediaIndexId !== recomputedId) {
        add("error", "cross-artifact", "MediaIndex identity does not match recomputed derivation", `Stored mediaIndexId "${mediaIndex.mediaIndexId}" != recomputed "${recomputedId}" from source fields`, {
          artifact: "mediaIndex", expected: recomputedId, actual: mediaIndex.mediaIndexId ?? null,
          evidence: [relPath(projectRoot, mediaIndexPath)]
        });
      }
    } catch (e) {
      add("error", "cross-artifact", "MediaIndex identity cannot be recomputed", `MediaIndex derivation failed: ${e.message}`, { artifact: "mediaIndex" });
    }
    if (plan.projectReference?.mediaIndexId !== mediaIndex.mediaIndexId) {
      add("error", "cross-artifact", "MediaIndex identity mismatch", `Plan references mediaIndexId "${plan.projectReference?.mediaIndexId}" but supplied MediaIndex is "${mediaIndex.mediaIndexId}"`, { artifact: "plan", evidence: [relPath(projectRoot, mediaIndexPath)] });
    }
    const cross = validateEditorialPlanAgainstMediaIndex(plan, mediaIndex);
    for (const msg of cross.valid ? [] : cross.errors) {
      add("error", "cross-artifact", "Plan↔MediaIndex cross-validation failed", msg, { artifact: "plan" });
    }
    // Source duration evidence for referenced assets.
    const referencedAssets = [...new Set((plan.sources || []).map(s => s.assetId))];
    for (const assetId of referencedAssets) {
      const src = (mediaIndex.sources || []).find(s => s.assetId === assetId);
      if (!src) {
        add("error", "media", "Referenced asset missing from MediaIndex", `Plan source "${assetId}" has no MediaIndex source entry`, { artifact: "plan", subject: assetId });
      } else if (!(typeof (src.durationSeconds ?? src.duration) === "number" && (src.durationSeconds ?? src.duration) > 0)) {
        add("error", "media", "Source duration evidence missing", `Asset "${assetId}" has no valid durationSeconds in MediaIndex; source ranges cannot be verified`, { artifact: "mediaIndex", subject: assetId, evidence: [relPath(projectRoot, mediaIndexPath)] });
      }
    }
  }
  if (plan && audioAnalysis) {
    if (plan.projectReference?.audioAnalysisId !== audioAnalysis.analysisId) {
      add("error", "cross-artifact", "AudioAnalysis identity mismatch", `Plan references audioAnalysisId "${plan.projectReference?.audioAnalysisId}" but supplied analysis is "${audioAnalysis.analysisId}"`, { artifact: "plan", evidence: [relPath(projectRoot, audioAnalysisPath)] });
    }
    const src = audioAnalysis.source || {};
    const mediaSource = (mediaIndex?.sources || []).find(s => s.assetId === src.assetId);
    if (!src.assetId || !mediaSource) {
      add("error", "audio", "Audio asset identity not in MediaIndex", `AudioAnalysis source asset "${src.assetId}" is absent from MediaIndex; timing evidence does not belong to this production`, { artifact: "audioAnalysis", subject: src.assetId ?? null });
    } else if (src.sha256 && mediaSource.sha256 && src.sha256 !== mediaSource.sha256) {
      add("error", "audio", "Audio source hash mismatch", `AudioAnalysis sha256 for "${src.assetId}" does not match MediaIndex source sha256`, { artifact: "audioAnalysis", subject: src.assetId });
    }
    const crossAudio = validateEditorialPlanAgainstAudioAnalysis(plan, audioAnalysis);
    for (const msg of crossAudio.valid ? [] : crossAudio.errors) {
      add("error", "audio", "Plan↔AudioAnalysis anchor validation failed", msg, { artifact: "plan" });
    }
  }

  // ---- Coverage recomputation vs plan assertions ----
  if (plan && mediaIndex) {
    const recomputed = recomputeCoverage(plan, mediaIndex, audioAnalysis);
    const cc = plan.coverageChecks || {};
    for (const [field, actual] of Object.entries(recomputed)) {
      if (cc[field] !== actual) {
        add("error", "coverage", "Coverage assertion disagrees with recomputation", `coverageChecks.${field} asserts ${cc[field]} but recomputation from MediaIndex/AudioAnalysis evidence gives ${actual}`, {
          artifact: "plan", subject: field, expected: String(actual), actual: String(cc[field])
        });
      }
    }
  }

  // ---- Claims ----
  if (claims && adaptedClaims) {
    for (const claim of claims.claims || []) {
      if (claim.usableOnScreen === true && claim.status !== "verified") {
        add("error", "claims", "Unverified claim marked usable on screen", `Claim "${claim.id}" has status "${claim.status}" but usableOnScreen is true`, { artifact: "claims", subject: claim.id });
      }
    }
    if (adaptedClaims.unverifiedIds.length > 0) {
      const usableUnverified = (claims.claims || []).filter(c => c.usableOnScreen === true && c.status !== "verified").length;
      if (usableUnverified === 0) {
        add("warning", "claims", "Unverified claims restricted from screen", `${adaptedClaims.unverifiedIds.length} claim(s) are not verified and must stay off screen: ${adaptedClaims.unverifiedIds.join(", ")}`, { artifact: "claims", subject: adaptedClaims.unverifiedIds.join(",") });
      }
    }
  }

  // ---- Brief cross-checks ----
  if (plan && adaptedBrief) {
    if (plan.timeline?.aspect !== adaptedBrief.aspect) {
      add("error", "cross-artifact", "Plan aspect disagrees with brief", `Plan timeline aspect "${plan.timeline?.aspect}" != brief aspect "${adaptedBrief.aspect}"`, { artifact: "plan", expected: adaptedBrief.aspect, actual: plan.timeline?.aspect ?? null });
    }
    if (adaptedBrief.durationSeconds) {
      const planDuration = plan.timeline?.totalFrames && fps ? plan.timeline.totalFrames / fps : null;
      if (planDuration !== null && Math.abs(planDuration - adaptedBrief.durationSeconds) > 0.5) {
        add("warning", "cross-artifact", "Plan duration differs from brief-stated duration", `Brief states ${adaptedBrief.durationSeconds}s; plan timeline is ${planDuration}s (explicit --duration-seconds may explain this)`, { artifact: "plan" });
      }
    }
  }

  // ---- Frame-rate provenance ----
  if (plan?.timeline) {
    const src = plan.timeline.frameRateSource;
    if (!src) {
      add("warning", "timing", "Frame-rate provenance unknown", "timeline.frameRateSource is absent; the frame rate cannot be distinguished from an assumed default", { artifact: "plan", actual: String(plan.timeline.frameRate ?? null) });
    } else if (String(src).startsWith("assumed")) {
      add("warning", "timing", "Frame rate assumed, not supplied", `timeline.frameRateSource="${src}": timing was computed at an assumed frame rate`, { artifact: "plan", actual: String(plan.timeline.frameRate) });
    }
  }

  const mediaFingerprints = new Map();

  // ---- Completeness (D1/D2): empty evidence can never pass ----
  // The authoritative source set is recomputed from actual shot references:
  // every asset a shot draws from must be registered in plan.sources and
  // rights-checked — removing a source entry must not evade the gate.
  const mediaShotById = new Map((mediaIndex?.shots || []).map(s => [s.shotId, s]));
  const shotReferencedAssetIds = new Set();
  for (const shot of plan?.shots || []) {
    const ms = mediaShotById.get(shot.sourceShotId);
    if (ms?.sourceAssetId) shotReferencedAssetIds.add(ms.sourceAssetId);
  }
  if (plan) {
    if (!Array.isArray(plan.shots) || plan.shots.length === 0) {
      add("error", "completeness", "Empty production: no shots", "EditorialPlan contains zero shots; an empty production cannot be ready", { artifact: "plan", actual: "0 shots" });
    }
    if (!Array.isArray(plan.sources) || plan.sources.length === 0) {
      add("error", "completeness", "Empty production: no registered sources", "EditorialPlan registers zero sources; rights cannot be evaluated and no media is authorized", { artifact: "plan", actual: "0 sources" });
    }
    const registeredIds = new Set((plan.sources || []).map(s => s.assetId));
    const seenSourceIds = new Set();
    for (const s of plan.sources || []) {
      if (seenSourceIds.has(s.assetId)) {
        add("error", "completeness", "Duplicate source asset ID in plan.sources", `Asset "${s.assetId}" is registered more than once; ambiguous source identity is rejected (no first/last-wins merge)`, { artifact: "plan", subject: s.assetId });
      }
      seenSourceIds.add(s.assetId);
    }
    const seenMediaIds = new Set();
    for (const s of mediaIndex?.sources || []) {
      if (seenMediaIds.has(s.assetId)) {
        add("error", "completeness", "Duplicate asset ID in MediaIndex sources", `MediaIndex registers asset "${s.assetId}" more than once; identity is ambiguous`, { artifact: "mediaIndex", subject: s.assetId });
      }
      seenMediaIds.add(s.assetId);
    }
    for (const assetId of [...shotReferencedAssetIds].sort((a, b) => a.localeCompare(b))) {
      if (!registeredIds.has(assetId)) {
        add("error", "completeness", "Shot-referenced asset not registered in plan sources", `Shots draw from asset "${assetId}" but plan.sources does not register it; its rights were not evaluated by assembly`, { artifact: "plan", subject: assetId });
      }
    }
    for (const source of plan.sources || []) {
      if (!shotReferencedAssetIds.has(source.assetId)) {
        add("warning", "completeness", "Orphaned registered source", `Plan registers source "${source.assetId}" but no shot uses it`, { artifact: "plan", subject: source.assetId });
      }
    }
  }

  // ---- Rights & provenance (critical gate, recomputed from evidence) ----
  // Trust model (Phase 5.1): eligibility requires BOTH a MediaIndex
  // declaration AND a meaningful provenance record (licence basis,
  // permitted uses covering the production request, original-file hash
  // matching recomputed bytes, and reviewed evidence with an identifiable
  // reviewer). A bare boolean, a bare assetId, or cross-document hash
  // agreement is NOT evidence. Hashes are recomputed from file bytes.
  if (plan) {
    const { records: provenanceRecords } = await loadProvenanceRecords(projectRoot);
    const briefProductionDate = brief?.rightsContextDraft?.productionDate ?? null;
    const assetUniverse = [...new Set([
      ...(plan.sources || []).map(s => s.assetId),
      ...shotReferencedAssetIds
    ])].sort((a, b) => a.localeCompare(b));

    for (const assetId of assetUniverse) {
      const mediaSource = (mediaIndex?.sources || []).find(s => s.assetId === assetId);
      const planSource = (plan.sources || []).find(s => s.assetId === assetId);
      const snap = planSource?.eligibility?.snapshot || {};
      if (!mediaSource) {
        add("error", "rights", "Rights source missing from MediaIndex", `Asset "${assetId}" has no MediaIndex entry; rights cannot be evaluated`, { artifact: "plan", subject: assetId });
        continue;
      }

      // --- D3: recompute the file hash from actual bytes ---
      let computedSha256 = null;
      let fileAccessible = false;
      if (typeof mediaSource.path !== "string" || mediaSource.path.length === 0) {
        add("error", "rights", "Source file path missing from MediaIndex", `Asset "${assetId}" has no path in MediaIndex; file evidence cannot be verified`, { artifact: "mediaIndex", subject: assetId });
      } else {
        try {
          const realFile = await resolveContainedFile(projectRoot, mediaSource.path);
          fileAccessible = true;
          computedSha256 = await streamSha256File(realFile);
        } catch (e) {
          if (e.kind === "escape") {
            add("error", "rights", "Source path escapes production root", `Asset "${assetId}" path "${mediaSource.path}" resolves outside the production root; refusing to use it as evidence`, { artifact: "mediaIndex", subject: assetId });
          } else if (e.kind === "missing") {
            add("error", "rights", "Source file missing — hash cannot be verified", `Asset "${assetId}" file "${mediaSource.path}" does not exist under the production root`, { artifact: "mediaIndex", subject: assetId });
          } else {
            add("error", "rights", "Source file inaccessible — hash cannot be verified", `Asset "${assetId}" file "${mediaSource.path}" cannot be read (${e.causeCode || e.message})`, { artifact: "mediaIndex", subject: assetId });
          }
        }
      }
      mediaFingerprints.set(assetId, {
        assetId,
        path: relPath(projectRoot, mediaSource.path),
        sha256: computedSha256
      });
      if (computedSha256) {
        if (mediaSource.sha256 && mediaSource.sha256 !== computedSha256) {
          add("error", "rights", "MediaIndex hash does not match file bytes", `Asset "${assetId}": MediaIndex declares ${mediaSource.sha256} but recomputed file digest is ${computedSha256}`, { artifact: "mediaIndex", subject: assetId, expected: computedSha256, actual: mediaSource.sha256 });
        }
        if (planSource && planSource.sha256 !== computedSha256) {
          add("error", "rights", "Plan hash does not match file bytes", `Asset "${assetId}": plan declares ${planSource.sha256} but recomputed file digest is ${computedSha256}`, { artifact: "plan", subject: assetId, expected: computedSha256, actual: planSource.sha256 });
        }
        if (audioAnalysis?.source?.assetId === assetId && audioAnalysis.source.sha256 && audioAnalysis.source.sha256 !== computedSha256) {
          add("error", "rights", "AudioAnalysis hash does not match file bytes", `Asset "${assetId}": AudioAnalysis declares ${audioAnalysis.source.sha256} but recomputed file digest is ${computedSha256}`, { artifact: "audioAnalysis", subject: assetId, expected: computedSha256, actual: audioAnalysis.source.sha256 });
        }
      }

      // --- D4/D8: provenance-backed eligibility ---
      const declared = mediaSource.rights?.eligible === true;
      const record = provenanceRecords.get(assetId) ?? null;
      const requiredUses = planSource?.eligibility?.request?.requiredPermittedUses?.length
        ? planSource.eligibility.request.requiredPermittedUses
        : (adaptedBrief?.intendedUses?.length ? adaptedBrief.intendedUses : ["commercial-advertising"]);
      const missingEvidence = [];
      let evidenceComplete = false;
      let explicitDenied = false;
      let expired = false;
      let expiryUnevaluable = false;
      if (record) {
        if (record.decision === "denied" || ["none", "denied", "restricted"].includes(String(record.licence || "").toLowerCase())) {
          explicitDenied = true;
        }
        if (!record.hash) missingEvidence.push("original file hash (hash)");
        else if (computedSha256 && record.hash !== computedSha256) {
          add("error", "rights", "Provenance hash mismatch", `Provenance record for "${assetId}" declares hash ${record.hash} but recomputed file digest is ${computedSha256}; the record does not describe this file`, { artifact: "provenance", subject: assetId });
        }
        if (!record.licence || typeof record.licence !== "string") missingEvidence.push("licence basis (licence)");
        const permitted = Array.isArray(record.permittedUses) ? record.permittedUses : [];
        const missingUses = requiredUses.filter(u => !permitted.includes(u));
        if (missingUses.length > 0) missingEvidence.push(`permittedUses covering production request (missing: ${missingUses.join(", ")})`);
        const reviewed = (Array.isArray(record.verificationEvidence) ? record.verificationEvidence : [])
          .some(e => e?.review?.evidenceExaminedAttestation && e?.review?.reviewedBy);
        if (!reviewed) missingEvidence.push("reviewed evidence with identifiable reviewer (verificationEvidence[].review.evidenceExaminedAttestation + reviewedBy)");
        if (record.expiresAt) {
          const isDateStr = (v) => typeof v === "string" && /^\d{4}-\d{2}-\d{2}/.test(v) && !Number.isNaN(Date.parse(v));
          if (!isDateStr(record.expiresAt)) {
            missingEvidence.push(`malformed expiresAt "${record.expiresAt}"`);
          } else if (!briefProductionDate) {
            // Never silently pass an unevaluable expiry (Phase 5.2 §4).
            add("error", "rights", "Rights expiry cannot be evaluated: no production date", `Provenance for "${assetId}" expires ${record.expiresAt} but the brief declares no rightsContextDraft.productionDate to evaluate against`, { artifact: "provenance", subject: assetId, action: "Set production.productionDate (rights-use date) in the IntakeBrief or remove the expiring record" });
            expiryUnevaluable = true;
          } else if (!isDateStr(briefProductionDate)) {
            add("error", "rights", "Invalid production date in brief", `rightsContextDraft.productionDate "${briefProductionDate}" is not a valid ISO date; expiry cannot be evaluated`, { artifact: "brief", subject: assetId });
            expiryUnevaluable = true;
          } else if (String(record.expiresAt) < String(briefProductionDate)) {
            expired = true;
          }
        }
        evidenceComplete = missingEvidence.length === 0 && !explicitDenied && !expired && !expiryUnevaluable && !!computedSha256;
      }

      const recomputedEligible = declared && evidenceComplete;
      if (explicitDenied) {
        add("error", "rights", "Rights explicitly denied", `Provenance record for "${assetId}" denies/restricts rights (licence/decision); production must not use this asset`, { artifact: "provenance", subject: assetId });
      } else if (expired) {
        add("error", "rights", "Rights expired", `Provenance permission for "${assetId}" expired (${record.expiresAt}) before the production date (${briefProductionDate})`, { artifact: "provenance", subject: assetId });
      } else if (declared && !record) {
        add("error", "rights", "Self-certified eligibility without provenance evidence", `MediaIndex asserts rights.eligible for "${assetId}" but asset-provenance.json has no record for it; a boolean in editable JSON is not evidence`, { artifact: "mediaIndex", subject: assetId, action: "Add a provenance record with licence, permitted uses, matching file hash, and reviewed evidence (reviewer + attestation)" });
      } else if (declared && record && !evidenceComplete) {
        add("error", "rights", "Provenance evidence incomplete", `Provenance record for "${assetId}" is not meaningful evidence; missing: ${missingEvidence.join("; ")}`, { artifact: "provenance", subject: assetId });
      } else if (!declared) {
        add("error", "rights", "Rights evidence missing — production blocked", `Source "${assetId}" has no verified rights eligibility (MediaIndex declaration absent and/or provenance evidence incomplete); unknown rights remain blocked`, { artifact: "plan", subject: assetId, action: "Record rights through the provenance workflow (licence, permitted uses, reviewed evidence) — QA cannot invent rights" });
      }
      if (snap.passed === true && !recomputedEligible) {
        add("error", "rights", "Fabricated rights clearance", `Plan asserts rights passed for "${assetId}" but recomputed eligibility is false`, { artifact: "plan", subject: assetId });
      } else if (planSource && snap.passed !== recomputedEligible) {
        add("error", "rights", "Rights snapshot disagrees with evidence", `Plan snapshot.passed=${snap.passed} for "${assetId}"; recomputed eligibility is ${recomputedEligible}`, { artifact: "plan", subject: assetId });
      }
      const inProvenanceRecomputed = record !== null;
      if (planSource && snap.inProvenance === true && !inProvenanceRecomputed) {
        add("error", "rights", "Provenance claimed without evidence", `Plan asserts "${assetId}" is in asset-provenance.json but no record exists`, { artifact: "plan", subject: assetId });
      } else if (planSource && snap.inProvenance !== inProvenanceRecomputed) {
        add("warning", "rights", "Provenance snapshot stale", `Plan asserts inProvenance=${snap.inProvenance} for "${assetId}"; provenance file gives ${inProvenanceRecomputed}`, { artifact: "plan", subject: assetId });
      }
      if (planSource && snap.fileAccessible !== fileAccessible) {
        add("warning", "rights", "File-accessibility snapshot stale", `Plan asserts fileAccessible=${snap.fileAccessible} for "${assetId}"; filesystem check gives ${fileAccessible} (accessibility is not permission)`, { artifact: "plan", subject: assetId });
      }
    }
  }

  // ---- Manifest consistency (warning-level registry check) ----
  const manifestRel = manifestPath ? relPath(projectRoot, manifestPath) : "production-manifest.json";
  try {
    const manifestAbs = manifestPath ? abs(manifestPath) : join(projectRoot, "production-manifest.json");
    const manifest = await loadJSONFile(manifestAbs);
    const entries = Array.isArray(manifest.entries) ? manifest.entries : [];
    const expectEntry = (artifactId, scopeId, filePath, label) => {
      const entry = entries.find(e => e.artifactId === artifactId && e.scopeId === scopeId);
      if (!entry) {
        add("warning", "manifest", `${label} not registered in manifest`, `No ${artifactId}:${scopeId} entry in manifest; artifact is not discoverable via manifest resolve`, { artifact: "manifest" });
      } else if (filePath && entry.path !== relPath(projectRoot, filePath)) {
        add("warning", "manifest", `${label} registration path mismatch`, `Manifest ${artifactId}:${scopeId} points at "${entry.path}" but QA was run against "${relPath(projectRoot, filePath)}"`, { artifact: "manifest" });
      }
    };
    if (plan) expectEntry("editorial-plan", "main", planPath, "EditorialPlan");
    if (mediaIndex) expectEntry("media-index", "main", mediaIndexPath, "MediaIndex");
    if (audioAnalysis?.source?.assetId) expectEntry("audio-analysis", audioAnalysis.source.assetId, audioAnalysisPath, "AudioAnalysis");
    if (briefPath) expectEntry("brief", relPath(projectRoot, briefPath).replace(/\.json$/, "").split("/").pop(), briefPath, "IntakeBrief");
    if (claimsPath) expectEntry("claims-register", relPath(projectRoot, claimsPath).replace(/\.json$/, "").split("/").pop(), claimsPath, "ClaimsRegister");
  } catch {
    add("warning", "manifest", "Manifest unavailable", `No readable manifest at ${manifestRel}; registration consistency not evaluated`, { artifact: "manifest" });
  }

  // ---- Readiness recomputation + fabricated-status guard ----
  let readiness = computeReadiness(findings);
  if (plan && plan.status === "ready" && readiness !== "ready") {
    add("error", "readiness", "Fabricated readiness assertion", `Plan asserts status "ready" but independently recomputed readiness is "${readiness}"`, {
      artifact: "plan", expected: readiness, actual: "ready"
    });
    readiness = computeReadiness(findings);
  } else if (plan && plan.status === "blocked" && readiness === "ready") {
    add("warning", "readiness", "Plan status stale-blocked", "Plan asserts blocked but recomputed evidence is ready; re-run editorial resolve after fixing inputs", { artifact: "plan" });
    readiness = computeReadiness(findings);
  }

  const numbered = findings.map((f, i) => ({ findingId: `QA-${String(i + 1).padStart(3, "0")}`, ...f }));

  return {
    qaReportSchemaVersion: QA_REPORT_SCHEMA_VERSION,
    subject: {
      editorialPlanId: plan?.editorialPlanId ?? null,
      declaredGenreId,
      mediaIndexId: mediaIndex?.mediaIndexId ?? null,
      audioAnalysisId: audioAnalysis?.analysisId ?? null
    },
    inputs: await fingerprintInputs(projectRoot, {
      plan: planPath,
      mediaIndex: mediaIndexPath,
      audioAnalysis: audioAnalysisPath,
      brief: briefPath,
      claims: claimsPath,
      manifest: manifestPath || join(projectRoot, "production-manifest.json"),
      genreProfile: genreProfile ? { genreId: declaredGenreId, profile: genreProfile } : null
    }),
    findings: numbered,
    summary: {
      errors: numbered.filter(f => f.severity === "error").length,
      warnings: numbered.filter(f => f.severity === "warning").length,
      infos: numbered.filter(f => f.severity === "info").length
    },
    readiness,
    mediaFingerprints: [...mediaFingerprints.values()].sort((a, b) => a.assetId.localeCompare(b.assetId)),
    trustLimitations: [
      "Reviewer attestation is a human approval record; reviewer identity is not cryptographically authenticated.",
      "Legal validity of licences is not independently established by VisualSkills.",
      "File hash integrity is verified at QA time and re-verified at freshness-check time only; bytes consumed later by rendering are not guaranteed immutable (TOCTOU).",
      "Provenance records are project-local JSON attestations; anyone with write access to the project can author them."
    ],
    legacyQA: {
      scope: "prompt-workflow-artifacts",
      status: "not-run",
      note: "Legacy validators (scripts/qa/index.mjs runQA over storyboard/production-spec/claim-registry/video) were not executed by production QA. Their absence here is not a pass; run them separately for prompt-workflow productions."
    }
  };
}


async function fingerprintOne(projectRoot, p) {
  if (!p) return null;
  const rel = relPath(projectRoot, p);
  try {
    const sha256 = await streamSha256File(isAbsolute(p) ? p : join(projectRoot, p));
    return { path: rel, sha256 };
  } catch {
    return { path: rel, sha256: null };
  }
}

/**
 * Deterministic input fingerprints for a QA report (D6): SHA-256 of every
 * evaluated artefact's bytes. Genre profile fingerprint is over its stable
 * serialization. Missing files fingerprint as sha256:null (explicitly
 * distinguishable from a verified digest).
 */
async function fingerprintInputs(projectRoot, inputs) {
  const out = {};
  for (const key of ["plan", "mediaIndex", "audioAnalysis", "brief", "claims", "manifest"]) {
    out[key] = inputs[key] ? await fingerprintOne(projectRoot, inputs[key]) : null;
  }
  out.genreProfile = inputs.genreProfile
    ? { genreId: inputs.genreProfile.genreId, sha256: sha256OfText(stableStringify(inputs.genreProfile.profile)) }
    : null;
  out.provenance = await fingerprintOne(projectRoot, join(projectRoot, "asset-provenance.json"));
  if (out.provenance && out.provenance.sha256 === null) out.provenance = null;
  return out;
}

/**
 * Freshness check (D6): recomputes input fingerprints and compares them to
 * those recorded in a previously generated report. A report is stale when
 * any evaluated input changed, disappeared, or cannot be re-fingerprinted.
 * Deterministic; does not consult wall-clock time.
 */
export async function verifyReportFreshness(report, options) {
  const { projectRoot } = options;
  const recorded = report?.inputs || {};
  const mismatches = [];
  const missing = [];
  // Schema gate: only current-version reports can ever be fresh.
  if (report?.qaReportSchemaVersion !== QA_REPORT_SCHEMA_VERSION) {
    mismatches.push("qaReportSchemaVersion");
  }
  // Media-byte fingerprints: authoritative (non-blocked) reports must carry
  // them; without them freshness cannot be established — fail closed.
  const recordedMedia = Array.isArray(report?.mediaFingerprints) ? report.mediaFingerprints : null;
  const claimsAuthoritative = report?.readiness && report.readiness !== "blocked";
  if (!recordedMedia) {
    if (claimsAuthoritative) mismatches.push("mediaFingerprints");
  } else {
    for (const entry of recordedMedia) {
      const key = `media:${entry.assetId}`;
      if (!entry.sha256 || !entry.path) {
        mismatches.push(key);
        continue;
      }
      try {
        const realFile = await resolveContainedFile(projectRoot, entry.path);
        const current = await streamSha256File(realFile);
        if (current !== entry.sha256) mismatches.push(key);
      } catch (e) {
        if (e.kind === "escape") mismatches.push(key);
        else missing.push(key);
      }
    }
  }
  const checkFile = async (key, recordedEntry, explicitPath) => {
    if (!recordedEntry) return;
    const target = explicitPath || (recordedEntry.path ? join(projectRoot, recordedEntry.path) : null);
    if (!target) { missing.push(key); return; }
    try {
      const sha256 = await streamSha256File(target);
      if (sha256 !== recordedEntry.sha256) mismatches.push(key);
    } catch {
      missing.push(key);
    }
  };
  await checkFile("plan", recorded.plan, options.planPath);
  await checkFile("mediaIndex", recorded.mediaIndex, options.mediaIndexPath);
  await checkFile("audioAnalysis", recorded.audioAnalysis, options.audioAnalysisPath);
  await checkFile("brief", recorded.brief, options.briefPath);
  await checkFile("claims", recorded.claims, options.claimsPath);
  await checkFile("manifest", recorded.manifest, options.manifestPath);
  await checkFile("provenance", recorded.provenance, options.provenancePath);
  if (recorded.genreProfile) {
    try {
      const profile = await getGenreProfile(recorded.genreProfile.genreId);
      const sha256 = sha256OfText(stableStringify(profile));
      if (sha256 !== recorded.genreProfile.sha256) mismatches.push("genreProfile");
    } catch {
      missing.push("genreProfile");
    }
  }
  return { fresh: mismatches.length === 0 && missing.length === 0, mismatches, missing };
}

function recomputeCoverage(plan, mediaIndex, audioAnalysis) {
  const shots = plan.shots || [];
  const sorted = [...shots].sort((a, b) => (a.recordRange?.inFrame ?? 0) - (b.recordRange?.inFrame ?? 0));
  const recordRangesContiguous = sorted.length <= 1 ||
    sorted.every((s, i) => i === 0 || s.recordRange?.inFrame === sorted[i - 1].recordRange?.outFrame);
  const recordCoversTotal = sorted.length > 0 &&
    sorted[0].recordRange?.inFrame === 0 &&
    sorted[sorted.length - 1].recordRange?.outFrame === plan.timeline?.totalFrames;
  const sourceShotById = new Map((mediaIndex?.shots || []).map(s => [s.shotId, s]));
  const sourceDurationById = new Map((mediaIndex?.sources || []).map(s => [s.assetId, s.durationSeconds ?? s.duration]));
  const allSourceRangesInBounds = shots.every(s => {
    const src = sourceShotById.get(s.sourceShotId);
    if (!src) return false;
    const inSec = s.sourceRange?.inSeconds;
    const outSec = s.sourceRange?.outSeconds;
    if (typeof inSec !== "number" || typeof outSec !== "number" || inSec < 0 || outSec <= inSec) return false;
    if (inSec < src.startSeconds - 0.001 || outSec > src.endSeconds + 0.001) return false;
    const dur = sourceDurationById.get(src.sourceAssetId);
    if (typeof dur !== "number" || !(dur > 0)) return false;
    return outSec <= dur + 0.001;
  });
  const payload = audioAnalysis?.payload || {};
  const eventCountFor = (t) => {
    switch (t) {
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
      Number.isInteger(a?.eventIndex) && a.eventIndex >= 0 && a.eventIndex < eventCountFor(a.eventType);
  });
  const noIneligibleSource = (plan.sources || []).every(s => {
    const src = (mediaIndex.sources || []).find(x => x.assetId === s.assetId);
    return src?.rights?.eligible === true;
  });
  const rejectionsJustified = (plan.rejections || []).every(r => r.reason && typeof r.score === "number");
  return { recordRangesContiguous, recordCoversTotal, allSourceRangesInBounds, allAnchorsResolve, noIneligibleSource, rejectionsJustified };
}

