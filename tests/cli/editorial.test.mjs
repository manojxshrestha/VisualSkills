import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile, mkdir, readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { main } from "../../scripts/cli/index.mjs";
import { ERROR_CODES } from "../../scripts/cli/utils/errors.mjs";
import { validateEditorialPlan } from "../../scripts/editorial/validate-editorial.mjs";
import { assembleEditorialPlan } from "../../scripts/editorial/intelligence.mjs";
import { getGenreProfile } from "../../scripts/genre/registry.mjs";

let testDir;
let projectRoot;
let manifestPath;
let configPath;
let config;

async function captureOutput(fn) {
  const originalLog = console.log;
  const originalError = console.error;
  let stdout = "";
  let stderr = "";
  console.log = (...args) => { stdout += args.join(" ") + "\n"; };
  console.error = (...args) => { stderr += args.join(" ") + "\n"; };
  try {
    await fn();
  } finally {
    console.log = originalLog;
    console.error = originalError;
  }
  return { stdout, stderr };
}

async function runCLI(argv) {
  const originalExit = process.exit;
  let exitCode = 0;
  process.exit = (code) => { exitCode = code; throw new Error(`EXIT_${code}`); };
  try {
    await main(argv);
  } catch (e) {
    if (!e.message.startsWith("EXIT_")) throw e;
  } finally {
    process.exit = originalExit;
  }
  return exitCode;
}

// Production-shaped IntakeBrief 1.0 fixture: passes validateBrief in
// scripts/cli/brief.mjs. Phase 4.1 replaced the fictional dialect
// (briefSchemaVersion/videoType/aspectRatio/...) that brief create would
// reject and editorial intelligence previously (mis)consumed.
function createMinimalBrief() {
  return {
    intakeSchemaVersion: "1.0",
    status: "complete-with-assumptions",
    project: { projectId: "test-project", workingMode: "autonomous", requestSummary: "Test SaaS commercial" },
    client: { identity: null, industry: null, industryProfileId: null, industryProfileResolved: false },
    product: {
      name: "TestApp",
      isPlaceholder: false,
      category: "SaaS",
      whatItDoes: "Saves developer teams time",
      whoItIsFor: "Developers",
      differentiator: "Fast reliable workflow"
    },
    objective: { primary: "Drive signups", secondary: [], funnelStage: "awareness", successCriteria: [] },
    audience: { primary: "Developers", secondary: null, pains: [], objections: [] },
    message: {
      corePromise: "Fast reliable workflow",
      supportingPoints: [],
      callToAction: "Sign up",
      toneWords: ["professional", "confident"]
    },
    claimCandidates: [],
    production: {
      videoTypeProfileId: null,
      videoTypeProfileResolved: false,
      requestedDurationSeconds: 30,
      durationStated: true,
      durationNotes: null,
      aspects: ["16:9"],
      styleHints: ["modern-technology"],
      language: "en",
      captionsRequired: true
    },
    deliverables: [
      { aspect: "16:9", deliveryProfileId: "social-landscape-1080p", deliveryClass: "final", verifiedAgainstConfig: false }
    ],
    previewProfiles: [],
    brandAssets: {
      logoSupplied: false,
      fontsSupplied: false,
      colourValuesSupplied: true,
      guidelinesSupplied: false,
      notes: null,
      primaryColor: "#0066CC"
    },
    suppliedAssets: [],
    audioIntent: { candidatePaletteId: "modern-technology", voiceover: "none" },
    rightsContextDraft: {
      intendedUses: ["commercial-advertising"],
      territories: ["US"],
      platforms: ["youtube"],
      distributionChannels: ["paid-social"]
    },
    constraints: { legalOrRegulatory: [], mandatories: [], exclusions: [], accessibility: [] },
    references: [],
    assumptions: [],
    openQuestions: [],
    blockingIssues: [],
    conflicts: [],
    createdAt: "2023-11-15T02:52:08.372Z"
  };
}

