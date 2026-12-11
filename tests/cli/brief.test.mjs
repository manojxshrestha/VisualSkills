import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile, mkdir, readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { main } from "../../scripts/cli/index.mjs";
import { ERROR_CODES } from "../../scripts/cli/utils/errors.mjs";
import { createBrief, loadBrief, validateBrief } from "../../scripts/cli/brief.mjs";

let testDir;
let projectRoot;
let briefPath;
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

function createMinimalBrief(overrides = {}) {
  return {
    intakeSchemaVersion: "1.0",
    status: "complete-with-assumptions",
    project: {
      projectId: "test-project",
      workingMode: "autonomous",
      requestSummary: "Test brief"
    },
    client: {
      identity: null,
      industry: null,
      industryProfileId: null,
      industryProfileResolved: false
    },
    product: {
      name: "Test Product",
      isPlaceholder: false,
      category: "SaaS",
      whatItDoes: "Test description",
      whoItIsFor: "Test audience",
      differentiator: "Test differentiator"
    },
    objective: {
      primary: "Test objective",
      secondary: [],
      funnelStage: "awareness",
      successCriteria: []
    },
    audience: {
      primary: "Test audience",
      secondary: null,
      pains: [],
      objections: []
    },
    message: {
      corePromise: "Test promise",
      supportingPoints: [],
      callToAction: "Sign up",
      toneWords: ["professional"]
    },
    claimCandidates: [],
    production: {
      videoTypeProfileId: null,
      videoTypeProfileResolved: false,
      requestedDurationSeconds: 30,
      durationStated: true,
      durationNotes: null,
      aspects: ["16:9", "9:16"],
      styleHints: ["modern-technology"],
      language: "en",
      captionsRequired: true
    },
    deliverables: [
      {
        aspect: "16:9",
        deliveryProfileId: "social-landscape-1080p",
        deliveryClass: "final",
        verifiedAgainstConfig: false
      },
      {
        aspect: "9:16",
        deliveryProfileId: "social-vertical-1080p",
        deliveryClass: "final",
        verifiedAgainstConfig: false
      }
    ],
    previewProfiles: [],
    brandAssets: {
      logoSupplied: false,
      fontsSupplied: false,
      colourValuesSupplied: false,
      guidelinesSupplied: false,
      notes: null
    },
    suppliedAssets: [],
    audioIntent: {
      candidatePaletteId: "modern-technology",
      paletteVerified: false,
      moodWords: ["clean", "modern"],
      musicWanted: true,
      sfxWanted: true,
      silenceAcceptable: true,
      voiceover: "undecided",
      ttsRequested: false,
      consumerConfigFound: false,
      audioSourcesEmpty: true
    },
    rightsContextDraft: {
      intendedUses: ["commercial-advertising"],
      clientIdentity: "test-client",
      territories: ["US"],
      platforms: ["youtube", "instagram"],
      distributionChannels: ["paid-social"],
      attributionPossible: true,
      attributionPlacement: "end-card",
      productionDate: "2024-01-15",
      firstDistributionDate: "2024-02-01"
    },
    constraints: {
      legalOrRegulatory: [],
      mandatories: [],
      exclusions: [],
      accessibility: []
    },
    references: [],
    assumptions: [],
    openQuestions: [],
    blockingIssues: [],
    conflicts: [],
    ...overrides
  };
}

