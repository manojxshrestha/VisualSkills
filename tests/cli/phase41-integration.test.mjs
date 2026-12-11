import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile, mkdir, readFile, copyFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { main } from "../../scripts/cli/index.mjs";
import { assembleEditorialPlan } from "../../scripts/editorial/intelligence.mjs";
import { getGenreProfile, GENRE_TAXONOMY, validateGenreProfile } from "../../scripts/genre/registry.mjs";
import { VALID_PURPOSES, VALID_TECHNIQUES, VALID_TRANSITION_TYPES } from "../../scripts/editorial/vocabulary.mjs";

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
  testDir = await mkdtemp(join(tmpdir(), "visualskills-phase41-"));
  projectRoot = testDir;
  const config = {
    schemaVersion: "1.0",
    projectId: "test-project",
    seed: "test-seed",
    visualskillsDir: "./VisualSkills",
    catalogDir: "./vs/catalog",
    publicAssetsDir: "./public/vs-assets",
    deliveryProfile: null,
    audioSources: []
  };
  await writeFile(join(projectRoot, "visualskills.config.json"), JSON.stringify(config, null, 2));
});

test.afterEach(async () => {
  await rm(testDir, { recursive: true, force: true });
});

// Production-shaped IntakeBrief 1.0 (passes validateBrief).
function createValidBrief() {
  return {
    intakeSchemaVersion: "1.0",
    status: "complete-with-assumptions",
    project: { projectId: "test-project", workingMode: "autonomous", requestSummary: "Integration commercial" },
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

// Production-shaped ClaimsRegister 1.0 (passes validateClaimsRegister).
function createValidClaims() {
  return {
    claimsRegisterSchemaVersion: "1.0",
    status: "complete",
    intakeReference: { claimCandidatesReceived: 1, claimsAfterDecomposition: 1 },
    claims: [{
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
      tagging: []
    }],
    refusedClaims: [],
    evidenceRequested: [],
    corePromiseAssessment: { verdict: "supported", supportedBy: ["claim-001"], gaps: [], contradictions: [] },
    regulatedClaims: [],
    assumptions: [],
    openQuestions: [],
    blockingIssues: [],
    conflicts: []
  };
}

function createModuleMediaIndex() {
  const sha = "sha256:" + "a".repeat(64);
  const shot = (i, tags) => ({
    shotId: `sh-0${i}`,
    sourceAssetId: "src-01",
    startSeconds: (i - 1) * 3,
    endSeconds: i * 3,
    durationSeconds: 3,
    startFrame: (i - 1) * 90,
    endFrame: i * 90,
    cameraMotion: "static",
    tags,
    quality: 90,
    detector: "test-detector",
    confidence: 0.9
  });
  return {
    mediaIndexSchemaVersion: "1.0",
    mediaIndexId: "mi-phase41",
    projectId: "test-project",
    sources: [{
      assetId: "src-01", path: "assets/src-01.mp4", sha256: sha, duration: 30,
      readable: true, hasAudio: true,
      rights: { eligible: true }
    }],
    shots: [
      shot(1, ["hook", "dynamic", "attention", "opening", "title"]),
      shot(2, ["problem", "pain", "context", "background"]),
      shot(3, ["solution", "relief", "reveal", "easy"]),
      shot(4, ["demo", "interface", "ui", "product", "demonstrate", "show"]),
      shot(5, ["benefits", "result", "outcome", "peak", "climax"]),
      shot(6, ["social-proof", "testimonial", "customer", "trust"]),
      shot(7, ["cta", "button", "click", "sign-up"]),
      shot(8, ["brand-close", "logo", "brand", "calm", "end"])
    ]
  };
}

function createModuleAudioAnalysis() {
  return {
    audioAnalysisSchemaVersion: "1.0",
    analysisId: "an-phase41",
    projectId: "test-project",
    source: { assetId: "src-01", sha256: "sha256:" + "a".repeat(64) },
    payload: {
      duration: 30,
      tempo: { value: 120, confidence: 0.9, confidenceSource: "tool", method: "librosa-beat-track" },
      beats: Array.from({ length: 20 }, (_, i) => ({ t: 0.5 + i * 0.5, confidence: 0.9 })),
      downbeats: Array.from({ length: 5 }, (_, i) => ({ t: i * 2, confidence: 0.9 })),
      sections: [{ id: "section-0", type: "full", start: 0, end: 30, confidence: 0.9 }],
      onsets: [{ t: 0.5, strength: 0.8, confidence: 0.8 }],
      spectral: { centroid: [], bandwidth: [], rolloff: [], contrast: [], rms: [], zcr: [] },
      loudness: { integratedLufs: -16, truePeakDb: -2 },
      musicalKey: { key: "C", mode: "major", confidence: 0.8 },
      dialogueIntervals: [],
      silenceIntervals: [],
      events: [],
      energyCurve: []
    }
  };
}

// 1. Same brief+media, two genres → demonstrably different editorial decisions.
test("genre selection changes editorial decisions (app-saas vs movie trailer)", async () => {
  const brief = createValidBrief();
  const claims = createValidClaims();
  const mediaIndex = createModuleMediaIndex();
  const audioAnalysis = createModuleAudioAnalysis();

  const saasProfile = await getGenreProfile("commercial/app-saas");
  const trailerProfile = await getGenreProfile("trailer/movie-game-book");

  const saasPlan = await assembleEditorialPlan(
    { brief, claims, mediaIndex, audioAnalysis, transcript: null },
    { seed: "s1", projectId: "test-project", frameRate: 30, durationSeconds: 30, genreId: "commercial/app-saas", genreProfile: saasProfile }
  );
  const trailerPlan = await assembleEditorialPlan(
    { brief, claims, mediaIndex, audioAnalysis, transcript: null },
    { seed: "s1", projectId: "test-project", frameRate: 30, durationSeconds: 30, genreId: "trailer/movie-game-book", genreProfile: trailerProfile }
  );

  assert.equal(saasPlan.projectReference.genreProfileId, "commercial/app-saas");
  assert.equal(trailerPlan.projectReference.genreProfileId, "trailer/movie-game-book");
  assert.equal(saasPlan.genreApplication.structureId, "problem-solution");
  assert.equal(trailerPlan.genreApplication.structureId, "teaser-trailer");
  assert.notDeepEqual(
    saasPlan.genreApplication.techniquesUsed,
    trailerPlan.genreApplication.techniquesUsed,
    "genre must change technique selection"
  );
  const saasPurposes = [...new Set(saasPlan.shots.map(s => s.purpose))].sort();
  const trailerPurposes = [...new Set(trailerPlan.shots.map(s => s.purpose))].sort();
  assert.notDeepEqual(saasPurposes, trailerPurposes, "genre must change beat/purpose coverage");
  // Trailer pacing cap (maximumSceneSeconds 6) must bound shot durations.
  for (const shot of trailerPlan.shots) {
    assert.ok(shot.durationFrames <= 6 * 30 + 30, `trailer shot ${shot.shotId} exceeds genre pacing cap`);
  }
  // Determinism: identical inputs → identical plan identity and shots.
  const saasPlan2 = await assembleEditorialPlan(
    { brief, claims, mediaIndex, audioAnalysis, transcript: null },
    { seed: "s1", projectId: "test-project", frameRate: 30, durationSeconds: 30, genreId: "commercial/app-saas", genreProfile: saasProfile }
  );
  assert.equal(saasPlan.editorialPlanId, saasPlan2.editorialPlanId);
  assert.deepEqual(
    saasPlan.shots.map(s => [s.shotId, s.recordRange.inFrame, s.recordRange.outFrame, s.techniqueId]),
    saasPlan2.shots.map(s => [s.shotId, s.recordRange.inFrame, s.recordRange.outFrame, s.techniqueId])
  );
});

// 2. Every registered genre profile conforms to authoritative vocabularies.
test("all 35 registered genre profiles pass strict vocabulary cross-validation", async () => {
  assert.equal(GENRE_TAXONOMY.length, 35);
  for (const entry of GENRE_TAXONOMY) {
    const profile = await getGenreProfile(entry.id);
    const validation = validateGenreProfile(profile);
    assert.ok(validation.valid, `${entry.id}: ${validation.errors.join("; ")}`);
    for (const p of profile.scenePurposeValues) assert.ok(VALID_PURPOSES.includes(p), `${entry.id} scenePurpose ${p}`);
    for (const s of profile.shotTypes) assert.ok(VALID_PURPOSES.includes(s.purpose), `${entry.id} shotType purpose ${s.purpose}`);
    for (const ns of profile.narrativeStructures) {
      for (const b of ns.beats) {
        assert.ok(VALID_PURPOSES.includes(b.purpose), `${entry.id} beat purpose ${b.purpose}`);
        for (const t of [...(b.requiredTechniques || []), ...(b.prohibitedTechniques || [])]) {
          assert.ok(VALID_TECHNIQUES.includes(t), `${entry.id} beat technique ${t}`);
        }
      }
    }
    const ts = profile.transitionStyle;
    for (const t of [ts.primary, ...(ts.secondary || []), ...(ts.avoid || [])]) {
      assert.ok(VALID_TRANSITION_TYPES.includes(t), `${entry.id} transition ${t}`);
    }
  }
});

// 3. Loader hardening: traversal, orphans, unknown IDs rejected; legit loads.
test("genre loader rejects traversal/orphan/unknown IDs", async () => {
  const cases = [
    ["../../genre.schema", "GENRE_INVALID_ID"],
    ["commercial/../../genre.schema", "GENRE_INVALID_ID"],
    ["/etc/passwd", "GENRE_INVALID_ID"],
    ["documentary/bio-profile", "GENRE_INVALID_ID"],
    ["corporate/internal-comms", "GENRE_NOT_FOUND"],
    ["commercial/does-not-exist", "GENRE_NOT_FOUND"]
  ];
  for (const [id, code] of cases) {
    const { stderr } = await captureOutput(async () => {
      const exit = await runCLI(["--project-root", projectRoot, "genre", "show", "--genre-id", id]);
      assert.equal(exit, 1, `${id} must fail`);
    });
    const err = JSON.parse(stderr.trim());
    assert.equal(err.code, code, `${id} → ${err.code}`);
  }
  const { stdout } = await captureOutput(async () => {
    const exit = await runCLI(["--project-root", projectRoot, "genre", "show", "--genre-id", "commercial/app-saas"]);
    assert.equal(exit, 0);
  });
  assert.ok(JSON.parse(stdout.trim()).profile.genreId === "commercial/app-saas");
});

// 4. genre recommend rejects structurally invalid plans (full validator gate).
test("genre recommend rejects invalid EditorialPlan", async () => {
  const planPath = join(projectRoot, "editorial-plan.json");
  await writeFile(planPath, JSON.stringify({ editorialPlanSchemaVersion: "1.0" }, null, 2));
  const { stderr } = await captureOutput(async () => {
    const exit = await runCLI(["--project-root", projectRoot, "genre", "recommend", "--plan-path", planPath, "--genre-id", "commercial/app-saas"]);
    assert.equal(exit, 1);
  });
  const err = JSON.parse(stderr.trim());
  assert.equal(err.code, "INVALID_ARGUMENT");
  assert.ok(err.message.includes("invalid"), err.message);
});

// 5. Full CLI chain on real sample media:
//    init → brief → claims → probe → scenes → audio → editorial create
//    → editorial resolve → genre recommend, with manifest + negative checks.
test("full production workflow via CLI on real sample media", async () => {
  const sampleMp4 = resolve(new URL("../../examples/sample-audio/test-video-with-audio.mp4", import.meta.url).pathname);
  await mkdir(join(projectRoot, "footage"), { recursive: true });
  await copyFile(sampleMp4, join(projectRoot, "footage", "clip1.mp4"));

  const briefInput = join(projectRoot, "brief-input.json");
  await writeFile(briefInput, JSON.stringify(createValidBrief(), null, 2));
  const claimsInput = join(projectRoot, "claims-input.json");
  await writeFile(claimsInput, JSON.stringify(createValidClaims(), null, 2));

  const steps = [
    ["init"],
    ["brief", "create", "--input", briefInput, "--brief-path", join(projectRoot, "intake.json")],
    ["claims", "create", "--input", claimsInput, "--register-path", join(projectRoot, "claims-register.json")]
  ];
  for (const step of steps) {
    let code;
    const { stderr } = await captureOutput(async () => {
      code = await runCLI(["--project-root", projectRoot, ...step]);
    });
    assert.equal(code, 0, `${step.join(" ")} failed: ${stderr}`);
  }

  // Manifest resolution for brief + claims (filename-scoped registration).
  for (const artifact of ["--artifact=brief:intake", "--artifact=claims-register:claims-register"]) {
    const { stdout } = await captureOutput(async () => {
      const code = await runCLI(["--project-root", projectRoot, "manifest", "resolve", artifact]);
      assert.equal(code, 0);
    });
    assert.equal(JSON.parse(stdout.trim()).success, true);
  }

  const probeInput = join(projectRoot, "probe-input.json");
  await writeFile(probeInput, JSON.stringify([{ assetId: "src-01", path: "footage/clip1.mp4" }], null, 2));
  const mediaIndexPath = join(projectRoot, "media-index.json");
  for (const step of [
    ["analyze", "probe", "--input", probeInput, "--output", mediaIndexPath],
    ["analyze", "scenes", "--media-index", mediaIndexPath, "--output", mediaIndexPath],
    ["analyze", "audio", "--media-index", mediaIndexPath, "--asset-id", "src-01", "--output", join(projectRoot, "audio-analysis.json")]
  ]) {
    let code;
    const { stderr } = await captureOutput(async () => {
      code = await runCLI(["--project-root", projectRoot, ...step]);
    });
    assert.equal(code, 0, `${step[1]} failed: ${stderr}`);
  }

  const audioPath = join(projectRoot, "audio-analysis.json");
  const mediaIndex = JSON.parse(await readFile(mediaIndexPath, "utf8"));
  const probeSource = mediaIndex.sources.find(s => s.assetId === "src-01");
  assert.ok(probeSource?.sha256, "probe must record source sha256");

  // Editorial create without --genre-id must fail closed.
  {
    const { stderr } = await captureOutput(async () => {
      const code = await runCLI(["--project-root", projectRoot, "editorial", "create",
        "--brief=intake.json", "--claims=claims-register.json",
        "--media-index=media-index.json", "--audio-analysis=audio-analysis.json",
        "--plan-path=editorial-plan.json"]);
      assert.equal(code, 1);
    });
    assert.ok(JSON.parse(stderr.trim()).message.includes("--genre-id"));
  }

  // Editorial create with cross-asset audio must fail closed.
  {
    const audio = JSON.parse(await readFile(audioPath, "utf8"));
    audio.source = { ...audio.source, assetId: "src-99" };
    const tamperedPath = join(projectRoot, "audio-analysis-wrong.json");
    await writeFile(tamperedPath, JSON.stringify(audio, null, 2));
    const { stderr } = await captureOutput(async () => {
      const code = await runCLI(["--project-root", projectRoot, "editorial", "create",
        "--brief=intake.json", "--claims=claims-register.json",
        "--media-index=media-index.json", "--audio-analysis=audio-analysis-wrong.json",
        "--genre-id=commercial/app-saas", "--plan-path=editorial-plan.json"]);
      assert.equal(code, 1);
    });
    assert.ok(JSON.parse(stderr.trim()).message.includes("not present in MediaIndex"), stderr);
  }

  // Editorial create with invalid brief must fail closed (production validator).
  {
    const badBrief = createValidBrief();
    delete badBrief.intakeSchemaVersion;
    await writeFile(join(projectRoot, "intake-bad.json"), JSON.stringify(badBrief, null, 2));
    const { stderr } = await captureOutput(async () => {
      const code = await runCLI(["--project-root", projectRoot, "editorial", "create",
        "--brief=intake-bad.json", "--claims=claims-register.json",
        "--media-index=media-index.json", "--audio-analysis=audio-analysis.json",
        "--genre-id=commercial/app-saas", "--plan-path=editorial-plan.json"]);
      assert.equal(code, 1);
    });
    assert.ok(stderr.includes("schemaVersion"), stderr);
  }

  // Happy path: genre-driven editorial create.
  const planPath = join(projectRoot, "editorial-plan.json");
  {
    let code;
    const { stderr } = await captureOutput(async () => {
      code = await runCLI(["--project-root", projectRoot, "editorial", "create",
        "--brief=intake.json", "--claims=claims-register.json",
        "--media-index=media-index.json", "--audio-analysis=audio-analysis.json",
        "--genre-id=commercial/app-saas", "--plan-path=editorial-plan.json"]);
    });
    assert.equal(code, 0, `editorial create failed: ${stderr}`);
  }
  const plan = JSON.parse(await readFile(planPath, "utf8"));
  assert.equal(plan.projectReference.genreProfileId, "commercial/app-saas");
  assert.equal(plan.genreApplication.genreId, "commercial/app-saas");
  assert.ok(plan.shots.length > 0, "real scenes must yield shots via positional fallback");
  assert.equal(plan.sources[0].sha256, probeSource.sha256, "plan source hash must be the probe hash, never fabricated");
  // Rights are unevaluated for probe sources: plan must NOT claim ready.
  assert.notEqual(plan.status, "ready");
  assert.ok(plan.blockingIssues.some(b => b.code === "RIGHTS_BLOCKED"), "unevaluated rights must block, not pass");

  // Editorial resolve (full cross-validation) + manifest registration.
  {
    let code;
    const { stderr } = await captureOutput(async () => {
      code = await runCLI(["--project-root", projectRoot, "editorial", "resolve",
        "--plan-path=editorial-plan.json",
        "--media-index=media-index.json", "--audio-analysis=audio-analysis.json"]);
    });
    assert.equal(code, 0, `editorial resolve failed: ${stderr}`);
  }
  for (const artifact of ["--artifact=editorial-plan:main", "--artifact=media-index:main", "--artifact=audio-analysis:src-01"]) {
    const { stdout } = await captureOutput(async () => {
      const code = await runCLI(["--project-root", projectRoot, "manifest", "resolve", artifact]);
      assert.equal(code, 0, `${artifact} must resolve`);
    });
    assert.equal(JSON.parse(stdout.trim()).success, true);
  }

  // Genre recommend on the generated plan.
  {
    let code;
    const { stdout, stderr } = await captureOutput(async () => {
      code = await runCLI(["--project-root", projectRoot, "genre", "recommend",
        "--genre-id=commercial/app-saas", "--plan-path=editorial-plan.json"]);
    });
    assert.equal(code, 0, `genre recommend failed: ${stderr}`);
    const result = JSON.parse(stdout.trim());
    assert.equal(result.success, true);
    assert.ok(result.recommendations.narrativeStructure.structureId);
  }

  // Genre resolve against the real brief (matched) and an impossible duration.
  {
    const { stdout } = await captureOutput(async () => {
      const code = await runCLI(["--project-root", projectRoot, "genre", "resolve",
        "--genre-id=commercial/app-saas", "--brief-path", join(projectRoot, "intake.json")]);
      assert.equal(code, 0);
    });
    const result = JSON.parse(stdout.trim());
    assert.equal(result.matched, true);
    assert.equal(result.durationSeconds, 30);
  }
  {
    const { stdout } = await captureOutput(async () => {
      const code = await runCLI(["--project-root", projectRoot, "genre", "resolve",
        "--genre-id=commercial/ugc-tiktok", "--brief-path", join(projectRoot, "intake.json"),
        "--duration-seconds=600"]);
      assert.equal(code, 0);
    });
    const result = JSON.parse(stdout.trim());
    assert.equal(result.matched, false);
    assert.ok(result.validationErrors.length > 0);
  }

  // Unified QA (Phase 5): probe sources carry no rights evaluation, so the
  // real-media production must remain blocked — never ready on unknown rights.
  {
    let code;
    const { stdout, stderr } = await captureOutput(async () => {
      code = await runCLI(["--project-root", projectRoot, "qa", "run",
        "--plan-path=editorial-plan.json", "--media-index=media-index.json",
        "--audio-analysis=audio-analysis.json", "--brief=intake.json",
        "--claims=claims-register.json", "--output=qa-report.json"]);
    });
    assert.equal(code, 1, `qa run must exit 1 when blocked: ${stderr}`);
    const report = JSON.parse(stdout.trim());
    assert.equal(report.qaReportSchemaVersion, "1.1");
    assert.equal(report.readiness, "blocked");
    assert.ok(report.findings.some(f => f.category === "rights" && f.severity === "error"));
    const written = JSON.parse(await readFile(join(projectRoot, "qa-report.json"), "utf8"));
    assert.equal(written.readiness, "blocked");
    assert.equal(written.legacyQA.status, "not-run");
  }
});