// Production-shaped ClaimsRegister 1.0 fixture: passes
// validateClaimsRegister in scripts/cli/claims.mjs (claim.status, id,
// evidenceType from the production vocabulary).
function createMinimalClaims() {
  return {
    claimsRegisterSchemaVersion: "1.0",
    status: "complete",
    intakeReference: { claimCandidatesReceived: 2, claimsAfterDecomposition: 2 },
    claims: [
      {
        id: "claim-001",
        text: "TestApp saves developer time",
        impliedNotStated: false,
        category: "performance",
        requiredByRequester: true,
        evidenceType: "direct-observation",
        status: "verified",
        usableOnScreen: true,
        approvedWording: "TestApp saves developer time",
        requiredQualifier: null,
        whatWouldVerifyIt: null,
        provenance: "direct-observation",
        evidenceSummary: "Verified via product testing",
        tagging: ["time-saving"]
      },
      {
        id: "claim-002",
        text: "Industry-leading performance",
        impliedNotStated: true,
        category: "superlative",
        requiredByRequester: false,
        evidenceType: "none",
        status: "unsubstantiated",
        usableOnScreen: false,
        approvedWording: null,
        requiredQualifier: null,
        whatWouldVerifyIt: "Independent benchmark study",
        provenance: "none",
        evidenceSummary: "",
        tagging: []
      }
    ],
    refusedClaims: [],
    evidenceRequested: [],
    corePromiseAssessment: { verdict: "supported", supportedBy: ["claim-001"], gaps: [], contradictions: [] },
    regulatedClaims: [],
    assumptions: [],
    openQuestions: [],
    blockingIssues: [],
    conflicts: [],
    createdAt: "2023-11-15T02:52:08.372Z",
    updatedAt: "2023-11-15T02:52:08.372Z"
  };
}

function createMinimalMediaIndex() {
  const frameRate = 30;
  return {
    mediaIndexSchemaVersion: "1.0",
    mediaIndexId: "mi-test-01",
    projectId: "test-project",
    sources: [
      {
        assetId: "src-01",
        path: "assets/src-01.mp4",
        sha256: "sha256:" + "a".repeat(64),
        duration: 30.0,
        codec: "h264",
        width: 1920,
        height: 1080,
        frameRate: 30,
        audio: { codec: "aac", sampleRate: 48000, channels: 2, bitrate: 128000 },
        rights: { eligible: true, source: "internal", permittedUses: ["commercial-advertising"] }
      }
    ],
    shots: [
      {
        shotId: "sh-01",
        sourceAssetId: "src-01",
        startSeconds: 0.0,
        endSeconds: 3.0,
        durationSeconds: 3.0,
        startFrame: 0,
        endFrame: 90,
        cameraMotion: "static",
        tags: ["hook", "dynamic", "attention"],
        quality: 90,
        dominantColour: "blue",
        screenDirection: "center",
        subjects: [],
        audioType: "music",
        detector: "test-detector",
        confidence: 0.9
      },
      {
        shotId: "sh-02",
        sourceAssetId: "src-01",
        startSeconds: 3.0,
        endSeconds: 6.0,
        durationSeconds: 3.0,
        startFrame: 90,
        endFrame: 180,
        cameraMotion: "slow-pan",
        tags: ["problem", "pain", "difficulty"],
        quality: 85,
        dominantColour: "cool",
        screenDirection: "left",
        subjects: ["person"],
        audioType: "dialogue",
        detector: "test-detector",
        confidence: 0.85
      },
      {
        shotId: "sh-03",
        sourceAssetId: "src-01",
        startSeconds: 6.0,
        endSeconds: 9.0,
        durationSeconds: 3.0,
        startFrame: 180,
        endFrame: 270,
        cameraMotion: "static",
        tags: ["solution", "relief", "easy"],
        quality: 95,
        dominantColour: "warm",
        screenDirection: "right",
        subjects: ["person"],
        audioType: "music",
        detector: "test-detector",
        confidence: 0.95
      },
      {
        shotId: "sh-04",
        sourceAssetId: "src-01",
        startSeconds: 9.0,
        endSeconds: 12.0,
        durationSeconds: 3.0,
        startFrame: 270,
        endFrame: 360,
        cameraMotion: "static",
        tags: ["demo", "interface", "ui", "product"],
        quality: 90,
        dominantColour: "brand",
        screenDirection: "center",
        subjects: [],
        audioType: "music",
        detector: "test-detector",
        confidence: 0.9
      },
      {
        shotId: "sh-05",
        sourceAssetId: "src-01",
        startSeconds: 12.0,
        endSeconds: 15.0,
        durationSeconds: 3.0,
        startFrame: 360,
        endFrame: 450,
        cameraMotion: "static",
        tags: ["benefits", "result", "outcome"],
        quality: 88,
        dominantColour: "warm",
        screenDirection: "center",
        subjects: ["person"],
        audioType: "music",
        detector: "test-detector",
        confidence: 0.88
      },
      {
        shotId: "sh-06",
        sourceAssetId: "src-01",
        startSeconds: 15.0,
        endSeconds: 18.0,
        durationSeconds: 3.0,
        startFrame: 450,
        endFrame: 540,
        cameraMotion: "static",
        tags: ["social-proof", "testimonial", "customer"],
        quality: 80,
        dominantColour: "brand",
        screenDirection: "center",
        subjects: ["person"],
        audioType: "dialogue",
        detector: "test-detector",
        confidence: 0.8
      },
      {
        shotId: "sh-07",
        sourceAssetId: "src-01",
        startSeconds: 18.0,
        endSeconds: 21.0,
        durationSeconds: 3.0,
        startFrame: 540,
        endFrame: 630,
        cameraMotion: "static",
        tags: ["cta", "button", "sign-up"],
        quality: 92,
        dominantColour: "brand",
        screenDirection: "center",
        subjects: [],
        audioType: "music",
        detector: "test-detector",
        confidence: 0.92
      },
      {
        shotId: "sh-08",
        sourceAssetId: "src-01",
        startSeconds: 21.0,
        endSeconds: 24.0,
        durationSeconds: 3.0,
        startFrame: 630,
        endFrame: 720,
        cameraMotion: "static",
        tags: ["brand-close", "logo", "brand"],
        quality: 95,
        dominantColour: "brand",
        screenDirection: "center",
        subjects: [],
        audioType: "music",
        detector: "test-detector",
        confidence: 0.95
      }
    ],
    execution: {
      probedAt: "2023-11-15T02:52:08.372Z",
      host: "test-host",
      ffmpeg: "7.0.2"
    },
    createdAt: "2023-11-15T02:52:08.372Z"
  };
}

