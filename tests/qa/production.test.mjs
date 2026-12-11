import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile, mkdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { assembleEditorialPlan } from "../../scripts/editorial/intelligence.mjs";
import { generateMediaIndexId } from "../../scripts/analyze/probe.mjs";
import { getGenreProfile } from "../../scripts/genre/registry.mjs";
import { runProductionQA, computeReadiness, verifyReportFreshness } from "../../scripts/qa/production.mjs";

let testDir;
let projectRoot;

test.beforeEach(async () => {
  testDir = await mkdtemp(join(tmpdir(), "visualskills-qa-prod-"));
  projectRoot = testDir;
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
    { seed: "qa-test", projectId: "test-project", durationSeconds, genreId, genreProfile: profile, projectRoot, provenanceAssetIds: ["src-01"], ...extra }
  );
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

async function writeProject({ plan, mediaIndex, audioAnalysis, brief, claims, manifestEntries, provenance = validProvenance() }) {
  await mkdir(join(projectRoot, "assets"), { recursive: true });
  await writeFile(join(projectRoot, "assets", "src-01.mp4"), "fake-media-bytes");
  if (provenance !== null) {
    await writeFile(join(projectRoot, "asset-provenance.json"), JSON.stringify(provenance, null, 2));
  }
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

// ---- Readiness policy unit tests ----
test("computeReadiness: errors block, warnings degrade, info never blocks", () => {
  assert.equal(computeReadiness([]), "ready");
  assert.equal(computeReadiness([{ severity: "info" }]), "ready");
  assert.equal(computeReadiness([{ severity: "warning" }]), "ready-with-warnings");
  assert.equal(computeReadiness([{ severity: "warning" }, { severity: "error" }]), "blocked");
});

// ---- E1: motion graphics use assembled purpose; kinetic gating honored ----
test("E1: applicable shots carry genre motion graphics; kinetic-disabled genre emits none", async () => {
  const plan = await assemble({});
  const hook = plan.shots.find(s => s.purpose === "hook");
  assert.ok(hook.motionGraphics.some(m => m.kind === "title-card" && m.identity.startsWith("ui-clean:")), JSON.stringify(hook.motionGraphics));
  const social = plan.shots.find(s => s.purpose === "social-proof");
  if (social) assert.ok(social.motionGraphics.some(m => m.kind === "lower-third"));
  const cta = plan.shots.find(s => s.purpose === "cta");
  if (cta) assert.ok(cta.soundCues.some(c => c.role === "hit"), "CTA sound hit cue must fire from assignedPurpose");

  const logoPlan = await assemble({ genreId: "trailer/logo-reveal", durationSeconds: 5 });
  const kineticKinds = logoPlan.shots.flatMap(s => s.motionGraphics.map(m => m.kind));
  assert.ok(!kineticKinds.includes("title-card") && !kineticKinds.includes("lower-third"),
    `kinetic-disabled genre must not emit title-card/lower-third, got ${JSON.stringify(kineticKinds)}`);
});

// ---- E2: coverage computed from mapped ranges ----
test("E2: assembled coverage is true for valid ranges and QA rejects tampered ranges", async () => {
  const plan = await assemble({ rightsEligible: true });
  assert.equal(plan.coverageChecks.allSourceRangesInBounds, true);

  const mediaIndex = createMediaIndex({ rightsEligible: true });
  const paths = await writeProject({ plan, mediaIndex, audioAnalysis: createAudioAnalysis() });
  const tampered = JSON.parse(JSON.stringify(plan));
  tampered.shots[0].sourceRange.outSeconds = 999;
  await writeFile(paths.planPath, JSON.stringify(tampered, null, 2));
  const report = await runProductionQA(qaArgs(paths));
  assert.equal(report.readiness, "blocked");
  assert.ok(report.findings.some(f => f.category === "coverage" || f.category === "cross-artifact"), JSON.stringify(report.findings.map(f => f.title)));
});

// ---- E3: first-shot transition prohibitions ----
test("E3: fade-prohibiting genres do not get a fade first transition", async () => {
  const ugc = await assemble({ genreId: "commercial/ugc-tiktok", aspect: "9:16", durationSeconds: 15 });
  assert.notEqual(ugc.shots[0].transitionIn.type, "fade");
  assert.equal(ugc.shots[0].transitionIn.type, "cut");
  assert.ok(ugc.genreApplication.transitionsApplied.substitutions.some(s => s.shotId === ugc.shots[0].shotId && s.from === "fade" && s.to === "cut"));

  const auto = await assemble({ genreId: "corporate/automotive-motorsport" });
  assert.notEqual(auto.shots[0].transitionIn.type, "fade");
  assert.notEqual(auto.shots[0].transitionIn.type, "cut"); // cut is also prohibited; fallback chain picks match
  assert.equal(auto.shots[0].transitionIn.type, "match");
});

// ---- E4: frame-rate provenance ----
test("E4: frame-rate source is explicit in timeline and assumptions", async () => {
  const assumed = await assemble({});
  assert.equal(assumed.timeline.frameRateSource, "assumed-default-30");
  assert.ok(assumed.assumptions.some(a => a.field === "timeline.frameRate" && a.assumption.includes("assumed")));

  const explicit = await assemble({ extra: { frameRate: 25, frameRateSource: "explicit --frame-rate" } });
  assert.equal(explicit.timeline.frameRate, 25);
  assert.equal(explicit.timeline.frameRateSource, "explicit --frame-rate");
  assert.ok(explicit.assumptions.some(a => a.field === "timeline.frameRate" && a.assumption.includes("explicitly")));
});

// ---- E5: transition trace reflects actual applied transitions ----
test("E5: transitionsApplied matches actual shot transitions", async () => {
  const plan = await assemble({ genreId: "corporate/automotive-motorsport" });
  const actual = [...new Set(plan.shots.map(s => s.transitionIn.type))].sort();
  assert.deepEqual([...plan.genreApplication.transitionsApplied.types].sort(), actual);
  for (const sub of plan.genreApplication.transitionsApplied.substitutions) {
    const shot = plan.shots.find(s => s.shotId === sub.shotId);
    assert.ok(shot, `substitution shot ${sub.shotId} exists`);
    assert.equal(shot.transitionIn.type, sub.to);
  }
});

// ---- QA: rights-eligible production reaches ready; unknown rights block ----
test("QA: rights-eligible production passes; unknown rights block with evidence findings", async () => {
  // Source file must exist before assembly so the snapshot's fileAccessible
  // evidence matches what QA later recomputes from the filesystem.
  await mkdir(join(projectRoot, "assets"), { recursive: true });
  await writeFile(join(projectRoot, "assets", "src-01.mp4"), "fake-media-bytes");
  const eligiblePlan = await assemble({ rightsEligible: true, extra: { frameRate: 30, frameRateSource: "explicit --frame-rate" } });
  const paths = await writeProject({
    plan: eligiblePlan,
    mediaIndex: createMediaIndex({ rightsEligible: true }),
    audioAnalysis: createAudioAnalysis(),
    manifestEntries: [
      { artifactId: "editorial-plan", scopeId: "main", path: "editorial-plan.json" },
      { artifactId: "media-index", scopeId: "main", path: "media-index.json" },
      { artifactId: "audio-analysis", scopeId: "src-01", path: "audio-analysis.json" },
      { artifactId: "brief", scopeId: "intake", path: "intake.json" },
      { artifactId: "claims-register", scopeId: "claims-register", path: "claims-register.json" }
    ]
  });
  const report = await runProductionQA(qaArgs(paths));
  assert.equal(report.readiness, "ready", JSON.stringify(report.findings, null, 2));
  assert.equal(report.summary.errors, 0);

  const blockedPlan = await assemble({ rightsEligible: false });
  const paths2 = await writeProject({ plan: blockedPlan, mediaIndex: createMediaIndex({ rightsEligible: false }), audioAnalysis: createAudioAnalysis() });
  const blockedReport = await runProductionQA(qaArgs(paths2));
  assert.equal(blockedReport.readiness, "blocked");
  assert.ok(blockedReport.findings.some(f => f.category === "rights" && f.severity === "error"));
  assert.notEqual(blockedPlan.status, "ready");
});

// ---- QA: poisoned plan (audit scenario) is blocked on every fabricated axis ----
test("QA: poisoned plan with fake genre, bogus shot and fabricated ready is blocked", async () => {
  const plan = await assemble({ rightsEligible: true });
  const poisoned = JSON.parse(JSON.stringify(plan));
  poisoned.shots[0].sourceShotId = "nonexistent-shot";
  poisoned.projectReference.genreProfileId = "commercial/fake-genre";
  poisoned.genreApplication.genreId = "commercial/fake-genre";
  poisoned.status = "ready";
  const paths = await writeProject({ plan: poisoned, mediaIndex: createMediaIndex({ rightsEligible: true }), audioAnalysis: createAudioAnalysis() });
  const report = await runProductionQA(qaArgs(paths));
  assert.equal(report.readiness, "blocked");
  const titles = report.findings.map(f => `${f.category}:${f.title}`);
  assert.ok(report.findings.some(f => f.category === "genre" && f.title.includes("Unregistered")), titles.join(" | "));
  assert.ok(report.findings.some(f => f.title.includes("Fabricated readiness")), titles.join(" | "));
  assert.ok(report.findings.some(f => f.category === "cross-artifact"), titles.join(" | "));
});

test("QA: fabricated genre with fixed shots still blocks", async () => {
  const plan = await assemble({ rightsEligible: true });
  plan.projectReference.genreProfileId = "commercial/fake-genre";
  plan.genreApplication.genreId = "commercial/fake-genre";
  plan.status = "ready";
  const paths = await writeProject({ plan, mediaIndex: createMediaIndex({ rightsEligible: true }), audioAnalysis: createAudioAnalysis() });
  const report = await runProductionQA(qaArgs(paths));
  assert.equal(report.readiness, "blocked");
  assert.ok(report.findings.some(f => f.title.includes("Unregistered")), JSON.stringify(report.findings.map(f => f.title)));
});

// ---- QA: claims gate ----
test("QA: usable unverified claim blocks; verified usable claim passes", async () => {
  const plan = await assemble({ rightsEligible: true });
  const claims = createValidClaims();
  claims.claims[0].status = "unsubstantiated";
  claims.claims[0].whatWouldVerifyIt = "Independent study";
  claims.claims[0].approvedWording = "TestApp saves developer time"; // usableOnScreen stays true
  const paths = await writeProject({ plan, mediaIndex: createMediaIndex({ rightsEligible: true }), audioAnalysis: createAudioAnalysis(), claims });
  const report = await runProductionQA(qaArgs(paths));
  assert.equal(report.readiness, "blocked");
  assert.ok(report.findings.some(f => f.category === "claims" && f.severity === "error"));
});

// ---- QA: cross-asset audio blocked ----
test("QA: cross-asset audio analysis is blocked", async () => {
  const plan = await assemble({ rightsEligible: true });
  const audio = createAudioAnalysis();
  audio.source = { assetId: "src-99", sha256: SHA };
  const paths = await writeProject({ plan, mediaIndex: createMediaIndex({ rightsEligible: true }), audioAnalysis: audio });
  const report = await runProductionQA(qaArgs(paths));
  assert.equal(report.readiness, "blocked");
  assert.ok(report.findings.some(f => f.category === "audio" && f.title.includes("not in MediaIndex")));
});

// ---- QA: deterministic reports ----
test("QA: identical inputs produce identical reports", async () => {
  const plan = await assemble({ rightsEligible: false });
  const paths = await writeProject({ plan, mediaIndex: createMediaIndex({ rightsEligible: false }), audioAnalysis: createAudioAnalysis() });
  const r1 = await runProductionQA(qaArgs(paths));
  const r2 = await runProductionQA(qaArgs(paths));
  assert.deepEqual(r1, r2);
  const serialized = JSON.stringify(r1);
  assert.ok(!serialized.includes(projectRoot), "report must not embed machine-specific absolute paths");
});

// ---- Phase 5.1: vacuity, hash authenticity, rights trust model, freshness ----

test("D1/D2: empty sources and empty shots can never pass QA", async () => {
  const plan = await assemble({ rightsEligible: true });
  const noSources = JSON.parse(JSON.stringify(plan));
  noSources.sources = [];
  const paths = await writeProject({ plan: noSources, mediaIndex: createMediaIndex({ rightsEligible: true }), audioAnalysis: createAudioAnalysis() });
  const r1 = await runProductionQA(qaArgs(paths));
  assert.equal(r1.readiness, "blocked");
  assert.ok(r1.findings.some(f => f.category === "completeness" && f.title.includes("no registered sources")), JSON.stringify(r1.findings.map(f => f.title)));

  const logo = await assemble({ genreId: "trailer/logo-reveal", durationSeconds: 5, rightsEligible: true });
  const empty = JSON.parse(JSON.stringify(logo));
  empty.shots = [];
  empty.sources = [];
  empty.continuity = [];
  empty.rejections = [];
  empty.coverageChecks = {
    recordRangesContiguous: true, recordCoversTotal: false, allSourceRangesInBounds: true,
    allAnchorsResolve: true, noIneligibleSource: true, rejectionsJustified: true
  };
  empty.genreApplication.techniquesUsed = [];
  empty.genreApplication.transitionsApplied = { types: [], substitutions: [] };
  empty.status = "blocked";
  const paths2 = await writeProject({ plan: empty, mediaIndex: createMediaIndex({ rightsEligible: true }), audioAnalysis: createAudioAnalysis() });
  const r2 = await runProductionQA(qaArgs(paths2));
  assert.equal(r2.readiness, "blocked");
  assert.ok(r2.findings.some(f => f.title.includes("no shots")), JSON.stringify(r2.findings.map(f => f.title)));
});

test("D1: shot-referenced asset missing from plan.sources is blocked; orphaned source warns", async () => {
  const plan = await assemble({ rightsEligible: true });
  const orphan = JSON.parse(JSON.stringify(plan));
  orphan.sources = [];
  const paths = await writeProject({ plan: orphan, mediaIndex: createMediaIndex({ rightsEligible: true }), audioAnalysis: createAudioAnalysis() });
  const r = await runProductionQA(qaArgs(paths));
  assert.ok(r.findings.some(f => f.title.includes("not registered in plan sources")), JSON.stringify(r.findings.map(f => f.title)));

  const withOrphan = JSON.parse(JSON.stringify(plan));
  const extra = JSON.parse(JSON.stringify(plan.sources[0]));
  extra.assetId = "src-02";
  withOrphan.sources.push(extra);
  const paths2 = await writeProject({ plan: withOrphan, mediaIndex: createMediaIndex({ rightsEligible: true }), audioAnalysis: createAudioAnalysis() });
  const r2 = await runProductionQA(qaArgs(paths2));
  assert.ok(r2.findings.some(f => f.title.includes("Orphaned registered source")), JSON.stringify(r2.findings.map(f => f.title)));
});

test("D3: consistently fabricated SHA-256 across all artefacts is rejected (bytes recomputed)", async () => {
  const plan = await assemble({ rightsEligible: true });
  const fake = "sha256:" + "c".repeat(64);
  const tamperedPlan = JSON.parse(JSON.stringify(plan));
  for (const s of tamperedPlan.sources) s.sha256 = fake;
  const mediaIndex = createMediaIndex({ rightsEligible: true });
  for (const s of mediaIndex.sources) s.sha256 = fake;
  const audio = createAudioAnalysis();
  audio.source.sha256 = fake;
  const paths = await writeProject({ plan: tamperedPlan, mediaIndex, audioAnalysis: audio });
  const report = await runProductionQA(qaArgs(paths));
  assert.equal(report.readiness, "blocked");
  assert.ok(report.findings.some(f => f.title.includes("does not match file bytes")), JSON.stringify(report.findings.map(f => f.title)));
});

test("D3: file changed after recording, missing file, and traversal path are each blocked distinctly", async () => {
  const plan = await assemble({ rightsEligible: true });
  const mediaIndex = createMediaIndex({ rightsEligible: true });
  const paths = await writeProject({ plan, mediaIndex, audioAnalysis: createAudioAnalysis() });

  // Changed bytes
  await writeFile(join(projectRoot, "assets", "src-01.mp4"), "tampered-bytes");
  let report = await runProductionQA(qaArgs(paths));
  assert.equal(report.readiness, "blocked");
  assert.ok(report.findings.some(f => f.title.includes("does not match file bytes")));

  // Missing file
  const { rm: rmFile } = await import("node:fs/promises");
  await rmFile(join(projectRoot, "assets", "src-01.mp4"));
  report = await runProductionQA(qaArgs(paths));
  assert.equal(report.readiness, "blocked");
  assert.ok(report.findings.some(f => f.title.includes("missing")), JSON.stringify(report.findings.map(f => f.title)));

  // Traversal: path escapes the production root
  const outsidePath = join(testDir, "..", "verify5b-outside.mp4");
  await writeFile(outsidePath, "outside-bytes");
  try {
    const escapingMedia = createMediaIndex({ rightsEligible: true });
    escapingMedia.sources[0].path = "../verify5b-outside.mp4";
    const paths3 = await writeProject({ plan, mediaIndex: escapingMedia, audioAnalysis: createAudioAnalysis() });
    report = await runProductionQA(qaArgs(paths3));
    assert.equal(report.readiness, "blocked");
    assert.ok(report.findings.some(f => f.title.includes("escapes production root")), JSON.stringify(report.findings.map(f => f.title)));
  } finally {
    await rmFile(outsidePath, { force: true });
  }
});

test("D4/D8: self-certified eligibility, bare provenance, and denied rights all block; reviewed evidence passes", async () => {
  const plan = await assemble({ rightsEligible: true });
  const mediaIndex = createMediaIndex({ rightsEligible: true });

  // Self-certified: eligible boolean, no provenance file at all
  let paths = await writeProject({ plan, mediaIndex, audioAnalysis: createAudioAnalysis(), provenance: null });
  let report = await runProductionQA(qaArgs(paths));
  assert.equal(report.readiness, "blocked");
  assert.ok(report.findings.some(f => f.title.includes("Self-certified")), JSON.stringify(report.findings.map(f => f.title)));

  // Bare provenance entry (assetId only)
  paths = await writeProject({ plan, mediaIndex, audioAnalysis: createAudioAnalysis(), provenance: { schemaVersion: "1.0", assets: [{ assetId: "src-01" }] } });
  report = await runProductionQA(qaArgs(paths));
  assert.equal(report.readiness, "blocked");
  assert.ok(report.findings.some(f => f.title.includes("Provenance evidence incomplete")), JSON.stringify(report.findings.map(f => f.title)));

  // Explicitly denied
  const denied = validProvenance();
  denied.assets[0].licence = "none";
  denied.assets[0].decision = "denied";
  paths = await writeProject({ plan, mediaIndex, audioAnalysis: createAudioAnalysis(), provenance: denied });
  report = await runProductionQA(qaArgs(paths));
  assert.equal(report.readiness, "blocked");
  assert.ok(report.findings.some(f => f.title.includes("explicitly denied")), JSON.stringify(report.findings.map(f => f.title)));

  // Provenance hash mismatch (record describes a different file)
  const wrongHash = validProvenance();
  wrongHash.assets[0].hash = "sha256:" + "d".repeat(64);
  paths = await writeProject({ plan, mediaIndex, audioAnalysis: createAudioAnalysis(), provenance: wrongHash });
  report = await runProductionQA(qaArgs(paths));
  assert.equal(report.readiness, "blocked");
  assert.ok(report.findings.some(f => f.title.includes("Provenance hash mismatch")), JSON.stringify(report.findings.map(f => f.title)));
});

test("D6: QA report fingerprints bind it to inputs; mutation makes it stale", async () => {
  const plan = await assemble({ rightsEligible: true });
  const manifestEntries = [
    { artifactId: "editorial-plan", scopeId: "main", path: "editorial-plan.json" },
    { artifactId: "media-index", scopeId: "main", path: "media-index.json" },
    { artifactId: "audio-analysis", scopeId: "src-01", path: "audio-analysis.json" },
    { artifactId: "brief", scopeId: "intake", path: "intake.json" },
    { artifactId: "claims-register", scopeId: "claims-register", path: "claims-register.json" }
  ];
  const paths = await writeProject({ plan, mediaIndex: createMediaIndex({ rightsEligible: true }), audioAnalysis: createAudioAnalysis(), manifestEntries });
  const report = await runProductionQA(qaArgs(paths));
  assert.ok(report.inputs.plan.sha256.startsWith("sha256:"), "plan fingerprint recorded");
  assert.ok(report.inputs.genreProfile.sha256.startsWith("sha256:"), "genre profile fingerprint recorded");
  assert.ok(report.inputs.provenance.sha256.startsWith("sha256:"), "provenance fingerprint recorded");

  let fresh = await verifyReportFreshness(report, qaArgs(paths));
  assert.equal(fresh.fresh, true, JSON.stringify(fresh));

  const brief = createValidBrief();
  brief.objective.primary = "Changed objective";
  await writeFile(paths.briefPath, JSON.stringify(brief, null, 2));
  fresh = await verifyReportFreshness(report, qaArgs(paths));
  assert.equal(fresh.fresh, false);
  assert.ok(fresh.mismatches.includes("brief"), JSON.stringify(fresh));

  const report2 = await runProductionQA(qaArgs(paths));
  assert.notEqual(report2.inputs.brief.sha256, report.inputs.brief.sha256);
  fresh = await verifyReportFreshness(report2, qaArgs(paths));
  assert.equal(fresh.fresh, true);
});

