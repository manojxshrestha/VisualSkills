import test from "node:test";
import assert from "node:assert/strict";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { mkdtemp, rm, writeFile, mkdir, symlink } from "node:fs/promises";
import { validateClaims } from "../../scripts/qa/validate-claims.mjs";

const __dirname = fileURLToPath(new URL(".", import.meta.url));
const TEST_ROOT = join(__dirname, "../../.tmp/test-qa-claims");

async function setupTestDir() {
  await rm(TEST_ROOT, { recursive: true, force: true });
  await mkdir(TEST_ROOT, { recursive: true });
  const testDir = await mkdtemp(join(TEST_ROOT, "test-"));
  return testDir;
}

function makeClaimRegistry(claims, evidenceStore) {
  return {
    schemaVersion: "1.0",
    projectId: "visualskills-sample-saas-ad",
    claims,
    evidenceStore
  };
}

function makeClaim(overrides = {}) {
  return {
    claimId: "claim-001",
    wording: "Test claim",
    claimType: "feature",
    evidenceReferences: ["evidence-001"],
    verificationStatus: "verified",
    qualification: "Test qualification",
    sample: false,
    ...overrides
  };
}

function makeEvidence(overrides = {}) {
  return {
    evidenceId: "evidence-001",
    provenanceType: "product-documentation",
    location: "https://example.com/docs",
    description: "Test evidence",
    hash: "sha256:abc123",
    review: {
      reviewedBy: "test@example.com",
      reviewedAt: "2026-12-10",
      organisation: "example.com",
      independenceAttestation: "reviewer-organisation != declarer-organisation",
      evidenceExaminedAttestation: "full document examined",
      findings: "Test findings"
    },
    sample: false,
    ...overrides
  };
}

test("validate-claims: verified claim with reviewed evidence passes", async () => {
  const testDir = await setupTestDir();
  const registry = makeClaimRegistry(
    [makeClaim()],
    [makeEvidence()]
  );
  await writeFile(join(testDir, "claims.json"), JSON.stringify(registry));

  const result = await validateClaims({
    claimRegistryPath: join(testDir, "claims.json"),
    requireReviewedEvidence: true,
    allowSampleClaims: false
  });

  assert.equal(result.passed, true);
  assert.equal(result.claimResults[0].verificationStatus, "verified");
  assert.equal(result.claimResults[0].evidenceResolved, true);
  assert.equal(result.claimResults[0].evidenceReviewed, true);
  assert.equal(result.evidenceResults[0].reviewValid, true);
});

test("validate-claims: unverified claim fails", async () => {
  const testDir = await setupTestDir();
  const registry = makeClaimRegistry(
    [makeClaim({ verificationStatus: "unverified" })],
    [makeEvidence()]
  );
  await writeFile(join(testDir, "claims.json"), JSON.stringify(registry));

  const result = await validateClaims({
    claimRegistryPath: join(testDir, "claims.json"),
    requireReviewedEvidence: true,
    allowSampleClaims: false
  });

  assert.equal(result.passed, false);
  assert.ok(result.claimResults[0].errors.some(e => e.includes('verificationStatus is "unverified"')));
});

test("validate-claims: claim with missing evidence reference fails", async () => {
  const testDir = await setupTestDir();
  const registry = makeClaimRegistry(
    [makeClaim({ evidenceReferences: ["missing-evidence"] })],
    [makeEvidence({ evidenceId: "evidence-001" })]
  );
  await writeFile(join(testDir, "claims.json"), JSON.stringify(registry));

  const result = await validateClaims({
    claimRegistryPath: join(testDir, "claims.json"),
    requireReviewedEvidence: true,
    allowSampleClaims: false
  });

  assert.equal(result.passed, false);
  assert.ok(result.claimResults[0].errors.some(e => e.includes("not found in evidenceStore")));
});

test("validate-claims: evidence reference not in store fails", async () => {
  const testDir = await setupTestDir();
  const registry = makeClaimRegistry(
    [makeClaim()],
    [makeEvidence({ evidenceId: "different-id" })]
  );
  await writeFile(join(testDir, "claims.json"), JSON.stringify(registry));

  const result = await validateClaims({
    claimRegistryPath: join(testDir, "claims.json"),
    requireReviewedEvidence: true,
    allowSampleClaims: false
  });

  assert.equal(result.passed, false);
  assert.ok(result.claimResults[0].errors.some(e => e.includes("not found in evidenceStore")));
});

