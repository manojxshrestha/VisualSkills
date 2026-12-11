import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile, mkdir, readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { main } from "../../scripts/cli/index.mjs";
import { ERROR_CODES } from "../../scripts/cli/utils/errors.mjs";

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

test.beforeEach(async () => {
  testDir = await mkdtemp(join(tmpdir(), "visualskills-genre-test-"));
  projectRoot = testDir;
  manifestPath = join(projectRoot, "production-manifest.json");
  configPath = join(projectRoot, "visualskills.config.json");
  config = {
    schemaVersion: "1.0",
    projectId: "test-project",
    seed: "test-seed",
    visualskillsDir: "./VisualSkills",
    catalogDir: "./vs/catalog",
    publicAssetsDir: "./public/vs-assets",
    deliveryProfile: null,
    audioSources: [],
  };
  await writeFile(configPath, JSON.stringify(config, null, 2));
});

test.afterEach(async () => {
  await rm(testDir, { recursive: true, force: true });
});


// Production-shaped IntakeBrief 1.0 fixture (passes validateBrief).
function createValidBrief(overrides = {}) {
  return {
    intakeSchemaVersion: "1.0",
    status: "complete-with-assumptions",
    project: { projectId: "test-project", workingMode: "autonomous", requestSummary: "Test SaaS commercial" },
    client: { identity: null, industry: null, industryProfileId: null, industryProfileResolved: false },
    product: { name: "Test SaaS", isPlaceholder: false, category: "B2B SaaS", whatItDoes: "Workflow software", whoItIsFor: "Developers", differentiator: "Fast" },
    objective: { primary: "Drive signups", secondary: [], funnelStage: "awareness", successCriteria: [] },
    audience: { primary: "Developers", secondary: null, pains: [], objections: [] },
    message: { corePromise: "Fast reliable workflow", supportingPoints: [], callToAction: "Sign up", toneWords: ["professional"] },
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
    references: [], assumptions: [], openQuestions: [], blockingIssues: [], conflicts: [],
    ...overrides
  };
}

// Structurally VALID EditorialPlan fixture (passes validateEditorialPlan).
function createValidPlan() {
  return {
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
    shots: [{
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
      motionGraphics: [{ kind: "title-card", intent: "opening-title", identity: "ui-clean:title-card" }],
      effects: [],
      colorDirection: { intent: "brand-palette", lutCategory: "tech-clean" },
      dialogueRef: null,
      rationale: "Hook shot",
      confidence: 0.9,
      unresolved: []
    }],
    rejections: [],
    continuity: [],
    coverageChecks: {
      recordRangesContiguous: true, recordCoversTotal: true, allSourceRangesInBounds: true,
      allAnchorsResolve: true, noIneligibleSource: true, rejectionsJustified: true
    },
    assumptions: [], openQuestions: [], blockingIssues: [], conflicts: []
  };
}

// 1. genre --help
test("CLI genre --help exits 0 and prints help", async () => {
  const { stdout } = await captureOutput(async () => {
    const code = await runCLI(["genre", "--help"]);
    assert.equal(code, 0);
  });
  assert.ok(stdout.includes("visualskills genre"));
  assert.ok(stdout.includes("list"));
  assert.ok(stdout.includes("show"));
  assert.ok(stdout.includes("validate"));
  assert.ok(stdout.includes("resolve"));
  assert.ok(stdout.includes("recommend"));
});