function createMinimalAudioAnalysis() {
  return {
    audioAnalysisSchemaVersion: "1.0",
    analysisId: "an-test-01",
    projectId: "test-project",
    source: {
      assetId: "src-01",
      sha256: "sha256:" + "a".repeat(64)
    },
    payload: {
      duration: 30.0,
      sampleRate: 48000,
      tempo: {
        value: 120,
        confidence: 0.9,
        confidenceSource: "librosa",
        method: "beat_track",
        stability: 0.85
      },
      beats: [
        { t: 0.5, confidence: 0.9 },
        { t: 1.0, confidence: 0.9 },
        { t: 1.5, confidence: 0.85 },
        { t: 2.0, confidence: 0.9 },
        { t: 2.5, confidence: 0.85 },
        { t: 3.0, confidence: 0.9 },
        { t: 3.5, confidence: 0.85 },
        { t: 4.0, confidence: 0.9 },
        { t: 4.5, confidence: 0.85 },
        { t: 5.0, confidence: 0.9 }
      ],
      downbeats: [
        { t: 0.0, confidence: 0.95 },
        { t: 2.0, confidence: 0.9 },
        { t: 4.0, confidence: 0.9 },
        { t: 6.0, confidence: 0.85 },
        { t: 8.0, confidence: 0.9 }
      ],
      sections: [
        { id: "section-0", start: 0.0, end: 10.0, label: "intro" },
        { id: "section-1", start: 10.0, end: 20.0, label: "verse" },
        { id: "section-2", start: 20.0, end: 30.0, label: "chorus" }
      ],
      onsets: [
        { t: 0.5, strength: 0.8 },
        { t: 1.5, strength: 0.7 },
        { t: 2.5, strength: 0.75 },
        { t: 3.5, strength: 0.65 },
        { t: 4.5, strength: 0.7 }
      ],
      spectral: { centroid: 2000, rolloff: 4000, flux: 0.5 },
      energyCurve: [0.1, 0.3, 0.5, 0.7, 0.8, 0.9, 0.8, 0.7, 0.6, 0.5],
      dialogueIntervals: [],
      silenceIntervals: [],
      events: [],
      musicalKey: {
        key: "C",
        mode: "major",
        confidence: 0.8
      }
    },
    payloadSha256: "sha256:" + "b".repeat(64),
    config: {
      minDuration: 1.0,
      hopLength: 512,
      nFft: 2048
    },
    execution: {
      analyzedAt: "2023-11-15T02:52:08.372Z",
      host: "test-host",
      tool: "librosa",
      toolVersion: "0.10.2",
      pythonVersion: "3.14.7"
    },
    createdAt: "2023-11-15T02:52:08.372Z"
  };
}