test("validate-claims: invalid provenance type fails", async () => {
  const testDir = await setupTestDir();
  const registry = makeClaimRegistry(
    [makeClaim()],
    [makeEvidence({ provenanceType: "invalid-type" })]
  );
  await writeFile(join(testDir, "claims.json"), JSON.stringify(registry));

  const result = await validateClaims({
    claimRegistryPath: join(testDir, "claims.json"),
    requireReviewedEvidence: true,
    allowSampleClaims: false
  });

  assert.equal(result.passed, false);
  assert.ok(result.claimResults[0].errors.some(e => e.includes("invalid provenanceType")));
});

test("validate-claims: verified claim with unreviewed evidence fails", async () => {
  const testDir = await setupTestDir();
  const registry = makeClaimRegistry(
    [makeClaim()],
    [makeEvidence({ review: { evidenceExaminedAttestation: false, independenceAttestation: true } })]
  );
  await writeFile(join(testDir, "claims.json"), JSON.stringify(registry));

  const result = await validateClaims({
    claimRegistryPath: join(testDir, "claims.json"),
    requireReviewedEvidence: true,
    allowSampleClaims: false
  });

  assert.equal(result.passed, false);
  assert.ok(result.claimResults[0].errors.some(e => e.includes("lacks required review attestation")));
});

// Sample claim tests - requireSampleProjectConfirmation is now MANDATORY when sample content present
test("validate-claims: sample claim rejected when sample project identity not verified", async () => {
  const testDir = await setupTestDir();
  const registry = makeClaimRegistry(
    [makeClaim({ sample: true })],
    [makeEvidence({ sample: true })]
  );
  // Remove projectId to simulate unverified identity
  delete registry.projectId;
  await writeFile(join(testDir, "claims.json"), JSON.stringify(registry));

  const result = await validateClaims({
    claimRegistryPath: join(testDir, "claims.json"),
    requireReviewedEvidence: true,
    allowSampleClaims: true
  });

  assert.equal(result.passed, false);
  assert.ok(result.claimResults[0].errors.some(e => e.includes("Sample claim not permitted")));
  assert.ok(result.evidenceResults[0].errors.some(e => e.includes("Sample evidence not permitted")));
});

test("validate-claims: sample claim rejected with wrong projectId", async () => {
  const testDir = await setupTestDir();
  const registry = makeClaimRegistry(
    [makeClaim({ sample: true })],
    [makeEvidence({ sample: true })]
  );
  registry.projectId = "fake-project-id";
  await writeFile(join(testDir, "claims.json"), JSON.stringify(registry));

  const result = await validateClaims({
    claimRegistryPath: join(testDir, "claims.json"),
    requireReviewedEvidence: true,
    allowSampleClaims: true
  });

  assert.equal(result.passed, false);
  assert.ok(result.claimResults[0].errors.some(e => e.includes("Sample claim not permitted")));
});

test("validate-claims: sample claim accepted with verified sample project identity", async () => {
  const testDir = await setupTestDir();
  const registry = makeClaimRegistry(
    [makeClaim({ sample: true })],
    [makeEvidence({ sample: true })]
  );
  // projectId is set to the designated sample project
  registry.projectId = "visualskills-sample-saas-ad";
  await writeFile(join(testDir, "claims.json"), JSON.stringify(registry));

  const result = await validateClaims({
    claimRegistryPath: join(testDir, "claims.json"),
    requireReviewedEvidence: true,
    allowSampleClaims: true,
    trustedSampleRegistryPath: join(testDir, "claims.json")
  });

  assert.equal(result.passed, true);
  assert.equal(result.claimResults[0].sample, true);
  assert.equal(result.evidenceResults[0].sample, true);
  assert.ok(result.claimResults[0].warnings.some(w => w.includes("Sample claim detected")));
});

