import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile, mkdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { main } from "../../scripts/cli/index.mjs";
import { assembleEditorialPlan } from "../../scripts/editorial/intelligence.mjs";
import { generateMediaIndexId } from "../../scripts/analyze/probe.mjs";
import { getGenreProfile } from "../../scripts/genre/registry.mjs";

let testDir;
let projectRoot;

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

test.beforeEach(async () => {
  testDir = await mkdtemp(join(tmpdir(), "visualskills-qa-cli-"));
  projectRoot = testDir;
  const config = {
    schemaVersion: "1.0", projectId: "test-project", seed: "test-seed",
    visualskillsDir: "./VisualSkills", catalogDir: "./vs/catalog",
    publicAssetsDir: "./public/vs-assets", deliveryProfile: null, audioSources: []
  };
  await writeFile(join(projectRoot, "visualskills.config.json"), JSON.stringify(config, null, 2));
});

test.afterEach(async () => {
  await rm(testDir, { recursive: true, force: true });
});

// ---- Production-shaped fixtures (pass validateBrief / validateClaimsRegister) ----
function createValidBrief() {
  return {
    intakeSchemaVersion: "1.0",
    status: "complete-with-assumptions",
    project: { projectId: "test-project", workingMode: "autonomous", requestSummary: "QA test commercial" },
    client: { identity: null, industry: null, industryProfileId: null, industryProfileResolved: false },
    product: { name: "TestApp", isPlaceholder: false, category: "SaaS", whatItDoes: "Workflow software", whoItIsFor: "Developers", differentiator: "Fast" },
    objective: { primary: "Drive signups", secondary: [], funnelStage: "awareness", successCriteria: [] },
    audience: { primary: "Developers", secondary: null, pains: [], objections: [] },
    message: { corePromise: "Fast workflow", supportingPoints: [], callToAction: "Sign up", toneWords: ["professional"] },
    claimCandidates: [],
    production: {
      videoTypeProfileId: null, videoTypeProfileResolved: false,
      requestedDurationSeconds: 30, durationStated: true, durationNotes: null,
      aspects: ["16:9"], styleHints: ["modern-technology"], language: "en", captionsRequired: true
    },
    deliverables: [{ aspect: "16:9", deliveryProfileId: "social-landscape-1080p", deliveryClass: "final", verifiedAgainstConfig: false }],
    previewProfiles: [],
    brandAssets: { logoSupplied: false, fontsSupplied: false, colourValuesSupplied: false, guidelinesSupplied: false, notes: null },
    suppliedAssets: [],
    audioIntent: { candidatePaletteId: "modern-technology", voiceover: "none" },
    rightsContextDraft: { intendedUses: ["commercial-advertising"], territories: ["US"], platforms: ["youtube"], distributionChannels: ["paid-social"] },
    constraints: { legalOrRegulatory: [], mandatories: [], exclusions: [], accessibility: [] },
    references: [], assumptions: [], openQuestions: [], blockingIssues: [], conflicts: []
  };
}

function createValidClaims() {
  return {
    claimsRegisterSchemaVersion: "1.0",
    status: "complete",
    intakeReference: { claimCandidatesReceived: 1, claimsAfterDecomposition: 1 },
    claims: [{
      id: "claim-001", text: "TestApp saves developer time", impliedNotStated: false,
      category: "performance", requiredByRequester: true, evidenceType: "direct-observation",
      status: "verified", usableOnScreen: true, approvedWording: "TestApp saves developer time",
      requiredQualifier: null, whatWouldVerifyIt: null, provenance: "direct-observation",
      evidenceSummary: "Verified via product testing", tagging: []
    }],
    refusedClaims: [], evidenceRequested: [],
    corePromiseAssessment: { verdict: "supported", supportedBy: ["claim-001"], gaps: [], contradictions: [] },
    regulatedClaims: [], assumptions: [], openQuestions: [], blockingIssues: [], conflicts: []
  };
}

const SHA = "sha256:" + createHash("sha256").update("fake-media-bytes").digest("hex");