// 2. genre list: basic
test("CLI genre list exits 0 and prints genres", async () => {
  const { stdout } = await captureOutput(async () => {
    const code = await runCLI(["--project-root", projectRoot, "genre", "list"]);
    assert.equal(code, 0);
  });
  const result = JSON.parse(stdout.trim());
  assert.equal(result.success, true);
  assert.equal(result.action, "genre list");
  assert.equal(result.count, 35);
  assert.ok(result.genres.some(g => g.id === "commercial/product-commercial"));
  assert.ok(result.genres.some(g => g.id === "commercial/food-beverage"));
  assert.ok(result.genres.some(g => g.id === "social/short-form-vertical"));
  assert.ok(result.genres.some(g => g.id === "commercial/app-saas"));
  assert.ok(result.genres.some(g => g.id === "trailer/movie-game-book"));
  assert.ok(result.genres.some(g => g.id === "education/explainer-2d3d"));
  assert.ok(result.genres.some(g => g.phase === 4));
  assert.ok(result.genres.some(g => g.phase === 8));
});

// 3. genre list: --phase filter
test("CLI genre list --phase 4 filters to Phase 4 only", async () => {
  const { stdout } = await captureOutput(async () => {
    const code = await runCLI(["--project-root", projectRoot, "genre", "list", "--phase", "4"]);
    assert.equal(code, 0);
  });
  const result = JSON.parse(stdout.trim());
  assert.equal(result.success, true);
  assert.equal(result.action, "genre list");
  assert.equal(result.count, 5);
  assert.ok(result.genres.every(g => g.phase === 4));
  assert.ok(!result.genres.some(g => g.phase === 8));
});

// 4. genre list: --category filter
test("CLI genre list --category commercial filters to commercial", async () => {
  const { stdout } = await captureOutput(async () => {
    const code = await runCLI(["--project-root", projectRoot, "genre", "list", "--category", "commercial"]);
    assert.equal(code, 0);
  });
  assert.ok(stdout.includes("commercial/"));
  assert.ok(!stdout.includes("social/"));
  assert.ok(!stdout.includes("trailer/"));
  assert.ok(!stdout.includes("education/"));
  assert.ok(!stdout.includes("documentary/"));
});

// 5. genre list: JSON output (default)
test("CLI genre list outputs valid JSON by default", async () => {
  const { stdout } = await captureOutput(async () => {
    const code = await runCLI(["--project-root", projectRoot, "genre", "list"]);
    assert.equal(code, 0);
  });
  const result = JSON.parse(stdout.trim());
  assert.equal(result.success, true);
  assert.equal(result.action, "genre list");
  assert.equal(result.count, 35);
  assert.ok(Array.isArray(result.genres));
  assert.ok(result.genres.length === 35);
  assert.ok(result.genres[0].id);
  assert.ok(result.genres[0].displayName);
  assert.ok(result.genres[0].categoryId);
  assert.ok(result.genres[0].phase);
});

// 6. genre show: basic
test("CLI genre show displays genre details", async () => {
  const { stdout } = await captureOutput(async () => {
    const code = await runCLI(["--project-root", projectRoot, "genre", "show", "--genre-id", "commercial/product-commercial"]);
    assert.equal(code, 0);
  });
  const result = JSON.parse(stdout.trim());
  assert.equal(result.success, true);
  assert.equal(result.action, "genre show");
  assert.ok(result.profile.toneValues);
  assert.ok(result.profile.narrativeStructures);
  assert.ok(result.profile.techniquePreferences);
});

// 7. genre show: JSON output (default)
test("CLI genre show outputs valid JSON by default", async () => {
  const { stdout } = await captureOutput(async () => {
    const code = await runCLI(["--project-root", projectRoot, "genre", "show", "--genre-id", "commercial/product-commercial"]);
    assert.equal(code, 0);
  });
  const result = JSON.parse(stdout.trim());
  assert.equal(result.success, true);
  assert.equal(result.action, "genre show");
  assert.ok(result.genreId);
  assert.ok(result.profile);
  assert.ok(result.profile.toneValues);
  assert.ok(result.profile.narrativeStructures);
  assert.ok(result.profile.techniquePreferences);
});