test("validate-claims: in-band demonstration strings alone never verify sample identity", async () => {
  const testDir = await setupTestDir();
  const registry = makeClaimRegistry(
    [makeClaim({ sample: true, qualification: "Sample claim for VisualSkills demonstration only" })],
    [makeEvidence({ sample: true, description: "Sample evidence for VisualSkills demonstration" })]
  );
  // No projectId; in-band strings must not verify identity (even with trusted path set)
  delete registry.projectId;
  await writeFile(join(testDir, "claims.json"), JSON.stringify(registry));

  const result = await validateClaims({
    claimRegistryPath: join(testDir, "claims.json"),
    requireReviewedEvidence: true,
    allowSampleClaims: true,
    trustedSampleRegistryPath: join(testDir, "claims.json")
  });

  assert.equal(result.passed, false);
  assert.ok(result.claimResults[0].errors.some(e => e.includes("Sample claim not permitted")));
});

test("validate-claims: spoofed sample registry at untrusted path rejected despite correct projectId and strings", async () => {
  const testDir = await setupTestDir();
  const registry = makeClaimRegistry(
    [makeClaim({ sample: true, qualification: "Sample claim for VisualSkills demonstration only" })],
    [makeEvidence({ sample: true, description: "Sample evidence for VisualSkills demonstration" })]
  );
  registry.projectId = "visualskills-sample-saas-ad";
  await writeFile(join(testDir, "claims.json"), JSON.stringify(registry));
  await writeFile(join(testDir, "other.json"), JSON.stringify({}));

  const result = await validateClaims({
    claimRegistryPath: join(testDir, "claims.json"),
    requireReviewedEvidence: true,
    allowSampleClaims: true,
    trustedSampleRegistryPath: join(testDir, "other.json")
  });

  assert.equal(result.passed, false);
  assert.ok(result.claimResults[0].errors.some(e => e.includes("Sample claim not permitted")));
});

test("validate-claims: sample identity via trusted path through symlink alias passes (realpath)", async () => {
  const testDir = await setupTestDir();
  const registry = makeClaimRegistry(
    [makeClaim({ sample: true })],
    [makeEvidence({ sample: true })]
  );
  registry.projectId = "visualskills-sample-saas-ad";
  await writeFile(join(testDir, "claims.json"), JSON.stringify(registry));
  await symlink(join(testDir, "claims.json"), join(testDir, "claims-link.json"));

  const result = await validateClaims({
    claimRegistryPath: join(testDir, "claims.json"),
    requireReviewedEvidence: true,
    allowSampleClaims: true,
    trustedSampleRegistryPath: join(testDir, "claims-link.json")
  });

  assert.equal(result.passed, true);
});

test("validate-claims: missing trusted registry path fails closed without throwing", async () => {
  const testDir = await setupTestDir();
  const registry = makeClaimRegistry(
    [makeClaim({ sample: true })],
    [makeEvidence({ sample: true })]
  );
  registry.projectId = "visualskills-sample-saas-ad";
  await writeFile(join(testDir, "claims.json"), JSON.stringify(registry));

  const result = await validateClaims({
    claimRegistryPath: join(testDir, "claims.json"),
    requireReviewedEvidence: true,
    allowSampleClaims: true,
    trustedSampleRegistryPath: join(testDir, "does-not-exist.json")
  });

  assert.equal(result.passed, false);
  assert.ok(result.claimResults[0].errors.some(e => e.includes("Sample claim not permitted")));
});

test("validate-claims: sample evidence without sample claims still triggers mandatory confirmation", async () => {
  const testDir = await setupTestDir();
  const registry = makeClaimRegistry(
    [makeClaim({ sample: false })],
    [makeEvidence({ sample: true })]
  );
  delete registry.projectId;
  await writeFile(join(testDir, "claims.json"), JSON.stringify(registry));

  const result = await validateClaims({
    claimRegistryPath: join(testDir, "claims.json"),
    requireReviewedEvidence: true,
    allowSampleClaims: true
  });

  assert.equal(result.passed, false);
  assert.ok(result.evidenceResults[0].errors.some(e => e.includes("Sample evidence not permitted")));
});