test.beforeEach(async () => {
  testDir = await mkdtemp(join(tmpdir(), "visualskills-brief-test-"));
  projectRoot = testDir;
  briefPath = join(projectRoot, "intake.json");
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

// 1. CLI Help: brief create --help
test("CLI brief create --help exits 0 and prints help", async () => {
  const { stdout } = await captureOutput(async () => {
    const code = await runCLI(["brief", "create", "--help"]);
    assert.equal(code, 0);
  });
  assert.ok(stdout.includes("visualskills brief create"));
  assert.ok(stdout.includes("--input"));
  assert.ok(stdout.includes("--brief-path"));
});

// 2. CLI Help: brief validate --help
test("CLI brief validate --help exits 0 and prints help", async () => {
  const { stdout } = await captureOutput(async () => {
    const code = await runCLI(["brief", "validate", "--help"]);
    assert.equal(code, 0);
  });
  assert.ok(stdout.includes("visualskills brief validate"));
  assert.ok(stdout.includes("--brief-path"));
});

// 3. CLI Help: claims create --help
test("CLI claims create --help exits 0 and prints help", async () => {
  const { stdout } = await captureOutput(async () => {
    const code = await runCLI(["claims", "create", "--help"]);
    assert.equal(code, 0);
  });
  assert.ok(stdout.includes("visualskills claims create"));
  assert.ok(stdout.includes("--input"));
  assert.ok(stdout.includes("--register-path"));
});

// 4. CLI Help: claims validate --help
test("CLI claims validate --help exits 0 and prints help", async () => {
  const { stdout } = await captureOutput(async () => {
    const code = await runCLI(["claims", "validate", "--help"]);
    assert.equal(code, 0);
  });
  assert.ok(stdout.includes("visualskills claims validate"));
  assert.ok(stdout.includes("--register-path"));
});

// 5. CLI Help: claims resolve --help
test("CLI claims resolve --help exits 0 and prints help", async () => {
  const { stdout } = await captureOutput(async () => {
    const code = await runCLI(["claims", "resolve", "--help"]);
    assert.equal(code, 0);
  });
  assert.ok(stdout.includes("visualskills claims resolve"));
  assert.ok(stdout.includes("--claim-id"));
  assert.ok(stdout.includes("--register-path"));
});

// 6. brief create: missing --input
test("CLI brief create missing --input fails with MISSING_REQUIRED", async () => {
  const { stderr } = await captureOutput(async () => {
    const code = await runCLI(["--project-root", projectRoot, "brief", "create", "--brief-path", briefPath]);
    assert.equal(code, 1);
  });
  const error = JSON.parse(stderr.trim());
  assert.equal(error.code, ERROR_CODES.MISSING_REQUIRED);
  assert.ok(error.message.includes("--input"));
});

// 7. brief create: missing --brief-path
test("CLI brief create missing --brief-path fails with MISSING_REQUIRED", async () => {
  const inputPath = join(projectRoot, "input.json");
  await writeFile(inputPath, JSON.stringify(createMinimalBrief()));
  const { stderr } = await captureOutput(async () => {
    const code = await runCLI(["--project-root", projectRoot, "brief", "create", "--input", inputPath]);
    assert.equal(code, 1);
  });
  const error = JSON.parse(stderr.trim());
  assert.equal(error.code, ERROR_CODES.MISSING_REQUIRED);
  assert.ok(error.message.includes("--brief-path"));
});

// 8. brief create: invalid input file
test("CLI brief create invalid input file fails", async () => {
  const { stderr } = await captureOutput(async () => {
    const code = await runCLI(["--project-root", projectRoot, "brief", "create", "--input", "nonexistent.json", "--brief-path", briefPath]);
    assert.equal(code, 1);
  });
  const error = JSON.parse(stderr.trim());
  assert.equal(error.code, ERROR_CODES.IO_ERROR);
});

// 9. brief create: validates status enum
test("CLI brief create rejects invalid status", async () => {
  const inputPath = join(projectRoot, "input.json");
  const brief = createMinimalBrief({ status: "invalid-status" });
  await writeFile(inputPath, JSON.stringify(brief));
  const { stderr } = await captureOutput(async () => {
    const code = await runCLI(["--project-root", projectRoot, "brief", "create", "--input", inputPath, "--brief-path", briefPath]);
    assert.equal(code, 1);
  });
  const error = JSON.parse(stderr.trim());
  assert.equal(error.code, ERROR_CODES.MANIFEST_INVALID);
  assert.ok(error.message.includes("status"));
});

// 10. brief create: validates workingMode enum
test("CLI brief create rejects invalid workingMode", async () => {
  const inputPath = join(projectRoot, "input.json");
  const brief = createMinimalBrief({ project: { ...createMinimalBrief().project, workingMode: "invalid" } });
  await writeFile(inputPath, JSON.stringify(brief));
  const { stderr } = await captureOutput(async () => {
    const code = await runCLI(["--project-root", projectRoot, "brief", "create", "--input", inputPath, "--brief-path", briefPath]);
    assert.equal(code, 1);
  });
  const error = JSON.parse(stderr.trim());
  assert.equal(error.code, ERROR_CODES.MANIFEST_INVALID);
  assert.ok(error.message.includes("workingMode"));
});

// 11. brief create: validates aspects
test("CLI brief create rejects invalid aspect", async () => {
  const inputPath = join(projectRoot, "input.json");
  const brief = createMinimalBrief({ production: { ...createMinimalBrief().production, aspects: ["invalid:aspect"] } });
  await writeFile(inputPath, JSON.stringify(brief));
  const { stderr } = await captureOutput(async () => {
    const code = await runCLI(["--project-root", projectRoot, "brief", "create", "--input", inputPath, "--brief-path", briefPath]);
    assert.equal(code, 1);
  });
  const error = JSON.parse(stderr.trim());
  assert.equal(error.code, ERROR_CODES.MANIFEST_INVALID);
  assert.ok(error.message.includes("aspect"));
});

// 12. brief create: validates styleHints
test("CLI brief create rejects invalid styleHint", async () => {
  const inputPath = join(projectRoot, "input.json");
  const brief = createMinimalBrief({ production: { ...createMinimalBrief().production, styleHints: ["invalid-style"] } });
  await writeFile(inputPath, JSON.stringify(brief));
  const { stderr } = await captureOutput(async () => {
    const code = await runCLI(["--project-root", projectRoot, "brief", "create", "--input", inputPath, "--brief-path", briefPath]);
    assert.equal(code, 1);
  });
  const error = JSON.parse(stderr.trim());
  assert.equal(error.code, ERROR_CODES.MANIFEST_INVALID);
  assert.ok(error.message.includes("styleHint"));
});

// 13. brief create: validates deliveryProfileId
test("CLI brief create rejects invalid deliveryProfileId", async () => {
  const inputPath = join(projectRoot, "input.json");
  const brief = createMinimalBrief({
    deliverables: [{ aspect: "16:9", deliveryProfileId: "invalid-profile", deliveryClass: "final", verifiedAgainstConfig: false }]
  });
  await writeFile(inputPath, JSON.stringify(brief));
  const { stderr } = await captureOutput(async () => {
    const code = await runCLI(["--project-root", projectRoot, "brief", "create", "--input", inputPath, "--brief-path", briefPath]);
    assert.equal(code, 1);
  });
  const error = JSON.parse(stderr.trim());
  assert.equal(error.code, ERROR_CODES.MANIFEST_INVALID);
  assert.ok(error.message.includes("deliveryProfileId"));
});

// 14. brief create: validates deliveryClass
test("CLI brief create rejects invalid deliveryClass", async () => {
  const inputPath = join(projectRoot, "input.json");
  const brief = createMinimalBrief({
    deliverables: [{ aspect: "16:9", deliveryProfileId: "social-landscape-1080p", deliveryClass: "invalid", verifiedAgainstConfig: false }]
  });
  await writeFile(inputPath, JSON.stringify(brief));
  const { stderr } = await captureOutput(async () => {
    const code = await runCLI(["--project-root", projectRoot, "brief", "create", "--input", inputPath, "--brief-path", briefPath]);
    assert.equal(code, 1);
  });
  const error = JSON.parse(stderr.trim());
  assert.equal(error.code, ERROR_CODES.MANIFEST_INVALID);
  assert.ok(error.message.includes("deliveryClass"));
});

// 15. brief create: validates candidatePaletteId
test("CLI brief create rejects invalid candidatePaletteId", async () => {
  const inputPath = join(projectRoot, "input.json");
  const brief = createMinimalBrief({ audioIntent: { ...createMinimalBrief().audioIntent, candidatePaletteId: "invalid-palette" } });
  await writeFile(inputPath, JSON.stringify(brief));
  const { stderr } = await captureOutput(async () => {
    const code = await runCLI(["--project-root", projectRoot, "brief", "create", "--input", inputPath, "--brief-path", briefPath]);
    assert.equal(code, 1);
  });
  const error = JSON.parse(stderr.trim());
  assert.equal(error.code, ERROR_CODES.MANIFEST_INVALID);
  assert.ok(error.message.includes("candidatePaletteId"));
});

// 16. brief create: validates voiceover
test("CLI brief create rejects invalid voiceover", async () => {
  const inputPath = join(projectRoot, "input.json");
  const brief = createMinimalBrief({ audioIntent: { ...createMinimalBrief().audioIntent, voiceover: "invalid" } });
  await writeFile(inputPath, JSON.stringify(brief));
  const { stderr } = await captureOutput(async () => {
    const code = await runCLI(["--project-root", projectRoot, "brief", "create", "--input", inputPath, "--brief-path", briefPath]);
    assert.equal(code, 1);
  });
  const error = JSON.parse(stderr.trim());
  assert.equal(error.code, ERROR_CODES.MANIFEST_INVALID);
  assert.ok(error.message.includes("voiceover"));
});

// 17. brief create: validates intendedUses
test("CLI brief create rejects invalid intendedUses", async () => {
  const inputPath = join(projectRoot, "input.json");
  const brief = createMinimalBrief({ rightsContextDraft: { ...createMinimalBrief().rightsContextDraft, intendedUses: ["invalid-use"] } });
  await writeFile(inputPath, JSON.stringify(brief));
  const { stderr } = await captureOutput(async () => {
    const code = await runCLI(["--project-root", projectRoot, "brief", "create", "--input", inputPath, "--brief-path", briefPath]);
    assert.equal(code, 1);
  });
  const error = JSON.parse(stderr.trim());
  assert.equal(error.code, ERROR_CODES.MANIFEST_INVALID);
  assert.ok(error.message.includes("intendedUses"));
});

// 18. brief create: validates suppliedAssets kind
test("CLI brief create rejects invalid suppliedAssets kind", async () => {
  const inputPath = join(projectRoot, "input.json");
  const brief = createMinimalBrief({ suppliedAssets: [{ id: "a1", kind: "invalid-kind", description: "", rightsInformation: "none-provided", requesterStatement: null }] });
  await writeFile(inputPath, JSON.stringify(brief));
  const { stderr } = await captureOutput(async () => {
    const code = await runCLI(["--project-root", projectRoot, "brief", "create", "--input", inputPath, "--brief-path", briefPath]);
    assert.equal(code, 1);
  });
  const error = JSON.parse(stderr.trim());
  assert.equal(error.code, ERROR_CODES.MANIFEST_INVALID);
  assert.ok(error.message.includes("kind"));
});

// 19. brief create: validates suppliedAssets rightsInformation
test("CLI brief create rejects invalid suppliedAssets rightsInformation", async () => {
  const inputPath = join(projectRoot, "input.json");
  const brief = createMinimalBrief({ suppliedAssets: [{ id: "a1", kind: "photo", description: "", rightsInformation: "invalid-rights", requesterStatement: null }] });
  await writeFile(inputPath, JSON.stringify(brief));
  const { stderr } = await captureOutput(async () => {
    const code = await runCLI(["--project-root", projectRoot, "brief", "create", "--input", inputPath, "--brief-path", briefPath]);
    assert.equal(code, 1);
  });
  const error = JSON.parse(stderr.trim());
  assert.equal(error.code, ERROR_CODES.MANIFEST_INVALID);
  assert.ok(error.message.includes("rightsInformation"));
});

// 20. brief create: validates references copyFootageOrAssets
test("CLI brief create rejects references with copyFootageOrAssets true", async () => {
  const inputPath = join(projectRoot, "input.json");
  const brief = createMinimalBrief({ references: [{ description: "", principlesToLearn: "", copyFootageOrAssets: true }] });
  await writeFile(inputPath, JSON.stringify(brief));
  const { stderr } = await captureOutput(async () => {
    const code = await runCLI(["--project-root", projectRoot, "brief", "create", "--input", inputPath, "--brief-path", briefPath]);
    assert.equal(code, 1);
  });
  const error = JSON.parse(stderr.trim());
  assert.equal(error.code, ERROR_CODES.MANIFEST_INVALID);
  assert.ok(error.message.includes("copyFootageOrAssets"));
});

// 21. brief create: validates claimCandidates
test("CLI brief create validates claimCandidates structure", async () => {
  const inputPath = join(projectRoot, "input.json");
  const brief = createMinimalBrief({ claimCandidates: [{ id: "claim-001", text: "", source: "", sourceType: "invalid-type", status: "unverified", evidenceSupplied: false, requiredByRequester: false }] });
  await writeFile(inputPath, JSON.stringify(brief));
  const { stderr } = await captureOutput(async () => {
    const code = await runCLI(["--project-root", projectRoot, "brief", "create", "--input", inputPath, "--brief-path", briefPath]);
    assert.equal(code, 1);
  });
  const error = JSON.parse(stderr.trim());
  assert.equal(error.code, ERROR_CODES.MANIFEST_INVALID);
  assert.ok(error.message.includes("sourceType"));
});

// 22. brief create: succeeds with valid input
test("CLI brief create succeeds with valid input", async () => {
  const inputPath = join(projectRoot, "input.json");
  await writeFile(inputPath, JSON.stringify(createMinimalBrief()));
  const { stdout } = await captureOutput(async () => {
    const code = await runCLI(["--project-root", projectRoot, "brief", "create", "--input", inputPath, "--brief-path", briefPath]);
    assert.equal(code, 0);
  });
  const result = JSON.parse(stdout.trim());
  assert.equal(result.success, true);
  assert.equal(result.action, "brief create");
  assert.ok(result.briefPath);
  assert.equal(result.status, "complete-with-assumptions");
  assert.equal(result.projectId, "test-project");
});

// 23. brief create: dry-run does not write
test("CLI brief create --dry-run does not write file", async () => {
  const inputPath = join(projectRoot, "input.json");
  await writeFile(inputPath, JSON.stringify(createMinimalBrief()));
  const { stdout } = await captureOutput(async () => {
    const code = await runCLI(["--project-root", projectRoot, "brief", "create", "--input", inputPath, "--brief-path", briefPath, "--dry-run"]);
    assert.equal(code, 0);
  });
  const result = JSON.parse(stdout.trim());
  assert.equal(result.dryRun, true);
  const exists = await readFile(briefPath, "utf8").then(() => true).catch(() => false);
  assert.equal(exists, false);
});

// 24. brief create: path containment validation
test("CLI brief create fails with MANIFEST_OUTSIDE_PROJECT_ROOT for brief outside project root", async () => {
  const inputPath = join(projectRoot, "input.json");
  await writeFile(inputPath, JSON.stringify(createMinimalBrief()));
  const outsideBrief = join(tmpdir(), "outside-brief.json");
  const { stderr } = await captureOutput(async () => {
    const code = await runCLI(["--project-root", projectRoot, "brief", "create", "--input", inputPath, "--brief-path", outsideBrief]);
    assert.equal(code, 1);
  });
  const error = JSON.parse(stderr.trim());
  assert.equal(error.code, ERROR_CODES.MANIFEST_OUTSIDE_PROJECT_ROOT);
});

// 25. brief validate: missing --brief-path
test("CLI brief validate missing --brief-path fails with MISSING_REQUIRED", async () => {
  const { stderr } = await captureOutput(async () => {
    const code = await runCLI(["--project-root", projectRoot, "brief", "validate"]);
    assert.equal(code, 1);
  });
  const error = JSON.parse(stderr.trim());
  assert.equal(error.code, ERROR_CODES.MISSING_REQUIRED);
  assert.ok(error.message.includes("--brief-path"));
});

// 26. brief validate: validates existing brief
test("CLI brief validate validates existing brief", async () => {
  // First create a brief
  const inputPath = join(projectRoot, "input.json");
  await writeFile(inputPath, JSON.stringify(createMinimalBrief()));
  await runCLI(["--project-root", projectRoot, "brief", "create", "--input", inputPath, "--brief-path", briefPath]);

  const { stdout } = await captureOutput(async () => {
    const code = await runCLI(["--project-root", projectRoot, "brief", "validate", "--brief-path", briefPath]);
    assert.equal(code, 0);
  });
  const result = JSON.parse(stdout.trim());
  assert.equal(result.success, true);
  assert.equal(result.action, "brief validate");
  assert.equal(result.status, "complete-with-assumptions");
  assert.equal(result.claimCandidatesCount, 0);
  assert.equal(result.deliverablesCount, 2);
});

// 27. brief validate: fails for invalid brief
test("CLI brief validate fails for invalid brief", async () => {
  const invalidBrief = createMinimalBrief({ status: "invalid" });
  await writeFile(briefPath, JSON.stringify(invalidBrief));
  const { stderr } = await captureOutput(async () => {
    const code = await runCLI(["--project-root", projectRoot, "brief", "validate", "--brief-path", briefPath]);
    assert.equal(code, 1);
  });
  const error = JSON.parse(stderr.trim());
  assert.equal(error.code, ERROR_CODES.MANIFEST_INVALID);
});

// Unit tests for brief.mjs functions

// 28. createBrief: creates valid brief
test("createBrief creates valid brief file", async () => {
  const brief = await createBrief(createMinimalBrief(), briefPath, false);
  assert.equal(brief.intakeSchemaVersion, "1.0");
  assert.equal(brief.status, "complete-with-assumptions");
  assert.equal(brief.project.projectId, "test-project");
  const fileContent = await readFile(briefPath, "utf8");
  assert.deepEqual(JSON.parse(fileContent), brief);
});

// 29. createBrief: dry-run does not write
test("createBrief dry-run does not write file", async () => {
  await createBrief(createMinimalBrief(), briefPath, true);
  const exists = await readFile(briefPath, "utf8").then(() => true).catch(() => false);
  assert.equal(exists, false);
});

// 30. loadBrief: loads and validates existing brief
test("loadBrief loads and validates existing brief", async () => {
  await createBrief(createMinimalBrief(), briefPath, false);
  const brief = await loadBrief(briefPath);
  assert.equal(brief.intakeSchemaVersion, "1.0");
  assert.equal(brief.project.projectId, "test-project");
});

// 31. loadBrief: fails for invalid schema version
test("loadBrief fails for invalid schema version", async () => {
  const invalidBrief = { ...createMinimalBrief(), intakeSchemaVersion: "2.0" };
  await writeFile(briefPath, JSON.stringify(invalidBrief));
  try {
    await loadBrief(briefPath);
    assert.fail("Should have thrown");
  } catch (e) {
    assert.equal(e.code, ERROR_CODES.MANIFEST_INVALID);
  }
});

// 32. loadBrief: fails for missing required fields
test("loadBrief fails for missing required fields", async () => {
  const invalidBrief = { ...createMinimalBrief() };
  delete invalidBrief.project;
  await writeFile(briefPath, JSON.stringify(invalidBrief));
  try {
    await loadBrief(briefPath);
    assert.fail("Should have thrown");
  } catch (e) {
    assert.equal(e.code, ERROR_CODES.MANIFEST_INVALID);
  }
});

// 33. validateBrief: validates correct brief
test("validateBrief returns validated brief for correct input", async () => {
  const brief = validateBrief(createMinimalBrief(), briefPath);
  assert.equal(brief.intakeSchemaVersion, "1.0");
  assert.equal(brief.status, "complete-with-assumptions");
});

// 34. validateBrief: rejects invalid enum values
test("validateBrief rejects invalid enum values", async () => {
  const brief = createMinimalBrief({ status: "invalid" });
  try {
    validateBrief(brief, briefPath);
    assert.fail("Should have thrown");
  } catch (e) {
    assert.equal(e.code, ERROR_CODES.MANIFEST_INVALID);
  }
});

// 35. Deterministic output: identical inputs produce identical briefs
test("brief create produces deterministic output for identical inputs", async () => {
  const inputPath = join(projectRoot, "input.json");
  await writeFile(inputPath, JSON.stringify(createMinimalBrief()));

  // First run
  const briefPath1 = join(projectRoot, "intake1.json");
  const { stdout: stdout1 } = await captureOutput(async () => {
    await runCLI(["--project-root", projectRoot, "brief", "create", "--input", inputPath, "--brief-path", briefPath1]);
  });
  const result1 = JSON.parse(stdout1.trim());

  // Second run
  const briefPath2 = join(projectRoot, "intake2.json");
  const { stdout: stdout2 } = await captureOutput(async () => {
    await runCLI(["--project-root", projectRoot, "brief", "create", "--input", inputPath, "--brief-path", briefPath2]);
  });
  const result2 = JSON.parse(stdout2.trim());

  // Compare excluding timestamps
  const brief1 = JSON.parse(await readFile(briefPath1, "utf8"));
  const brief2 = JSON.parse(await readFile(briefPath2, "utf8"));
  assert.deepEqual(brief1, brief2);
});