// 8. genre show: missing genre fails
test("CLI genre show fails with GENRE_NOT_FOUND for missing genre", async () => {
  const { stderr } = await captureOutput(async () => {
    const code = await runCLI(["--project-root", projectRoot, "genre", "show", "--genre-id", "commercial/nonexistent"]);
    assert.equal(code, 1);
  });
  const error = JSON.parse(stderr.trim());
  assert.equal(error.code, "GENRE_NOT_FOUND");
});

// 9. genre validate: all profiles valid
test("CLI genre validate passes for all profiles", async () => {
  const { stdout } = await captureOutput(async () => {
    const code = await runCLI(["--project-root", projectRoot, "genre", "validate"]);
    assert.equal(code, 0);
  });
  const result = JSON.parse(stdout.trim());
  assert.equal(result.success, true);
  assert.equal(result.valid, true);
  assert.equal(result.summary.total, 35);
  assert.equal(result.summary.valid, 35);
});

// 10. genre validate: JSON output (default)
test("CLI genre validate outputs valid JSON by default", async () => {
  const { stdout } = await captureOutput(async () => {
    const code = await runCLI(["--project-root", projectRoot, "genre", "validate"]);
    assert.equal(code, 0);
  });
  const result = JSON.parse(stdout.trim());
  assert.equal(result.success, true);
  assert.equal(result.valid, true);
  assert.ok(result.summary.total >= 35);
  assert.ok(Array.isArray(result.results));
});

// 11. genre resolve: requires --genre-id
test("CLI genre resolve requires --genre-id", async () => {
  const { stderr } = await captureOutput(async () => {
    const code = await runCLI(["--project-root", projectRoot, "genre", "resolve"]);
    assert.equal(code, 1);
  });
  const error = JSON.parse(stderr.trim());
  assert.equal(error.code, ERROR_CODES.MISSING_REQUIRED);
  assert.ok(error.message.includes("--genre-id"));
});

// 12. genre resolve: resolves genre from brief
test("CLI genre resolve validates genre against brief", async () => {
  const briefPath = join(projectRoot, "intake.json");
  const brief = createValidBrief();
  await writeFile(briefPath, JSON.stringify(brief, null, 2));

  const { stdout } = await captureOutput(async () => {
    const code = await runCLI(["--project-root", projectRoot, "genre", "resolve", "--genre-id", "commercial/app-saas", "--brief-path", briefPath]);
    assert.equal(code, 0);
  });
  const result = JSON.parse(stdout.trim());
  assert.equal(result.success, true);
  assert.equal(result.action, "genre resolve");
  assert.equal(result.genreId, "commercial/app-saas");
  assert.equal(result.matched, true);
  assert.equal(result.durationSeconds, 30);
  assert.equal(result.aspect, "16:9");
  assert.ok(Array.isArray(result.validationErrors));
  assert.ok(Array.isArray(result.warnings));
});

// 13. genre resolve: JSON output (default)
test("CLI genre resolve outputs valid JSON by default", async () => {
  const briefPath = join(projectRoot, "intake.json");
  const brief = createValidBrief();
  await writeFile(briefPath, JSON.stringify(brief, null, 2));

  const { stdout } = await captureOutput(async () => {
    const code = await runCLI(["--project-root", projectRoot, "genre", "resolve", "--genre-id", "commercial/app-saas", "--brief-path", briefPath]);
    assert.equal(code, 0);
  });
  const result = JSON.parse(stdout.trim());
  assert.equal(result.success, true);
  assert.equal(result.action, "genre resolve");
  assert.ok(result.genreId);
  assert.ok(typeof result.matched === "boolean");
  assert.ok(Array.isArray(result.validationErrors));
  assert.ok(Array.isArray(result.warnings));
});

// 14. genre recommend: requires --genre-id
test("CLI genre recommend requires --genre-id", async () => {
  const { stderr } = await captureOutput(async () => {
    const code = await runCLI(["--project-root", projectRoot, "genre", "recommend"]);
    assert.equal(code, 1);
  });
  const error = JSON.parse(stderr.trim());
  assert.equal(error.code, ERROR_CODES.MISSING_REQUIRED);
  assert.ok(error.message.includes("--genre-id"));
});