test("validate-claims: allowSampleClaims alone does not authorize sample claims without identity verification", async () => {
  const testDir = await setupTestDir();
  const registry = makeClaimRegistry(
    [makeClaim({ sample: true })],
    [makeEvidence({ sample: true })]
  );
  // Wrong projectId
  registry.projectId = "not-the-sample-project";
  await writeFile(join(testDir, "claims.json"), JSON.stringify(registry));

  const result = await validateClaims({
    claimRegistryPath: join(testDir, "claims.json"),
    requireReviewedEvidence: true,
    allowSampleClaims: true
  });

  assert.equal(result.passed, false);
  assert.ok(result.claimResults[0].errors.some(e => e.includes("Sample claim not permitted")));
});

test("validate-claims: production mode (allowSampleClaims=false) rejects sample claims", async () => {
  const testDir = await setupTestDir();
  const registry = makeClaimRegistry(
    [makeClaim({ sample: true })],
    [makeEvidence({ sample: true })]
  );
  registry.projectId = "visualskills-sample-saas-ad";
  await writeFile(join(testDir, "claims.json"), JSON.stringify(registry));

  const result = await validateClaims({
    claimRegistryPath: join(testDir, "claims.json"),
    requireReviewedEvidence: true,
    allowSampleClaims: false
  });

  assert.equal(result.passed, false);
  assert.ok(result.claimResults[0].errors.some(e => e.includes("Sample claim not permitted")));
});

test("validate-claims: evidence hash format validation", async () => {
  const testDir = await setupTestDir();
  const registry = makeClaimRegistry(
    [makeClaim()],
    [makeEvidence({ hash: "invalid-format" })]
  );
  await writeFile(join(testDir, "claims.json"), JSON.stringify(registry));

  const result = await validateClaims({
    claimRegistryPath: join(testDir, "claims.json"),
    requireReviewedEvidence: true,
    allowSampleClaims: false
  });

  assert.ok(result.evidenceResults[0].warnings.some(w => w.includes("hash format not recognized")));
});

test("validate-claims: evidence missing independence attestation warns", async () => {
  const testDir = await setupTestDir();
  const registry = makeClaimRegistry(
    [makeClaim()],
    [makeEvidence({ review: { evidenceExaminedAttestation: true, independenceAttestation: false } })]
  );
  await writeFile(join(testDir, "claims.json"), JSON.stringify(registry));

  const result = await validateClaims({
    claimRegistryPath: join(testDir, "claims.json"),
    requireReviewedEvidence: true,
    allowSampleClaims: false
  });

  assert.equal(result.evidenceResults[0].reviewValid, false);
  assert.ok(result.evidenceResults[0].warnings.some(w => w.includes("independenceAttestation")));
});

test("validate-claims: unused evidence generates warning", async () => {
  const testDir = await setupTestDir();
  const registry = makeClaimRegistry(
    [makeClaim({ evidenceReferences: ["evidence-001"] })],
    [makeEvidence({ evidenceId: "evidence-001" }), makeEvidence({ evidenceId: "evidence-002" })]
  );
  await writeFile(join(testDir, "claims.json"), JSON.stringify(registry));

  const result = await validateClaims({
    claimRegistryPath: join(testDir, "claims.json"),
    requireReviewedEvidence: true,
    allowSampleClaims: false
  });

  const unusedEntry = result.evidenceResults.find(r => r.warning && r.warning.includes("not referenced"));
  assert.ok(unusedEntry, "Should have warning for unused evidence");
  assert.equal(unusedEntry.evidenceId, "evidence-002");
});

test("validate-claims: claim not referenced in production spec warns", async () => {
  const testDir = await setupTestDir();
  const registry = makeClaimRegistry(
    [makeClaim({ claimId: "claim-001" }), makeClaim({ claimId: "claim-002" })],
    [makeEvidence({ evidenceId: "evidence-001" }), makeEvidence({ evidenceId: "evidence-002" })]
  );
  await writeFile(join(testDir, "claims.json"), JSON.stringify(registry));

  await writeFile(join(testDir, "spec.json"), JSON.stringify({
    claimReferences: [{ claimId: "claim-001" }]
  }));

  const result = await validateClaims({
    claimRegistryPath: join(testDir, "claims.json"),
    productionSpecPath: join(testDir, "spec.json"),
    requireReviewedEvidence: true,
    allowSampleClaims: false
  });

  const unusedClaim = result.claimResults.find(r => r.claimId === "claim-002");
  assert.ok(unusedClaim.warnings.some(w => w.includes("not referenced in production spec")));
});