test.beforeEach(async () => {
  testDir = await mkdtemp(join(tmpdir(), "visualskills-editorial-test-"));
  projectRoot = testDir;
  manifestPath = join(projectRoot, "production-manifest.json");
  configPath = join(projectRoot, "visualskills.config.json");
  config = {
    projectId: "test-project",
    seed: "test-seed-123",
    frameRate: 30,
    durationSeconds: 30
  };
  await writeFile(configPath, JSON.stringify(config, null, 2));
  await writeFile(manifestPath, JSON.stringify({
    schemaVersion: "1.0",
    projectId: "test-project",
    createdAt: "2023-11-15T02:52:08.372Z",
    entries: []
  }, null, 2));
});

test.afterEach(async () => {
  await rm(testDir, { recursive: true, force: true });
});

test("CLI editorial create --help exits 0 and prints help", async () => {
  const exitCode = await runCLI(["editorial", "create", "--help"]);
  assert.equal(exitCode, 0);
});

test("CLI editorial validate --help exits 0 and prints help", async () => {
  const exitCode = await runCLI(["editorial", "validate", "--help"]);
  assert.equal(exitCode, 0);
});

test("CLI editorial resolve --help exits 0 and prints help", async () => {
  const exitCode = await runCLI(["editorial", "resolve", "--help"]);
  assert.equal(exitCode, 0);
});

test("CLI editorial create without --input or artifact flags fails with MISSING_REQUIRED", async () => {
  const exitCode = await runCLI(["editorial", "create", "--plan-path=editorial-plan.json", "--project-root", projectRoot]);
  assert.equal(exitCode, 1);
});

test("CLI editorial create with artifact mode missing --brief fails", async () => {
  const exitCode = await runCLI([
    "editorial", "create",
    "--claims=claims.json",
    "--media-index=media.json",
    "--audio-analysis=audio.json",
    "--plan-path=editorial-plan.json",
    "--project-root", projectRoot
  ]);
  assert.equal(exitCode, 1);
});

test("CLI editorial create from artifacts succeeds with valid inputs", async () => {
  // Write input artifacts
  await writeFile(join(projectRoot, "intake.json"), JSON.stringify(createMinimalBrief(), null, 2));
  await writeFile(join(projectRoot, "claims-register.json"), JSON.stringify(createMinimalClaims(), null, 2));
  await writeFile(join(projectRoot, "media-index.json"), JSON.stringify(createMinimalMediaIndex(), null, 2));
  await writeFile(join(projectRoot, "audio-analysis.json"), JSON.stringify(createMinimalAudioAnalysis(), null, 2));

  const exitCode = await runCLI([
    "editorial", "create",
    "--brief=intake.json",
    "--claims=claims-register.json",
    "--media-index=media-index.json",
    "--audio-analysis=audio-analysis.json",
    "--genre-id=commercial/app-saas",
    "--plan-path=editorial-plan.json",
    "--project-root", projectRoot
  ]);

  assert.equal(exitCode, 0);

  // Verify output file exists and is valid
  const planContent = await readFile(join(projectRoot, "editorial-plan.json"), "utf8");
  const plan = JSON.parse(planContent);

  assert.equal(plan.editorialPlanSchemaVersion, "1.0");
  assert.ok(["ready", "ready-with-reservations", "blocked"].includes(plan.status));
  assert.equal(plan.projectReference.projectId, "test-project");
  assert.equal(plan.projectReference.mediaIndexId, "mi-test-01");
  assert.equal(plan.projectReference.audioAnalysisId, "an-test-01");
  assert.equal(plan.projectReference.genreProfileId, "commercial/app-saas");
  assert.equal(plan.genreApplication.genreId, "commercial/app-saas");
  assert.equal(plan.genreApplication.structureId, "problem-solution");
  assert.ok(plan.shots.length > 0);
  assert.ok(plan.sources.length > 0);
  assert.ok(plan.continuity.length > 0);
  assert.ok(plan.coverageChecks);
  assert.ok(plan.assumptions.length > 0);
  assert.ok(plan.openQuestions.length > 0);
});