// 15. genre recommend: produces recommendations
test("CLI genre recommend produces genre-specific recommendations", async () => {
  const planPath = join(projectRoot, "editorial-plan.json");
  const plan = createValidPlan();
  await writeFile(planPath, JSON.stringify(plan, null, 2));

  const { stdout } = await captureOutput(async () => {
    const code = await runCLI(["--project-root", projectRoot, "genre", "recommend", "--plan-path", planPath, "--genre-id", "commercial/app-saas"]);
    assert.equal(code, 0);
  });
  const result = JSON.parse(stdout.trim());
  assert.equal(result.success, true);
  assert.equal(result.action, "genre recommend");
  assert.ok(result.recommendations);
  assert.ok(result.recommendations.narrativeStructure);
  assert.ok(result.recommendations.pacing);
  assert.ok(result.recommendations.shots);
});

// 16. genre recommend: JSON output (default)
test("CLI genre recommend outputs valid JSON by default", async () => {
  const planPath = join(projectRoot, "editorial-plan.json");
  const plan = createValidPlan();
  await writeFile(planPath, JSON.stringify(plan, null, 2));

  const { stdout } = await captureOutput(async () => {
    const code = await runCLI(["--project-root", projectRoot, "genre", "recommend", "--plan-path", planPath, "--genre-id", "commercial/app-saas"]);
    assert.equal(code, 0);
  });
  const result = JSON.parse(stdout.trim());
  assert.equal(result.success, true);
  assert.equal(result.action, "genre recommend");
  assert.ok(result.genreId);
  assert.ok(result.recommendations);
});

// 17. Total genre count is 35
test("Total genre profiles count is 35", async () => {
  const { stdout } = await captureOutput(async () => {
    const code = await runCLI(["--project-root", projectRoot, "genre", "list"]);
    assert.equal(code, 0);
  });
  const result = JSON.parse(stdout.trim());
  assert.equal(result.count, 35);
  assert.equal(result.genres.length, 35);
});

// 18. Phase 4 genres count is 5
test("Phase 4 genre count is 5", async () => {
  const { stdout } = await captureOutput(async () => {
    const code = await runCLI(["--project-root", projectRoot, "genre", "list", "--phase", "4"]);
    assert.equal(code, 0);
  });
  const result = JSON.parse(stdout.trim());
  assert.equal(result.count, 5);
  assert.equal(result.genres.length, 5);
  assert.ok(result.genres.every(g => g.phase === 4));
});

// 19. Phase 8 genres count is 30
test("Phase 8 genre count is 30", async () => {
  const { stdout } = await captureOutput(async () => {
    const code = await runCLI(["--project-root", projectRoot, "genre", "list", "--phase", "8"]);
    assert.equal(code, 0);
  });
  const result = JSON.parse(stdout.trim());
  assert.equal(result.count, 30);
  assert.equal(result.genres.length, 30);
  assert.ok(result.genres.every(g => g.phase === 8));
});

// 20. All 6 categories represented
test("All 6 categories have at least one genre", async () => {
  const { stdout } = await captureOutput(async () => {
    const code = await runCLI(["--project-root", projectRoot, "genre", "list"]);
    assert.equal(code, 0);
  });
  const result = JSON.parse(stdout.trim());
  const categories = new Set(result.genres.map(g => g.categoryId));
  assert.ok(categories.has("commercial"));
  assert.ok(categories.has("corporate"));
  assert.ok(categories.has("trailer"));
  assert.ok(categories.has("social"));
  assert.ok(categories.has("education"));
  assert.ok(categories.has("film"));
});

