import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile, readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { main } from "../../scripts/cli/index.mjs";
import { ERROR_CODES } from "../../scripts/cli/utils/errors.mjs";
import { createClaimsRegister, loadClaimsRegister, validateClaimsRegister } from "../../scripts/cli/claims.mjs";

let testDir;
let projectRoot;
let registerPath;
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

function createMinimalClaimsRegister(overrides = {}) {
  return {
    claimsRegisterSchemaVersion: "1.0",
    status: "complete",
    intakeReference: {
      claimCandidatesReceived: 2,
      claimsAfterDecomposition: 3
    },
    claims: [
      {
        id: "claim-001",
        text: "Saves teams 10 hours per week",
        impliedNotStated: false,
        category: "functional",
        requiredByRequester: true,
        evidenceType: "direct-observation",
        status: "verified",
        usableOnScreen: true,
        approvedWording: "Saves teams up to 10 hours per week",
        requiredQualifier: null,
        whatWouldVerifyIt: null,
        provenance: "direct-observation",
        evidenceSummary: "Verified via product testing",
        tagging: ["time-saving", "efficiency"]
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
    refusedClaims: [
      {
        id: "refused-001",
        text: "Industry-leading performance",
        reason: "Superlative claim without independent verification",
        requiredByRequester: false,
        actionToUnblock: "Provide independent benchmark study"
      }
    ],
    evidenceRequested: [
      {
        forClaimIds: ["claim-002"],
        document: "Independent benchmark study",
        whyNeeded: "Required to verify superlative claim",
        blocking: true
      }
    ],
    corePromiseAssessment: {
      verdict: "supported",
      supportedBy: ["claim-001"],
      gaps: [],
      contradictions: []
    },
    regulatedClaims: [],
    assumptions: [
      {
        assumption: "Product saves average 10 hours per week",
        basis: "Internal testing with 50 teams",
        riskIfWrong: "Overstatement of efficiency gains"
      }
    ],
    openQuestions: [
      {
        question: "What is the exact time saved for enterprise customers?",
        blocking: false,
        whyItMatters: "Affects claim wording for enterprise segment"
      }
    ],
    blockingIssues: [],
    conflicts: [],
    ...overrides
  };
}

test.beforeEach(async () => {
  testDir = await mkdtemp(join(tmpdir(), "visualskills-claims-test-"));
  projectRoot = testDir;
  registerPath = join(projectRoot, "claims-register.json");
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

// 1. CLI Help: claims create --help
test("CLI claims create --help exits 0 and prints help", async () => {
  const { stdout } = await captureOutput(async () => {
    const code = await runCLI(["claims", "create", "--help"]);
    assert.equal(code, 0);
  });
  assert.ok(stdout.includes("visualskills claims create"));
  assert.ok(stdout.includes("--input"));
  assert.ok(stdout.includes("--register-path"));
});

// 2. CLI Help: claims validate --help
test("CLI claims validate --help exits 0 and prints help", async () => {
  const { stdout } = await captureOutput(async () => {
    const code = await runCLI(["claims", "validate", "--help"]);
    assert.equal(code, 0);
  });
  assert.ok(stdout.includes("visualskills claims validate"));
  assert.ok(stdout.includes("--register-path"));
});

// 3. CLI Help: claims resolve --help
test("CLI claims resolve --help exits 0 and prints help", async () => {
  const { stdout } = await captureOutput(async () => {
    const code = await runCLI(["claims", "resolve", "--help"]);
    assert.equal(code, 0);
  });
  assert.ok(stdout.includes("visualskills claims resolve"));
  assert.ok(stdout.includes("--claim-id"));
  assert.ok(stdout.includes("--register-path"));
});

// 4. claims create: missing --input
test("CLI claims create missing --input fails with MISSING_REQUIRED", async () => {
  const { stderr } = await captureOutput(async () => {
    const code = await runCLI(["--project-root", projectRoot, "claims", "create", "--register-path", registerPath]);
    assert.equal(code, 1);
  });
  const error = JSON.parse(stderr.trim());
  assert.equal(error.code, ERROR_CODES.MISSING_REQUIRED);
  assert.ok(error.message.includes("--input"));
});

// 5. claims create: missing --register-path
test("CLI claims create missing --register-path fails with MISSING_REQUIRED", async () => {
  const inputPath = join(projectRoot, "input.json");
  await writeFile(inputPath, JSON.stringify(createMinimalClaimsRegister()));
  const { stderr } = await captureOutput(async () => {
    const code = await runCLI(["--project-root", projectRoot, "claims", "create", "--input", inputPath]);
    assert.equal(code, 1);
  });
  const error = JSON.parse(stderr.trim());
  assert.equal(error.code, ERROR_CODES.MISSING_REQUIRED);
  assert.ok(error.message.includes("--register-path"));
});

// 6. claims create: invalid input file
test("CLI claims create invalid input file fails", async () => {
  const { stderr } = await captureOutput(async () => {
    const code = await runCLI(["--project-root", projectRoot, "claims", "create", "--input", "nonexistent.json", "--register-path", registerPath]);
    assert.equal(code, 1);
  });
  const error = JSON.parse(stderr.trim());
  assert.equal(error.code, ERROR_CODES.IO_ERROR);
});

// 7. claims create: validates status enum
test("CLI claims create rejects invalid status", async () => {
  const inputPath = join(projectRoot, "input.json");
  const register = createMinimalClaimsRegister({ status: "invalid-status" });
  await writeFile(inputPath, JSON.stringify(register));
  const { stderr } = await captureOutput(async () => {
    const code = await runCLI(["--project-root", projectRoot, "claims", "create", "--input", inputPath, "--register-path", registerPath]);
    assert.equal(code, 1);
  });
  const error = JSON.parse(stderr.trim());
  assert.equal(error.code, ERROR_CODES.MANIFEST_INVALID);
  assert.ok(error.message.includes("status"));
});

// 8. claims create: validates category
test("CLI claims create rejects invalid category", async () => {
  const inputPath = join(projectRoot, "input.json");
  const register = createMinimalClaimsRegister({
    claims: [{ ...createMinimalClaimsRegister().claims[0], category: "invalid-category" }]
  });
  await writeFile(inputPath, JSON.stringify(register));
  const { stderr } = await captureOutput(async () => {
    const code = await runCLI(["--project-root", projectRoot, "claims", "create", "--input", inputPath, "--register-path", registerPath]);
    assert.equal(code, 1);
  });
  const error = JSON.parse(stderr.trim());
  assert.equal(error.code, ERROR_CODES.MANIFEST_INVALID);
  assert.ok(error.message.includes("category"));
});

// 9. claims create: validates evidenceType
test("CLI claims create rejects invalid evidenceType", async () => {
  const inputPath = join(projectRoot, "input.json");
  const register = createMinimalClaimsRegister({
    claims: [{ ...createMinimalClaimsRegister().claims[0], evidenceType: "invalid-type" }]
  });
  await writeFile(inputPath, JSON.stringify(register));
  const { stderr } = await captureOutput(async () => {
    const code = await runCLI(["--project-root", projectRoot, "claims", "create", "--input", inputPath, "--register-path", registerPath]);
    assert.equal(code, 1);
  });
  const error = JSON.parse(stderr.trim());
  assert.equal(error.code, ERROR_CODES.MANIFEST_INVALID);
  assert.ok(error.message.includes("evidenceType"));
});

// 10. claims create: validates verification status
test("CLI claims create rejects invalid verification status", async () => {
  const inputPath = join(projectRoot, "input.json");
  const register = createMinimalClaimsRegister({
    claims: [{ ...createMinimalClaimsRegister().claims[0], status: "invalid-status" }]
  });
  await writeFile(inputPath, JSON.stringify(register));
  const { stderr } = await captureOutput(async () => {
    const code = await runCLI(["--project-root", projectRoot, "claims", "create", "--input", inputPath, "--register-path", registerPath]);
    assert.equal(code, 1);
  });
  const error = JSON.parse(stderr.trim());
  assert.equal(error.code, ERROR_CODES.MANIFEST_INVALID);
  assert.ok(error.message.includes("status"));
});

// 11. claims create: validates approvedWording when usableOnScreen true
test("CLI claims create rejects missing approvedWording for usableOnScreen claim", async () => {
  const inputPath = join(projectRoot, "input.json");
  const register = createMinimalClaimsRegister({
    claims: [{ ...createMinimalClaimsRegister().claims[0], approvedWording: null, usableOnScreen: true }]
  });
  await writeFile(inputPath, JSON.stringify(register));
  const { stderr } = await captureOutput(async () => {
    const code = await runCLI(["--project-root", projectRoot, "claims", "create", "--input", inputPath, "--register-path", registerPath]);
    assert.equal(code, 1);
  });
  const error = JSON.parse(stderr.trim());
  assert.equal(error.code, ERROR_CODES.MANIFEST_INVALID);
  assert.ok(error.message.includes("approvedWording"));
});

// 12. claims create: validates approvedWording null when usableOnScreen false
test("CLI claims create rejects non-null approvedWording for non-usableOnScreen claim", async () => {
  const inputPath = join(projectRoot, "input.json");
  const register = createMinimalClaimsRegister({
    claims: [{ ...createMinimalClaimsRegister().claims[1], approvedWording: "Some wording", usableOnScreen: false }]
  });
  await writeFile(inputPath, JSON.stringify(register));
  const { stderr } = await captureOutput(async () => {
    const code = await runCLI(["--project-root", projectRoot, "claims", "create", "--input", inputPath, "--register-path", registerPath]);
    assert.equal(code, 1);
  });
  const error = JSON.parse(stderr.trim());
  assert.equal(error.code, ERROR_CODES.MANIFEST_INVALID);
  assert.ok(error.message.includes("approvedWording"));
});

// 13. claims create: validates requiredQualifier for verified-with-qualifier
test("CLI claims create rejects missing requiredQualifier for verified-with-qualifier", async () => {
  const inputPath = join(projectRoot, "input.json");
  const register = createMinimalClaimsRegister({
    claims: [{ ...createMinimalClaimsRegister().claims[0], status: "verified-with-qualifier", requiredQualifier: null }]
  });
  await writeFile(inputPath, JSON.stringify(register));
  const { stderr } = await captureOutput(async () => {
    const code = await runCLI(["--project-root", projectRoot, "claims", "create", "--input", inputPath, "--register-path", registerPath]);
    assert.equal(code, 1);
  });
  const error = JSON.parse(stderr.trim());
  assert.equal(error.code, ERROR_CODES.MANIFEST_INVALID);
  assert.ok(error.message.includes("requiredQualifier"));
});

// 14. claims create: validates whatWouldVerifyIt for non-verified claims
test("CLI claims create rejects missing whatWouldVerifyIt for non-verified claim", async () => {
  const inputPath = join(projectRoot, "input.json");
  const register = createMinimalClaimsRegister({
    claims: [{ ...createMinimalClaimsRegister().claims[1], whatWouldVerifyIt: null }]
  });
  await writeFile(inputPath, JSON.stringify(register));
  const { stderr } = await captureOutput(async () => {
    const code = await runCLI(["--project-root", projectRoot, "claims", "create", "--input", inputPath, "--register-path", registerPath]);
    assert.equal(code, 1);
  });
  const error = JSON.parse(stderr.trim());
  assert.equal(error.code, ERROR_CODES.MANIFEST_INVALID);
  assert.ok(error.message.includes("whatWouldVerifyIt"));
});

// 15. claims create: validates intakeReference
test("CLI claims create rejects invalid intakeReference", async () => {
  const inputPath = join(projectRoot, "input.json");
  const register = createMinimalClaimsRegister({ intakeReference: { claimCandidatesReceived: "invalid", claimsAfterDecomposition: 3 } });
  await writeFile(inputPath, JSON.stringify(register));
  const { stderr } = await captureOutput(async () => {
    const code = await runCLI(["--project-root", projectRoot, "claims", "create", "--input", inputPath, "--register-path", registerPath]);
    assert.equal(code, 1);
  });
  const error = JSON.parse(stderr.trim());
  assert.equal(error.code, ERROR_CODES.MANIFEST_INVALID);
  assert.ok(error.message.includes("intakeReference"));
});

// 16. claims create: validates corePromiseAssessment
test("CLI claims create rejects invalid corePromiseAssessment verdict", async () => {
  const inputPath = join(projectRoot, "input.json");
  const register = createMinimalClaimsRegister({
    corePromiseAssessment: { verdict: "invalid", supportedBy: [], gaps: [], contradictions: [] }
  });
  await writeFile(inputPath, JSON.stringify(register));
  const { stderr } = await captureOutput(async () => {
    const code = await runCLI(["--project-root", projectRoot, "claims", "create", "--input", inputPath, "--register-path", registerPath]);
    assert.equal(code, 1);
  });
  const error = JSON.parse(stderr.trim());
  assert.equal(error.code, ERROR_CODES.MANIFEST_INVALID);
  assert.ok(error.message.includes("verdict"));
});

// 17. claims create: validates regulatedClaims category
test("CLI claims create rejects invalid regulatedClaims category", async () => {
  const inputPath = join(projectRoot, "input.json");
  const register = createMinimalClaimsRegister({
    regulatedClaims: [{ id: "reg-001", category: "invalid", jurisdictionNotes: "", reviewerRequired: false }]
  });
  await writeFile(inputPath, JSON.stringify(register));
  const { stderr } = await captureOutput(async () => {
    const code = await runCLI(["--project-root", projectRoot, "claims", "create", "--input", inputPath, "--register-path", registerPath]);
    assert.equal(code, 1);
  });
  const error = JSON.parse(stderr.trim());
  assert.equal(error.code, ERROR_CODES.MANIFEST_INVALID);
  assert.ok(error.message.includes("category"));
});

// 18. claims create: validates duplicate claim IDs
test("CLI claims create rejects duplicate claim IDs", async () => {
  const inputPath = join(projectRoot, "input.json");
  const register = createMinimalClaimsRegister({
    claims: [
      { ...createMinimalClaimsRegister().claims[0], id: "claim-001" },
      { ...createMinimalClaimsRegister().claims[1], id: "claim-001" }
    ]
  });
  await writeFile(inputPath, JSON.stringify(register));
  const { stderr } = await captureOutput(async () => {
    const code = await runCLI(["--project-root", projectRoot, "claims", "create", "--input", inputPath, "--register-path", registerPath]);
    assert.equal(code, 1);
  });
  const error = JSON.parse(stderr.trim());
  assert.equal(error.code, ERROR_CODES.MANIFEST_INVALID);
  assert.ok(error.message.includes("Duplicate claim id"));
});

// 19. claims create: succeeds with valid input
test("CLI claims create succeeds with valid input", async () => {
  const inputPath = join(projectRoot, "input.json");
  await writeFile(inputPath, JSON.stringify(createMinimalClaimsRegister()));
  const { stdout } = await captureOutput(async () => {
    const code = await runCLI(["--project-root", projectRoot, "claims", "create", "--input", inputPath, "--register-path", registerPath]);
    assert.equal(code, 0);
  });
  const result = JSON.parse(stdout.trim());
  assert.equal(result.success, true);
  assert.equal(result.action, "claims create");
  assert.ok(result.registerPath);
  assert.equal(result.status, "complete");
  assert.equal(result.claimsCount, 2);
  assert.equal(result.refusedClaimsCount, 1);
});

// 20. claims create: dry-run does not write
test("CLI claims create --dry-run does not write file", async () => {
  const inputPath = join(projectRoot, "input.json");
  await writeFile(inputPath, JSON.stringify(createMinimalClaimsRegister()));
  const { stdout } = await captureOutput(async () => {
    const code = await runCLI(["--project-root", projectRoot, "claims", "create", "--input", inputPath, "--register-path", registerPath, "--dry-run"]);
    assert.equal(code, 0);
  });
  const result = JSON.parse(stdout.trim());
  assert.equal(result.dryRun, true);
  const exists = await readFile(registerPath, "utf8").then(() => true).catch(() => false);
  assert.equal(exists, false);
});

// 21. claims create: path containment validation
test("CLI claims create fails with MANIFEST_OUTSIDE_PROJECT_ROOT for register outside project root", async () => {
  const inputPath = join(projectRoot, "input.json");
  await writeFile(inputPath, JSON.stringify(createMinimalClaimsRegister()));
  const outsideRegister = join(tmpdir(), "outside-register.json");
  const { stderr } = await captureOutput(async () => {
    const code = await runCLI(["--project-root", projectRoot, "claims", "create", "--input", inputPath, "--register-path", outsideRegister]);
    assert.equal(code, 1);
  });
  const error = JSON.parse(stderr.trim());
  assert.equal(error.code, ERROR_CODES.MANIFEST_OUTSIDE_PROJECT_ROOT);
});

// 22. claims validate: missing --register-path
test("CLI claims validate missing --register-path fails with MISSING_REQUIRED", async () => {
  const { stderr } = await captureOutput(async () => {
    const code = await runCLI(["--project-root", projectRoot, "claims", "validate"]);
    assert.equal(code, 1);
  });
  const error = JSON.parse(stderr.trim());
  assert.equal(error.code, ERROR_CODES.MISSING_REQUIRED);
  assert.ok(error.message.includes("--register-path"));
});

// 23. claims validate: validates existing register
test("CLI claims validate validates existing register", async () => {
  // First create a register
  const inputPath = join(projectRoot, "input.json");
  await writeFile(inputPath, JSON.stringify(createMinimalClaimsRegister()));
  await runCLI(["--project-root", projectRoot, "claims", "create", "--input", inputPath, "--register-path", registerPath]);

  const { stdout } = await captureOutput(async () => {
    const code = await runCLI(["--project-root", projectRoot, "claims", "validate", "--register-path", registerPath]);
    assert.equal(code, 0);
  });
  const result = JSON.parse(stdout.trim());
  assert.equal(result.success, true);
  assert.equal(result.action, "claims validate");
  assert.equal(result.status, "complete");
  assert.equal(result.claimsCount, 2);
  assert.equal(result.refusedClaimsCount, 1);
  assert.equal(result.corePromiseVerdict, "supported");
});

// 24. claims validate: fails for invalid register
test("CLI claims validate fails for invalid register", async () => {
  const invalidRegister = createMinimalClaimsRegister({ status: "invalid" });
  await writeFile(registerPath, JSON.stringify(invalidRegister));
  const { stderr } = await captureOutput(async () => {
    const code = await runCLI(["--project-root", projectRoot, "claims", "validate", "--register-path", registerPath]);
    assert.equal(code, 1);
  });
  const error = JSON.parse(stderr.trim());
  assert.equal(error.code, ERROR_CODES.MANIFEST_INVALID);
});

// 25. claims resolve: missing --claim-id
test("CLI claims resolve missing --claim-id fails with MISSING_REQUIRED", async () => {
  const { stderr } = await captureOutput(async () => {
    const code = await runCLI(["--project-root", projectRoot, "claims", "resolve", "--register-path", registerPath]);
    assert.equal(code, 1);
  });
  const error = JSON.parse(stderr.trim());
  assert.equal(error.code, ERROR_CODES.MISSING_REQUIRED);
  assert.ok(error.message.includes("--claim-id"));
});

// 26. claims resolve: missing --register-path
test("CLI claims resolve missing --register-path fails with MISSING_REQUIRED", async () => {
  const { stderr } = await captureOutput(async () => {
    const code = await runCLI(["--project-root", projectRoot, "claims", "resolve", "--claim-id", "claim-001"]);
    assert.equal(code, 1);
  });
  const error = JSON.parse(stderr.trim());
  assert.equal(error.code, ERROR_CODES.MISSING_REQUIRED);
  assert.ok(error.message.includes("--register-path"));
});

// 27. claims resolve: resolves existing claim
test("CLI claims resolve resolves existing claim", async () => {
  // First create a register
  const inputPath = join(projectRoot, "input.json");
  await writeFile(inputPath, JSON.stringify(createMinimalClaimsRegister()));
  await runCLI(["--project-root", projectRoot, "claims", "create", "--input", inputPath, "--register-path", registerPath]);

  const { stdout } = await captureOutput(async () => {
    const code = await runCLI(["--project-root", projectRoot, "claims", "resolve", "--claim-id", "claim-001", "--register-path", registerPath]);
    assert.equal(code, 0);
  });
  const result = JSON.parse(stdout.trim());
  assert.equal(result.success, true);
  assert.equal(result.action, "claims resolve");
  assert.equal(result.claimId, "claim-001");
  assert.ok(result.claim);
  assert.equal(result.claim.id, "claim-001");
  assert.equal(result.claim.status, "verified");
  assert.equal(result.claim.usableOnScreen, true);
});

// 28. claims resolve: fails for non-existent claim
test("CLI claims resolve fails for non-existent claim", async () => {
  const inputPath = join(projectRoot, "input.json");
  await writeFile(inputPath, JSON.stringify(createMinimalClaimsRegister()));
  await runCLI(["--project-root", projectRoot, "claims", "create", "--input", inputPath, "--register-path", registerPath]);

  const { stderr } = await captureOutput(async () => {
    const code = await runCLI(["--project-root", projectRoot, "claims", "resolve", "--claim-id", "non-existent", "--register-path", registerPath]);
    assert.equal(code, 1);
  });
  const error = JSON.parse(stderr.trim());
  assert.equal(error.code, ERROR_CODES.ARTIFACT_NOT_FOUND);
  assert.ok(error.message.includes("non-existent"));
});

// Unit tests for claims.mjs functions

// 29. createClaimsRegister: creates valid register file
test("createClaimsRegister creates valid register file", async () => {
  const register = await createClaimsRegister(createMinimalClaimsRegister(), registerPath, false);
  assert.equal(register.claimsRegisterSchemaVersion, "1.0");
  assert.equal(register.status, "complete");
  assert.equal(register.claims.length, 2);
  const fileContent = await readFile(registerPath, "utf8");
  assert.deepEqual(JSON.parse(fileContent), register);
});

// 30. createClaimsRegister: dry-run does not write
test("createClaimsRegister dry-run does not write file", async () => {
  await createClaimsRegister(createMinimalClaimsRegister(), registerPath, true);
  const exists = await readFile(registerPath, "utf8").then(() => true).catch(() => false);
  assert.equal(exists, false);
});

// 31. loadClaimsRegister: loads and validates existing register
test("loadClaimsRegister loads and validates existing register", async () => {
  await createClaimsRegister(createMinimalClaimsRegister(), registerPath, false);
  const register = await loadClaimsRegister(registerPath);
  assert.equal(register.claimsRegisterSchemaVersion, "1.0");
  assert.equal(register.claims.length, 2);
});

// 32. loadClaimsRegister: fails for invalid schema version
test("loadClaimsRegister fails for invalid schema version", async () => {
  const invalidRegister = { ...createMinimalClaimsRegister(), claimsRegisterSchemaVersion: "2.0" };
  await writeFile(registerPath, JSON.stringify(invalidRegister));
  try {
    await loadClaimsRegister(registerPath);
    assert.fail("Should have thrown");
  } catch (e) {
    assert.equal(e.code, ERROR_CODES.MANIFEST_INVALID);
  }
});

// 33. loadClaimsRegister: fails for missing required fields
test("loadClaimsRegister fails for missing required fields", async () => {
  const invalidRegister = { ...createMinimalClaimsRegister() };
  delete invalidRegister.intakeReference;
  await writeFile(registerPath, JSON.stringify(invalidRegister));
  try {
    await loadClaimsRegister(registerPath);
    assert.fail("Should have thrown");
  } catch (e) {
    assert.equal(e.code, ERROR_CODES.MANIFEST_INVALID);
  }
});

// 34. validateClaimsRegister: validates correct register
test("validateClaimsRegister returns validated register for correct input", async () => {
  const register = validateClaimsRegister(createMinimalClaimsRegister(), registerPath);
  assert.equal(register.claimsRegisterSchemaVersion, "1.0");
  assert.equal(register.status, "complete");
});

// 35. validateClaimsRegister: rejects invalid enum values
test("validateClaimsRegister rejects invalid enum values", async () => {
  const register = createMinimalClaimsRegister({ status: "invalid" });
  try {
    validateClaimsRegister(register, registerPath);
    assert.fail("Should have thrown");
  } catch (e) {
    assert.equal(e.code, ERROR_CODES.MANIFEST_INVALID);
  }
});

// 36. validateClaimsRegister: rejects missing requiredQualifier for verified-with-qualifier
test("validateClaimsRegister rejects missing requiredQualifier for verified-with-qualifier", async () => {
  const register = createMinimalClaimsRegister({
    claims: [{ ...createMinimalClaimsRegister().claims[0], status: "verified-with-qualifier", requiredQualifier: null }]
  });
  try {
    validateClaimsRegister(register, registerPath);
    assert.fail("Should have thrown");
  } catch (e) {
    assert.equal(e.code, ERROR_CODES.MANIFEST_INVALID);
    assert.ok(e.message.includes("requiredQualifier"));
  }
});

// 37. validateClaimsRegister: rejects non-null approvedWording for non-usableOnScreen
test("validateClaimsRegister rejects non-null approvedWording for non-usableOnScreen", async () => {
  const register = createMinimalClaimsRegister({
    claims: [{ ...createMinimalClaimsRegister().claims[1], approvedWording: "Some wording", usableOnScreen: false }]
  });
  try {
    validateClaimsRegister(register, registerPath);
    assert.fail("Should have thrown");
  } catch (e) {
    assert.equal(e.code, ERROR_CODES.MANIFEST_INVALID);
    assert.ok(e.message.includes("approvedWording"));
  }
});

// 38. validateClaimsRegister: rejects missing whatWouldVerifyIt for non-verified
test("validateClaimsRegister rejects missing whatWouldVerifyIt for non-verified", async () => {
  const register = createMinimalClaimsRegister({
    claims: [{ ...createMinimalClaimsRegister().claims[1], whatWouldVerifyIt: null }]
  });
  try {
    validateClaimsRegister(register, registerPath);
    assert.fail("Should have thrown");
  } catch (e) {
    assert.equal(e.code, ERROR_CODES.MANIFEST_INVALID);
    assert.ok(e.message.includes("whatWouldVerifyIt"));
  }
});

// 39. validateClaimsRegister: rejects duplicate claim IDs
test("validateClaimsRegister rejects duplicate claim IDs", async () => {
  const register = createMinimalClaimsRegister({
    claims: [
      { ...createMinimalClaimsRegister().claims[0], id: "claim-001" },
      { ...createMinimalClaimsRegister().claims[1], id: "claim-001" }
    ]
  });
  try {
    validateClaimsRegister(register, registerPath);
    assert.fail("Should have thrown");
  } catch (e) {
    assert.equal(e.code, ERROR_CODES.MANIFEST_INVALID);
    assert.ok(e.message.includes("Duplicate claim id"));
  }
});

// 40. Deterministic output: identical inputs produce identical registers
test("claims create produces deterministic output for identical inputs", async () => {
  const inputPath = join(projectRoot, "input.json");
  await writeFile(inputPath, JSON.stringify(createMinimalClaimsRegister()));

  // First run
  const registerPath1 = join(projectRoot, "register1.json");
  const { stdout: stdout1 } = await captureOutput(async () => {
    await runCLI(["--project-root", projectRoot, "claims", "create", "--input", inputPath, "--register-path", registerPath1]);
  });
  const result1 = JSON.parse(stdout1.trim());

  // Second run
  const registerPath2 = join(projectRoot, "register2.json");
  const { stdout: stdout2 } = await captureOutput(async () => {
    await runCLI(["--project-root", projectRoot, "claims", "create", "--input", inputPath, "--register-path", registerPath2]);
  });
  const result2 = JSON.parse(stdout2.trim());

  // Compare excluding timestamps
  const register1 = JSON.parse(await readFile(registerPath1, "utf8"));
  const register2 = JSON.parse(await readFile(registerPath2, "utf8"));
  assert.deepEqual(register1, register2);
});