test("CLI editorial create from JSON input succeeds", async () => {
  // Create a minimal valid editorial plan input
  const minimalPlan = {
    editorialPlanSchemaVersion: "1.0",
    editorialPlanId: "ep-test",
    status: "ready",
    projectReference: {
      projectId: "test-project",
      creativeDirectionSchemaVersion: "1.0",
      mediaIndexId: "mi-test",
      audioAnalysisId: "an-test",
      transcriptId: null,
      genreProfileId: "commercial/app-saas"
    },
    timeline: { frameRate: 30, totalFrames: 900, aspect: "16:9" },
    sources: [],
    shots: [
      {
        shotId: "sh-01",
        sourceShotId: "src-sh-01",
        sourceRange: { inSeconds: 0, outSeconds: 3 },
        recordRange: { inFrame: 0, outFrame: 90 },
        durationFrames: 90,
        purpose: "hook",
        techniqueId: "cold-open",
        narrativeFunction: "tease",
        musicRelation: null,
        transitionIn: { type: "fade", durationFrames: 15 },
        soundCues: [],
        motionGraphics: [],
        effects: [],
        colorDirection: { intent: "brand-palette", lutCategory: "neutral" },
        dialogueRef: null,
        rationale: "Test shot",
        confidence: 0.8,
        unresolved: []
      }
    ],
    rejections: [],
    continuity: [],
    coverageChecks: {
      recordRangesContiguous: true,
      recordCoversTotal: true,
      allSourceRangesInBounds: true,
      allAnchorsResolve: true,
      noIneligibleSource: true,
      rejectionsJustified: true
    },
    assumptions: [],
    openQuestions: [],
    blockingIssues: [],
    conflicts: []
  };

  await writeFile(join(projectRoot, "plan-input.json"), JSON.stringify(minimalPlan, null, 2));

  const exitCode = await runCLI([
    "editorial", "create",
    "--input=plan-input.json",
    "--plan-path=editorial-plan.json",
    "--project-root", projectRoot
  ]);

  assert.equal(exitCode, 0);

  const planContent = await readFile(join(projectRoot, "editorial-plan.json"), "utf8");
  const plan = JSON.parse(planContent);

  assert.equal(plan.editorialPlanSchemaVersion, "1.0");
  assert.equal(plan.status, "ready");
  assert.equal(plan.shots.length, 1);
});

test("CLI editorial validate validates existing plan", async () => {
  // First create a plan
  await writeFile(join(projectRoot, "intake.json"), JSON.stringify(createMinimalBrief(), null, 2));
  await writeFile(join(projectRoot, "claims-register.json"), JSON.stringify(createMinimalClaims(), null, 2));
  await writeFile(join(projectRoot, "media-index.json"), JSON.stringify(createMinimalMediaIndex(), null, 2));
  await writeFile(join(projectRoot, "audio-analysis.json"), JSON.stringify(createMinimalAudioAnalysis(), null, 2));

  await runCLI([
    "editorial", "create",
    "--brief=intake.json",
    "--claims=claims-register.json",
    "--media-index=media-index.json",
    "--audio-analysis=audio-analysis.json",
    "--genre-id=commercial/app-saas",
    "--plan-path=editorial-plan.json",
    "--project-root", projectRoot
  ]);

  // Now validate it
  const exitCode = await runCLI([
    "editorial", "validate",
    "--plan-path=editorial-plan.json",
    "--media-index=media-index.json",
    "--audio-analysis=audio-analysis.json",
    "--project-root", projectRoot
  ]);

  assert.equal(exitCode, 0);
});

test("CLI editorial validate fails for invalid plan", async () => {
  const invalidPlan = {
    editorialPlanSchemaVersion: "1.0",
    status: "ready",
    projectReference: { projectId: "test-project" }, // Missing required fields
    timeline: { frameRate: 30, totalFrames: 900, aspect: "16:9" },
    sources: [],
    shots: [],
    rejections: [],
    continuity: [],
    coverageChecks: {
      recordRangesContiguous: true,
      recordCoversTotal: true,
      allSourceRangesInBounds: true,
      allAnchorsResolve: true,
      noIneligibleSource: true,
      rejectionsJustified: true
    },
    assumptions: [],
    openQuestions: [],
    blockingIssues: [],
    conflicts: []
  };

  await writeFile(join(projectRoot, "invalid-plan.json"), JSON.stringify(invalidPlan, null, 2));

  const exitCode = await runCLI([
    "editorial", "validate",
    "--plan-path=invalid-plan.json",
    "--project-root", projectRoot
  ]);

  assert.equal(exitCode, 1);
});