function createMediaIndexRaw({ rightsEligible = true }
 = {}) {
  const frameRate = 30;
  return {
    mediaIndexSchemaVersion: "1.0",
    mediaIndexId: "mi-qa",
    projectId: "test-project",
    sources: [
      {
        assetId: "src-01",
        path: "assets/src-01.mp4",
        sha256: SHA,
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
function createMediaIndex(opts) {
  const mi = createMediaIndexRaw(opts);
  // Genuine probe identity: QA recomputes generateMediaIndexId(sources).
  mi.mediaIndexId = generateMediaIndexId(mi.sources);
  return mi;
}


function createAudioAnalysis() {
  return {
    audioAnalysisSchemaVersion: "1.0",
    analysisId: "an-qa",
    projectId: "test-project",
    source: {
      assetId: "src-01",
      sha256: SHA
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

// rightsEligible=false variants strip the fixture's rights evidence.
function mediaIndexFor({ rightsEligible }) {
  const mi = createMediaIndex({ rightsEligible });
  if (!rightsEligible) {
    for (const s of mi.sources) delete s.rights;
  }
  return mi;
}

async function assemble({ genreId = "commercial/app-saas", durationSeconds = 30, aspect = "16:9", rightsEligible = false, extra = {} } = {}) {
  const profile = await getGenreProfile(genreId);
  const brief = createValidBrief();
  if (aspect !== "16:9") {
    brief.production.aspects = [aspect];
    brief.deliverables = [{ aspect, deliveryProfileId: "social-vertical-1080p", deliveryClass: "final", verifiedAgainstConfig: false }];
  }
  return assembleEditorialPlan(
    { brief, claims: createValidClaims(), mediaIndex: mediaIndexFor({ rightsEligible }), audioAnalysis: createAudioAnalysis(), transcript: null },
    { seed: "qa-test", projectId: "test-project", durationSeconds, genreId, genreProfile: profile, projectRoot, ...extra }
  );
}

async function writeProject({ plan, mediaIndex, audioAnalysis, brief, claims, manifestEntries }) {
  await mkdir(join(projectRoot, "assets"), { recursive: true });
  await writeFile(join(projectRoot, "assets", "src-01.mp4"), "fake-media-bytes");
  const paths = {
    planPath: join(projectRoot, "editorial-plan.json"),
    mediaIndexPath: join(projectRoot, "media-index.json"),
    audioAnalysisPath: join(projectRoot, "audio-analysis.json"),
    briefPath: join(projectRoot, "intake.json"),
    claimsPath: join(projectRoot, "claims-register.json")
  };
  await writeFile(paths.planPath, JSON.stringify(plan, null, 2));
  await writeFile(paths.mediaIndexPath, JSON.stringify(mediaIndex, null, 2));
  await writeFile(paths.audioAnalysisPath, JSON.stringify(audioAnalysis, null, 2));
  await writeFile(paths.briefPath, JSON.stringify(brief ?? createValidBrief(), null, 2));
  await writeFile(paths.claimsPath, JSON.stringify(claims ?? createValidClaims(), null, 2));
  if (manifestEntries) {
    await writeFile(join(projectRoot, "production-manifest.json"), JSON.stringify({ schemaVersion: "1.0", projectId: "test-project", entries: manifestEntries }, null, 2));
  }
  return paths;
}

function qaArgs(paths) {
  return { projectRoot, ...paths, manifestPath: join(projectRoot, "production-manifest.json") };
}



// Meaningful provenance record (Phase 5.1 trust model): licence basis,
// permitted uses, matching file hash, reviewed evidence with reviewer.
function validProvenance() {
  return {
    schemaVersion: "1.0",
    assets: [{
      assetId: "src-01",
      kind: "video",
      filePath: "assets/src-01.mp4",
      source: "test-acquisition",
      sourceDetail: "Acquired for QA fixture production",
      creator: "QA fixture",
      licence: "CC0-1.0",
      licenceUrl: "https://creativecommons.org/publicdomain/zero/1.0/",
      permittedUses: ["commercial-advertising", "paid-social-advertising"],
      hash: SHA,
      verificationEvidence: [{
        type: "licence-document",
        description: "CC0 licence deed covering fixture media",
        review: {
          reviewedBy: "qa-reviewer@example.com",
          reviewedAt: "2026-01-01",
          organisation: "test-org",
          independenceAttestation: "Reviewer independent of the creator",
          evidenceExaminedAttestation: "Licence document examined",
          findings: "Approved for commercial advertising use"
        }
      }]
    }]
  };
}

// Write input artefacts, then assemble the plan through the real CLI.
async function setupCliProject({ rightsEligible, createExtraArgs = ["--frame-rate=30"] }) {
  await mkdir(join(projectRoot, "assets"), { recursive: true });
  await writeFile(join(projectRoot, "assets", "src-01.mp4"), "fake-media-bytes");
  await writeFile(join(projectRoot, "intake.json"), JSON.stringify(createValidBrief(), null, 2));
  await writeFile(join(projectRoot, "claims-register.json"), JSON.stringify(createValidClaims(), null, 2));
  await writeFile(join(projectRoot, "media-index.json"), JSON.stringify(mediaIndexFor({ rightsEligible }), null, 2));
  await writeFile(join(projectRoot, "audio-analysis.json"), JSON.stringify(createAudioAnalysis(), null, 2));
  await writeFile(join(projectRoot, "asset-provenance.json"), JSON.stringify(validProvenance(), null, 2));
  let code;
  const { stderr } = await captureOutput(async () => {
    code = await runCLI(["--project-root", projectRoot, "editorial", "create",
      "--brief=intake.json", "--claims=claims-register.json",
      "--media-index=media-index.json", "--audio-analysis=audio-analysis.json",
      "--genre-id=commercial/app-saas", ...createExtraArgs,
      "--plan-path=editorial-plan.json"]);
  });
  assert.equal(code, 0, `editorial create failed: ${stderr}`);
}

test("CLI qa run: rights-eligible production exits 0 with no errors", async () => {
  await setupCliProject({ rightsEligible: true });
  let code;
  const { stdout, stderr } = await captureOutput(async () => {
    code = await runCLI(["--project-root", projectRoot, "qa", "run",
      "--plan-path=editorial-plan.json", "--media-index=media-index.json",
      "--audio-analysis=audio-analysis.json", "--brief=intake.json",
      "--claims=claims-register.json", "--output=qa-report.json"]);
  });
  assert.equal(code, 0, stderr);
  const report = JSON.parse(stdout.trim());
  assert.equal(report.qaReportSchemaVersion, "1.1");
  assert.equal(report.summary.errors, 0);
  assert.ok(["ready", "ready-with-warnings"].includes(report.readiness), report.readiness);
  const written = JSON.parse(await readFile(join(projectRoot, "qa-report.json"), "utf8"));
  assert.equal(written.readiness, report.readiness);
});

test("CLI qa run: unknown rights block with exit 1 and written report", async () => {
  await setupCliProject({ rightsEligible: false });
  let code;
  const { stdout } = await captureOutput(async () => {
    code = await runCLI(["--project-root", projectRoot, "qa", "run",
      "--plan-path=editorial-plan.json", "--media-index=media-index.json",
      "--audio-analysis=audio-analysis.json", "--brief=intake.json",
      "--claims=claims-register.json", "--output=qa-report.json"]);
  });
  assert.equal(code, 1);
  const report = JSON.parse(stdout.trim());
  assert.equal(report.readiness, "blocked");
  assert.ok(report.findings.some(f => f.category === "rights" && f.severity === "error"));
  const written = JSON.parse(await readFile(join(projectRoot, "qa-report.json"), "utf8"));
  assert.equal(written.readiness, "blocked");
});

test("CLI qa run: missing required flags fail with MISSING_REQUIRED", async () => {
  const { stderr } = await captureOutput(async () => {
    const code = await runCLI(["--project-root", projectRoot, "qa", "run"]);
    assert.equal(code, 1);
  });
  const err = JSON.parse(stderr.trim());
  assert.equal(err.code, "MISSING_REQUIRED");
  assert.ok(err.message.includes("--plan-path"));
});

test("CLI qa run: JSON-input poisoned plan cannot bypass production QA", async () => {
  // Assemble a valid plan in-process, then poison exactly as the audit did.
  const profile = await getGenreProfile("commercial/app-saas");
  const plan = await assembleEditorialPlan(
    { brief: createValidBrief(), claims: createValidClaims(), mediaIndex: mediaIndexFor({ rightsEligible: true }), audioAnalysis: createAudioAnalysis(), transcript: null },
    { seed: "qa-cli", projectId: "test-project", frameRate: 30, frameRateSource: "explicit --frame-rate", durationSeconds: 30, genreId: "commercial/app-saas", genreProfile: profile, projectRoot, provenanceAssetIds: ["src-01"] }
  );
  const poisoned = JSON.parse(JSON.stringify(plan));
  poisoned.shots[0].sourceShotId = "nonexistent-shot";
  poisoned.projectReference.genreProfileId = "commercial/fake-genre";
  poisoned.genreApplication.genreId = "commercial/fake-genre";
  poisoned.status = "ready";

  await mkdir(join(projectRoot, "assets"), { recursive: true });
  await writeFile(join(projectRoot, "assets", "src-01.mp4"), "fake-media-bytes");
  await writeFile(join(projectRoot, "intake.json"), JSON.stringify(createValidBrief(), null, 2));
  await writeFile(join(projectRoot, "claims-register.json"), JSON.stringify(createValidClaims(), null, 2));
  await writeFile(join(projectRoot, "media-index.json"), JSON.stringify(mediaIndexFor({ rightsEligible: true }), null, 2));
  await writeFile(join(projectRoot, "audio-analysis.json"), JSON.stringify(createAudioAnalysis(), null, 2));
  await writeFile(join(projectRoot, "poisoned-plan.json"), JSON.stringify(poisoned, null, 2));

  // Trust boundary: JSON-input create is structural-only (documented), so it
  // writes the poisoned plan; QA is the gate that must catch it.
  {
    let code;
    const { stderr } = await captureOutput(async () => {
      code = await runCLI(["--project-root", projectRoot, "editorial", "create",
        "--input=poisoned-plan.json", "--plan-path=editorial-plan.json"]);
    });
    assert.equal(code, 0, `JSON-input create (structural only): ${stderr}`);
  }

  let code;
  const { stdout } = await captureOutput(async () => {
    code = await runCLI(["--project-root", projectRoot, "qa", "run",
      "--plan-path=editorial-plan.json", "--media-index=media-index.json",
      "--audio-analysis=audio-analysis.json", "--brief=intake.json",
      "--claims=claims-register.json"]);
  });
  assert.equal(code, 1);
  const report = JSON.parse(stdout.trim());
  assert.equal(report.readiness, "blocked");
  const titles = report.findings.map(f => f.title);
  assert.ok(report.findings.some(f => f.title.includes("Unregistered genre")), titles.join(" | "));
  assert.ok(report.findings.some(f => f.title.includes("Fabricated readiness")), titles.join(" | "));
  assert.ok(report.findings.some(f => f.category === "cross-artifact"), titles.join(" | "));
});

test("CLI qa freshness: fresh report passes, mutated input makes it stale, rerun rebinds", async () => {
  await setupCliProject({ rightsEligible: true });
  let code;
  await captureOutput(async () => {
    code = await runCLI(["--project-root", projectRoot, "qa", "run",
      "--plan-path=editorial-plan.json", "--media-index=media-index.json",
      "--audio-analysis=audio-analysis.json", "--brief=intake.json",
      "--claims=claims-register.json", "--output=qa-report.json"]);
  });
  assert.equal(code, 0);

  let freshCode;
  const freshOut = await captureOutput(async () => {
    freshCode = await runCLI(["--project-root", projectRoot, "qa", "freshness", "--report=qa-report.json"]);
  });
  assert.equal(freshCode, 0, freshOut.stderr);
  assert.equal(JSON.parse(freshOut.stdout.trim()).fresh, true);

  const brief = JSON.parse(await readFile(join(projectRoot, "intake.json"), "utf8"));
  brief.objective.primary = "Mutated objective";
  await writeFile(join(projectRoot, "intake.json"), JSON.stringify(brief, null, 2));

  const staleOut = await captureOutput(async () => {
    freshCode = await runCLI(["--project-root", projectRoot, "qa", "freshness", "--report=qa-report.json"]);
  });
  assert.equal(freshCode, 1);
  const stale = JSON.parse(staleOut.stdout.trim());
  assert.equal(stale.fresh, false);
  assert.ok(stale.mismatches.includes("brief"), JSON.stringify(stale));

  await captureOutput(async () => {
    code = await runCLI(["--project-root", projectRoot, "qa", "run",
      "--plan-path=editorial-plan.json", "--media-index=media-index.json",
      "--audio-analysis=audio-analysis.json", "--brief=intake.json",
      "--claims=claims-register.json", "--output=qa-report.json"]);
  });
  assert.equal(code, 0);
  const fresh2 = await captureOutput(async () => {
    freshCode = await runCLI(["--project-root", projectRoot, "qa", "freshness", "--report=qa-report.json"]);
  });
  assert.equal(freshCode, 0);
  assert.equal(JSON.parse(fresh2.stdout.trim()).fresh, true);
});

test("CLI editorial create: omitted --frame-rate is recorded as assumed, not explicit (D7)", async () => {
  await setupCliProject({ rightsEligible: true, createExtraArgs: [] });
  const plan = JSON.parse(await readFile(join(projectRoot, "editorial-plan.json"), "utf8"));
  assert.equal(plan.timeline.frameRateSource, "assumed-default-30");
  assert.ok(plan.assumptions.some(a => a.field === "timeline.frameRate" && a.assumption.includes("assumed")));
  // QA must surface the assumption as a warning, never silent explicitness.
  let code;
  const { stdout } = await captureOutput(async () => {
    code = await runCLI(["--project-root", projectRoot, "qa", "run",
      "--plan-path=editorial-plan.json", "--media-index=media-index.json",
      "--audio-analysis=audio-analysis.json", "--brief=intake.json",
      "--claims=claims-register.json"]);
  });
  assert.equal(code, 0);
  const report = JSON.parse(stdout.trim());
  assert.ok(report.findings.some(f => f.title.includes("Frame rate assumed")), JSON.stringify(report.findings.map(f => f.title)));
});

test("D5 regression: editorial resolve refuses to legitimize poisoned/fake-ready plans", async () => {
  await setupCliProject({ rightsEligible: true });
  const planPath = join(projectRoot, "editorial-plan.json");
  const plan = JSON.parse(await readFile(planPath, "utf8"));

  // Fake genre + fabricated ready, in place at the registered path.
  const poisoned = JSON.parse(JSON.stringify(plan));
  poisoned.projectReference.genreProfileId = "commercial/fake-genre";
  poisoned.genreApplication.genreId = "commercial/fake-genre";
  poisoned.status = "ready";
  await writeFile(planPath, JSON.stringify(poisoned, null, 2));
  {
    let code;
    const { stderr } = await captureOutput(async () => {
      code = await runCLI(["--project-root", projectRoot, "editorial", "resolve",
        "--plan-path=editorial-plan.json", "--media-index=media-index.json",
        "--audio-analysis=audio-analysis.json"]);
    });
    assert.equal(code, 1);
    assert.ok(stderr.includes("not a registered genre"), stderr);
  }

  // Real genre but fabricated ready (assemble blocked-case plan, flip status).
  await setupCliProject({ rightsEligible: false });
  const blockedPlan = JSON.parse(await readFile(planPath, "utf8"));
  assert.equal(blockedPlan.status, "blocked");
  blockedPlan.status = "ready";
  await writeFile(planPath, JSON.stringify(blockedPlan, null, 2));
  {
    let code;
    const { stderr } = await captureOutput(async () => {
      code = await runCLI(["--project-root", projectRoot, "editorial", "resolve",
        "--plan-path=editorial-plan.json", "--media-index=media-index.json",
        "--audio-analysis=audio-analysis.json"]);
    });
    assert.equal(code, 1);
    assert.ok(stderr.includes("asserts status ready"), stderr);
  }

  // Honest resolve output labels readiness as not evaluated.
  await setupCliProject({ rightsEligible: true });
  {
    let code;
    const { stdout, stderr } = await captureOutput(async () => {
      code = await runCLI(["--project-root", projectRoot, "editorial", "resolve",
        "--plan-path=editorial-plan.json", "--media-index=media-index.json",
        "--audio-analysis=audio-analysis.json",
        "--brief=intake.json", "--claims=claims-register.json"]);
    });
    assert.equal(code, 0, stderr);
    const out = JSON.parse(stdout.trim());
    assert.ok(["ready", "ready-with-warnings"].includes(out.readiness), out.readiness);
    assert.ok(out.planStatus);
    assert.equal(out.status, undefined);
  }
});