// 21. All profiles have required 38 fields
test("All profiles have all 38 required schema fields", async () => {
  const { stdout } = await captureOutput(async () => {
    const code = await runCLI(["--project-root", projectRoot, "genre", "show", "--genre-id", "commercial/product-commercial"]);
    assert.equal(code, 0);
  });
  const result = JSON.parse(stdout.trim());
  const profile = result.profile;
  const requiredFields = [
    "schemaVersion", "genreId", "displayName", "categoryId", "phase",
    "toneValues", "visualLanguage", "audienceExpectations", "platformNorms",
    "narrativeStructures", "scenePurposeValues", "hookTypes", "ctaStyles",
    "visualStyles", "shotTypes", "coverageRules", "sequencingConstraints",
    "transitionStyle", "averageSceneSeconds", "maximumSceneSeconds",
    "cutDensityRange", "rhythmProfile", "musicRole", "energyCurveShape",
    "sfxDensity", "silenceWindows", "duckingRules", "motionIdentityRef",
    "kineticTypographyRules", "titleStyle", "lowerThirdStyle",
    "colorContinuity", "requiredSourceAssets", "deliveryAspects",
    "platformOverrides", "genreSpecificQA", "techniquePreferences",
    "hardwareConstraints"
  ];
  for (const field of requiredFields) {
    assert.ok(field in profile, `Missing field: ${field}`);
  }
});

// 22. Technique preferences cover all 22 VALID_TECHNIQUES
test("Technique preferences cover all 22 editorial techniques", async () => {
  const { stdout } = await captureOutput(async () => {
    const code = await runCLI(["--project-root", projectRoot, "genre", "show", "--genre-id", "commercial/product-commercial"]);
    assert.equal(code, 0);
  });
  const result = JSON.parse(stdout.trim());
  const profile = result.profile;
  const validTechniques = [
    "straight-cut", "match-cut", "jump-cut", "j-cut", "l-cut",
    "cross-cutting", "parallel-editing", "montage", "rhythmic-editing",
    "continuity-editing", "reaction-shot", "establishing-shot",
    "shot-reverse-shot", "callback", "suspense-tension", "cold-open",
    "hook-payoff", "speed-ramp", "beat-synced-montage", "emotional-pause",
    "strategic-silence", "multicam-edit"
  ];
  for (const tech of validTechniques) {
    assert.ok(tech in profile.techniquePreferences, `Missing technique: ${tech}`);
    assert.ok(["required", "preferred", "neutral", "avoid"].includes(profile.techniquePreferences[tech].preference));
    assert.ok(Array.isArray(profile.techniquePreferences[tech].useWhen));
    assert.ok(Array.isArray(profile.techniquePreferences[tech].avoidWhen));
  }
});

// 23. Deterministic output for genre list
test("CLI genre list produces deterministic output", async () => {
  const { stdout: stdout1 } = await captureOutput(async () => {
    await runCLI(["--project-root", projectRoot, "genre", "list"]);
  });
  const { stdout: stdout2 } = await captureOutput(async () => {
    await runCLI(["--project-root", projectRoot, "genre", "list"]);
  });
  assert.equal(stdout1.trim(), stdout2.trim());
});

// 24. genre subcommand without action fails
test("CLI genre without subcommand fails with MISSING_REQUIRED", async () => {
  const { stderr } = await captureOutput(async () => {
    const code = await runCLI(["--project-root", projectRoot, "genre"]);
    assert.equal(code, 1);
  });
  const error = JSON.parse(stderr.trim());
  assert.equal(error.code, ERROR_CODES.MISSING_REQUIRED);
  assert.ok(error.message.includes("subcommand"));
});

// 25. Unknown genre subcommand fails
test("CLI genre unknown action fails with INVALID_SUBCOMMAND", async () => {
  const { stderr } = await captureOutput(async () => {
    const code = await runCLI(["--project-root", projectRoot, "genre", "unknown"]);
    assert.equal(code, 1);
  });
  const error = JSON.parse(stderr.trim());
  assert.equal(error.code, ERROR_CODES.INVALID_SUBCOMMAND);
});