test("CLI editorial resolve registers plan in manifest", async () => {
  await writeFile(join(projectRoot, "intake.json"), JSON.stringify(createMinimalBrief(), null, 2));
  await writeFile(join(projectRoot, "claims-register.json"), JSON.stringify(createMinimalClaims(), null, 2));
  await writeFile(join(projectRoot, "media-index.json"), JSON.stringify(createMinimalMediaIndex(), null, 2));
  await writeFile(join(projectRoot, "audio-analysis.json"), JSON.stringify(createMinimalAudioAnalysis(), null, 2));

  await runCLI([
    "editorial", "create",
    "--brief=intake.json",
    "--claims=claims-register.json",
    "--media-index=media-index.json",
    "--audio-analysis=audio-analysis.json",
    "--genre-id=commercial/app-saas",
    "--plan-path=editorial-plan.json",
    "--project-root", projectRoot
  ]);

  const exitCode = await runCLI([
    "editorial", "resolve",
    "--plan-path=editorial-plan.json",
    "--media-index=media-index.json",
    "--audio-analysis=audio-analysis.json",
    "--project-root", projectRoot
  ]);

  assert.equal(exitCode, 0);

  // Check manifest has entry
  const manifestContent = await readFile(manifestPath, "utf8");
  const manifest = JSON.parse(manifestContent);
  const entry = manifest.entries.find(e => e.artifactId === "editorial-plan" && e.scopeId === "main");
  assert.ok(entry);
  assert.equal(entry.path, "editorial-plan.json");
});

test("validateEditorialPlan validates correct structure", async () => {
  const validPlan = {
    editorialPlanSchemaVersion: "1.0",
    editorialPlanId: "ep-test",
    status: "ready",
    projectReference: {
      projectId: "test-project",
      creativeDirectionSchemaVersion: "1.0",
      mediaIndexId: "mi-test",
      audioAnalysisId: "an-test",
      transcriptId: null,
      genreProfileId: "commercial/app-saas"
    },
    timeline: { frameRate: 30, totalFrames: 900, aspect: "16:9" },
    sources: [],
    shots: [
      {
        shotId: "sh-01",
        sourceShotId: "src-sh-01",
        sourceRange: { inSeconds: 0, outSeconds: 3 },
        recordRange: { inFrame: 0, outFrame: 90 },
        durationFrames: 90,
        purpose: "hook",
        techniqueId: "cold-open",
        narrativeFunction: "tease",
        musicRelation: null,
        transitionIn: { type: "fade", durationFrames: 15 },
        soundCues: [],
        motionGraphics: [],
        effects: [],
        colorDirection: { intent: "brand-palette", lutCategory: "neutral" },
        dialogueRef: null,
        rationale: "Test shot",
        confidence: 0.8,
        unresolved: []
      }
    ],
    rejections: [],
    continuity: [],
    coverageChecks: {
      recordRangesContiguous: true,
      recordCoversTotal: true,
      allSourceRangesInBounds: true,
      allAnchorsResolve: true,
      noIneligibleSource: true,
      rejectionsJustified: true
    },
    assumptions: [],
    openQuestions: [],
    blockingIssues: [],
    conflicts: []
  };

  const result = validateEditorialPlan(validPlan, "/test/path.json");
  assert.equal(result.valid, true);
  assert.equal(result.errors.length, 0);
});

test("validateEditorialPlan rejects invalid schema version", async () => {
  const invalidPlan = {
    editorialPlanSchemaVersion: "2.0", // Wrong version
    status: "ready",
    projectReference: {
      projectId: "test-project",
      creativeDirectionSchemaVersion: "1.0",
      mediaIndexId: "mi-test",
      audioAnalysisId: "an-test",
      transcriptId: null,
      genreProfileId: "commercial/app-saas"
    },
    timeline: { frameRate: 30, totalFrames: 900, aspect: "16:9" },
    sources: [],
    shots: [],
    rejections: [],
    continuity: [],
    coverageChecks: {
      recordRangesContiguous: true,
      recordCoversTotal: true,
      allSourceRangesInBounds: true,
      allAnchorsResolve: true,
      noIneligibleSource: true,
      rejectionsJustified: true
    },
    assumptions: [],
    openQuestions: [],
    blockingIssues: [],
    conflicts: []
  };

  const result = validateEditorialPlan(invalidPlan, "/test/path.json");
  assert.equal(result.valid, false);
  assert.ok(result.errors.some(e => e.includes("editorialPlanSchemaVersion")));
});

test("validateEditorialPlan rejects invalid status", async () => {
  const invalidPlan = {
    editorialPlanSchemaVersion: "1.0",
    status: "invalid-status",
    projectReference: {
      projectId: "test-project",
      creativeDirectionSchemaVersion: "1.0",
      mediaIndexId: "mi-test",
      audioAnalysisId: "an-test",
      transcriptId: null,
      genreProfileId: "commercial/app-saas"
    },
    timeline: { frameRate: 30, totalFrames: 900, aspect: "16:9" },
    sources: [],
    shots: [],
    rejections: [],
    continuity: [],
    coverageChecks: {
      recordRangesContiguous: true,
      recordCoversTotal: true,
      allSourceRangesInBounds: true,
      allAnchorsResolve: true,
      noIneligibleSource: true,
      rejectionsJustified: true
    },
    assumptions: [],
    openQuestions: [],
    blockingIssues: [],
    conflicts: []
  };

  const result = validateEditorialPlan(invalidPlan, "/test/path.json");
  assert.equal(result.valid, false);
  assert.ok(result.errors.some(e => e.includes("status")));
});

test("assembleEditorialPlan creates valid plan from artifacts", async () => {
  const brief = createMinimalBrief();
  const claims = createMinimalClaims();
  const mediaIndex = createMinimalMediaIndex();
  const audioAnalysis = createMinimalAudioAnalysis();

  const plan = await assembleEditorialPlan(
    { brief, claims, mediaIndex, audioAnalysis, transcript: null },
    { seed: "test-seed", projectId: "test-project", frameRate: 30, durationSeconds: 30, genreId: "commercial/app-saas", genreProfile: await getGenreProfile("commercial/app-saas") }
  );

  assert.equal(plan.editorialPlanSchemaVersion, "1.0");
  assert.ok(["ready", "ready-with-reservations", "blocked"].includes(plan.status));
  assert.equal(plan.projectReference.projectId, "test-project");
  assert.ok(plan.shots.length > 0);
  assert.ok(plan.sources.length > 0);
  assert.ok(plan.continuity.length > 0);
  assert.ok(plan.coverageChecks);
  assert.ok(plan.assumptions.length > 0);
  assert.ok(plan.openQuestions.length > 0);
  assert.ok(plan.editorialPlanId.startsWith("ep-"));
});

test("assembleEditorialPlan assigns correct techniques to purposes", async () => {
  const brief = createMinimalBrief();
  const claims = createMinimalClaims();
  const mediaIndex = createMinimalMediaIndex();
  const audioAnalysis = createMinimalAudioAnalysis();

  const plan = await assembleEditorialPlan(
    { brief, claims, mediaIndex, audioAnalysis, transcript: null },
    { seed: "test-seed", projectId: "test-project", frameRate: 30, durationSeconds: 30, genreId: "commercial/app-saas", genreProfile: await getGenreProfile("commercial/app-saas") }
  );

  // Check that hook gets cold-open technique
  const hookShot = plan.shots.find(s => s.purpose === "hook");
  assert.ok(hookShot);
  assert.equal(hookShot.techniqueId, "cold-open");

  // Last shot gets emotional-pause (position override). app-saas
  // problem-solution beats end at cta, so the final shot is a cta shot.
  const lastShot = plan.shots[plan.shots.length - 1];
  assert.ok(lastShot);
  assert.equal(lastShot.techniqueId, "emotional-pause");
});

test("assembleEditorialPlan computes timing aligned to beats", async () => {
  const brief = createMinimalBrief();
  const claims = createMinimalClaims();
  const mediaIndex = createMinimalMediaIndex();
  const audioAnalysis = createMinimalAudioAnalysis();

  const plan = await assembleEditorialPlan(
    { brief, claims, mediaIndex, audioAnalysis, transcript: null },
    { seed: "test-seed", projectId: "test-project", frameRate: 30, durationSeconds: 30, genreId: "commercial/app-saas", genreProfile: await getGenreProfile("commercial/app-saas") }
  );

  // Check that shots have musicRelation with anchors
  const shotsWithMusic = plan.shots.filter(s => s.musicRelation);
  assert.ok(shotsWithMusic.length > 0);

  for (const shot of shotsWithMusic) {
    assert.ok(shot.musicRelation.analysisId);
    assert.ok(shot.musicRelation.sectionId);
    assert.ok(shot.musicRelation.anchor);
    assert.ok(["downbeat", "beat", "onset", "section-start", "section-end", "peak"].includes(shot.musicRelation.anchor.eventType));
    assert.ok(Number.isInteger(shot.musicRelation.anchor.eventIndex));
    assert.ok(Number.isInteger(shot.musicRelation.anchor.resolvedFrame));
    assert.ok(Number.isInteger(shot.musicRelation.anchor.toleranceFrames));
  }
});

test("assembleEditorialPlan generates continuity checks", async () => {
  const brief = createMinimalBrief();
  const claims = createMinimalClaims();
  const mediaIndex = createMinimalMediaIndex();
  const audioAnalysis = createMinimalAudioAnalysis();

  const plan = await assembleEditorialPlan(
    { brief, claims, mediaIndex, audioAnalysis, transcript: null },
    { seed: "test-seed", projectId: "test-project", frameRate: 30, durationSeconds: 30, genreId: "commercial/app-saas", genreProfile: await getGenreProfile("commercial/app-saas") }
  );

  assert.ok(plan.continuity.length > 0);

  for (const cont of plan.continuity) {
    assert.ok(Array.isArray(cont.between));
    assert.equal(cont.between.length, 2);
    assert.ok(["action", "eye-line", "screen-direction", "colour", "audio"].includes(cont.type));
    assert.ok(["ok", "warn", "fail"].includes(cont.status));
  }
});

test("assembleEditorialPlan builds coverage checks from actual data", async () => {
  const brief = createMinimalBrief();
  const claims = createMinimalClaims();
  const mediaIndex = createMinimalMediaIndex();
  const audioAnalysis = createMinimalAudioAnalysis();

  const plan = await assembleEditorialPlan(
    { brief, claims, mediaIndex, audioAnalysis, transcript: null },
    { seed: "test-seed", projectId: "test-project", frameRate: 30, durationSeconds: 30, genreId: "commercial/app-saas", genreProfile: await getGenreProfile("commercial/app-saas") }
  );

  const cc = plan.coverageChecks;
  assert.equal(typeof cc.recordRangesContiguous, "boolean");
  assert.equal(typeof cc.recordCoversTotal, "boolean");
  assert.equal(typeof cc.allSourceRangesInBounds, "boolean");
  assert.equal(typeof cc.allAnchorsResolve, "boolean");
  assert.equal(typeof cc.noIneligibleSource, "boolean");
  assert.equal(typeof cc.rejectionsJustified, "boolean");
});

test("assembleEditorialPlan is deterministic with same seed", async () => {
  const brief = createMinimalBrief();
  const claims = createMinimalClaims();
  const mediaIndex = createMinimalMediaIndex();
  const audioAnalysis = createMinimalAudioAnalysis();

  const plan1 = await assembleEditorialPlan(
    { brief, claims, mediaIndex, audioAnalysis, transcript: null },
    { seed: "same-seed", projectId: "test-project", frameRate: 30, durationSeconds: 30, genreId: "commercial/app-saas", genreProfile: await getGenreProfile("commercial/app-saas") }
  );

  const plan2 = await assembleEditorialPlan(
    { brief, claims, mediaIndex, audioAnalysis, transcript: null },
    { seed: "same-seed", projectId: "test-project", frameRate: 30, durationSeconds: 30, genreId: "commercial/app-saas", genreProfile: await getGenreProfile("commercial/app-saas") }
  );

  assert.equal(plan1.editorialPlanId, plan2.editorialPlanId);
  assert.equal(plan1.shots.length, plan2.shots.length);
  for (let i = 0; i < plan1.shots.length; i++) {
    assert.equal(plan1.shots[i].shotId, plan2.shots[i].shotId);
    assert.equal(plan1.shots[i].recordRange.inFrame, plan2.shots[i].recordRange.inFrame);
    assert.equal(plan1.shots[i].recordRange.outFrame, plan2.shots[i].recordRange.outFrame);
  }
});

test("assembleEditorialPlan produces different output with different seed", async () => {
  const brief = createMinimalBrief();
  const claims = createMinimalClaims();
  const mediaIndex = createMinimalMediaIndex();
  const audioAnalysis = createMinimalAudioAnalysis();

  const plan1 = await assembleEditorialPlan(
    { brief, claims, mediaIndex, audioAnalysis, transcript: null },
    { seed: "seed-1", projectId: "test-project", frameRate: 30, durationSeconds: 30, genreId: "commercial/app-saas", genreProfile: await getGenreProfile("commercial/app-saas") }
  );

  const plan2 = await assembleEditorialPlan(
    { brief, claims, mediaIndex, audioAnalysis, transcript: null },
    { seed: "seed-2", projectId: "test-project", frameRate: 30, durationSeconds: 30, genreId: "commercial/app-saas", genreProfile: await getGenreProfile("commercial/app-saas") }
  );

  assert.notEqual(plan1.editorialPlanId, plan2.editorialPlanId);
});