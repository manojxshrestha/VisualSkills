import test from "node:test";
import assert from "node:assert/strict";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { mkdtemp, rm, writeFile, mkdir } from "node:fs/promises";
import { validateRights, validateVisualRestrictions, ISO_3166_1_ALPHA2_CODES } from "../../scripts/qa/validate-rights.mjs";

const __dirname = fileURLToPath(new URL(".", import.meta.url));
const TEST_ROOT = join(__dirname, "../../.tmp/test-qa-rights");

async function setupTestDir() {
  await rm(TEST_ROOT, { recursive: true, force: true });
  await mkdir(TEST_ROOT, { recursive: true });
  const testDir = await mkdtemp(join(TEST_ROOT, "test-"));
  return testDir;
}

function makeAudioCatalog(assets) {
  return {
    catalogSchemaVersion: "1.0",
    assetCount: assets.length,
    sourceIds: ["test"],
    assets: assets.map(a => ({
      assetId: a.assetId,
      sourceId: "test",
      relativePath: a.relativePath,
      fileName: a.fileName,
      extension: "wav",
      fileSizeBytes: 1000,
      sha256: "abc123",
      classification: { kind: null, category: null, subcategory: null, tags: [], method: "unclassified" },
      selectionStatus: a.selectionStatus || "approved",
      rightsStatus: a.rightsStatus || "verified",
      permittedUses: a.permittedUses || ["commercial-advertising"],
      rightsResolution: { evaluated: true, declarationIds: [], verificationBasis: "user-declaration" }
    })),
    duplicateGroups: []
  };
}

function makeVisualProvenance(assets) {
  return {
    schemaVersion: "1.0",
    assets: assets.map(a => ({
      assetId: a.assetId,
      kind: "image",
      filePath: a.filePath,
      permittedUses: a.permittedUses || ["commercial-advertising"],
      verificationEvidence: a.verificationEvidence || [{ type: "original-work", review: { evidenceExaminedAttestation: true, independenceAttestation: true } }],
      restrictions: [],
      sample: a.sample || false
    }))
  };
}

function makeProductionSpec(audioAssets = [], visualAssets = [], claimReferences = []) {
  return {
    schemaVersion: "1.0",
    audioAssets,
    visualAssets,
    claimReferences
  };
}

test("validate-rights: deliveryMode is required", async () => {
  const testDir = await setupTestDir();
  await writeFile(join(testDir, "spec.json"), JSON.stringify(makeProductionSpec()));
  await writeFile(join(testDir, "catalog.json"), JSON.stringify(makeAudioCatalog([])));
  await writeFile(join(testDir, "provenance.json"), JSON.stringify(makeVisualProvenance([])));

  await assert.rejects(
    validateRights({
      productionSpecPath: join(testDir, "spec.json"),
      audioCataloguePath: join(testDir, "catalog.json"),
      visualProvenancePath: join(testDir, "provenance.json"),
      requiredPermittedUses: ["commercial-advertising"],
      // deliveryMode omitted
      developmentOverride: false
    }),
    /deliveryMode is required/
  );
});

test("validate-rights: deliveryMode must be preview or final", async () => {
  const testDir = await setupTestDir();
  await writeFile(join(testDir, "spec.json"), JSON.stringify(makeProductionSpec()));
  await writeFile(join(testDir, "catalog.json"), JSON.stringify(makeAudioCatalog([])));
  await writeFile(join(testDir, "provenance.json"), JSON.stringify(makeVisualProvenance([])));

  await assert.rejects(
    validateRights({
      productionSpecPath: join(testDir, "spec.json"),
      audioCataloguePath: join(testDir, "catalog.json"),
      visualProvenancePath: join(testDir, "provenance.json"),
      requiredPermittedUses: ["commercial-advertising"],
      deliveryMode: "invalid",
      developmentOverride: false
    }),
    /deliveryMode is required and must be 'preview' or 'final'/
  );
});

test("validate-rights: production-cleared audio asset passes final delivery", async () => {
  const testDir = await setupTestDir();
  const audioAssets = [{ assetId: "asset-1", relativePath: "music.wav", fileName: "music.wav", permittedUses: ["commercial-advertising"], rightsStatus: "verified", selectionStatus: "approved" }];
  const spec = makeProductionSpec([{ assetId: "asset-1" }]);
  await writeFile(join(testDir, "spec.json"), JSON.stringify(spec));
  await writeFile(join(testDir, "catalog.json"), JSON.stringify(makeAudioCatalog(audioAssets)));
  await writeFile(join(testDir, "provenance.json"), JSON.stringify(makeVisualProvenance([])));

  const result = await validateRights({
    productionSpecPath: join(testDir, "spec.json"),
    audioCataloguePath: join(testDir, "catalog.json"),
    visualProvenancePath: join(testDir, "provenance.json"),
    requiredPermittedUses: ["commercial-advertising"],
    deliveryMode: "final",
    developmentOverride: false
  });

  assert.equal(result.passed, true);
  assert.equal(result.audioResults.length, 1);
  assert.equal(result.audioResults[0].passed, true);
});

test("validate-rights: audio asset with rightsStatus review fails final delivery", async () => {
  const testDir = await setupTestDir();
  const audioAssets = [{ assetId: "asset-1", relativePath: "music.wav", fileName: "music.wav", permittedUses: ["commercial-advertising"], rightsStatus: "review", selectionStatus: "approved" }];
  const spec = makeProductionSpec([{ assetId: "asset-1" }]);
  await writeFile(join(testDir, "spec.json"), JSON.stringify(spec));
  await writeFile(join(testDir, "catalog.json"), JSON.stringify(makeAudioCatalog(audioAssets)));
  await writeFile(join(testDir, "provenance.json"), JSON.stringify(makeVisualProvenance([])));

  const result = await validateRights({
    productionSpecPath: join(testDir, "spec.json"),
    audioCataloguePath: join(testDir, "catalog.json"),
    visualProvenancePath: join(testDir, "provenance.json"),
    requiredPermittedUses: ["commercial-advertising"],
    deliveryMode: "final",
    developmentOverride: false
  });

  assert.equal(result.passed, false);
  assert.ok(result.audioResults[0].errors.some(e => e.includes('rightsStatus is "review"')));
});

test("validate-rights: audio asset missing required permitted use fails", async () => {
  const testDir = await setupTestDir();
  const audioAssets = [{ assetId: "asset-1", relativePath: "music.wav", fileName: "music.wav", permittedUses: ["personal"], rightsStatus: "verified", selectionStatus: "approved" }];
  const spec = makeProductionSpec([{ assetId: "asset-1" }]);
  await writeFile(join(testDir, "spec.json"), JSON.stringify(spec));
  await writeFile(join(testDir, "catalog.json"), JSON.stringify(makeAudioCatalog(audioAssets)));
  await writeFile(join(testDir, "provenance.json"), JSON.stringify(makeVisualProvenance([])));

  const result = await validateRights({
    productionSpecPath: join(testDir, "spec.json"),
    audioCataloguePath: join(testDir, "catalog.json"),
    visualProvenancePath: join(testDir, "provenance.json"),
    requiredPermittedUses: ["commercial-advertising"],
    deliveryMode: "final",
    developmentOverride: false
  });

  assert.equal(result.passed, false);
  assert.ok(result.audioResults[0].errors.some(e => e.includes("missing required permitted uses")));
});

test("validate-rights: audio asset not in catalogue fails", async () => {
  const testDir = await setupTestDir();
  const spec = makeProductionSpec([{ assetId: "missing-asset" }]);
  await writeFile(join(testDir, "spec.json"), JSON.stringify(spec));
  await writeFile(join(testDir, "catalog.json"), JSON.stringify(makeAudioCatalog([])));
  await writeFile(join(testDir, "provenance.json"), JSON.stringify(makeVisualProvenance([])));

  const result = await validateRights({
    productionSpecPath: join(testDir, "spec.json"),
    audioCataloguePath: join(testDir, "catalog.json"),
    visualProvenancePath: join(testDir, "provenance.json"),
    requiredPermittedUses: ["commercial-advertising"],
    deliveryMode: "final",
    developmentOverride: false
  });

  assert.equal(result.passed, false);
  assert.ok(result.audioResults[0].errors.some(e => e.includes("not found in catalogue")));
});

test("validate-rights: dev-only asset fails final delivery even with override", async () => {
  const testDir = await setupTestDir();
  const audioAssets = [{ assetId: "asset-1", relativePath: "music.wav", fileName: "music.wav", permittedUses: ["internal-testing"], rightsStatus: "verified", selectionStatus: "approved" }];
  const spec = makeProductionSpec([{ assetId: "asset-1" }]);
  await writeFile(join(testDir, "spec.json"), JSON.stringify(spec));
  await writeFile(join(testDir, "catalog.json"), JSON.stringify(makeAudioCatalog(audioAssets)));
  await writeFile(join(testDir, "provenance.json"), JSON.stringify(makeVisualProvenance([])));

  const result = await validateRights({
    productionSpecPath: join(testDir, "spec.json"),
    audioCataloguePath: join(testDir, "catalog.json"),
    visualProvenancePath: join(testDir, "provenance.json"),
    requiredPermittedUses: ["commercial-advertising"],
    deliveryMode: "final",
    developmentOverride: true
  });

  assert.equal(result.passed, false);
  assert.ok(result.audioResults[0].errors.some(e => e.includes("Development-only asset used in final delivery")));
  assert.ok(result.audioResults[0].warnings.some(w => w.includes("override ignored")));
});

test("validate-rights: dev-only asset passes preview with override", async () => {
  const testDir = await setupTestDir();
  const audioAssets = [{ assetId: "asset-1", relativePath: "music.wav", fileName: "music.wav", permittedUses: ["internal-testing"], rightsStatus: "verified", selectionStatus: "approved" }];
  const spec = makeProductionSpec([{ assetId: "asset-1" }]);
  await writeFile(join(testDir, "spec.json"), JSON.stringify(spec));
  await writeFile(join(testDir, "catalog.json"), JSON.stringify(makeAudioCatalog(audioAssets)));
  await writeFile(join(testDir, "provenance.json"), JSON.stringify(makeVisualProvenance([])));

  const result = await validateRights({
    productionSpecPath: join(testDir, "spec.json"),
    audioCataloguePath: join(testDir, "catalog.json"),
    visualProvenancePath: join(testDir, "provenance.json"),
    requiredPermittedUses: ["commercial-advertising"],
    deliveryMode: "preview",
    developmentOverride: true
  });

  assert.equal(result.passed, true);
  assert.ok(result.audioResults[0].passed);
  assert.ok(result.audioResults[0].developmentOverrideApplied);
  assert.ok(result.audioResults[0].warnings.some(w => w.includes("Development override active")));
});

test("validate-rights: dev-only asset fails preview without override", async () => {
  const testDir = await setupTestDir();
  const audioAssets = [{ assetId: "asset-1", relativePath: "music.wav", fileName: "music.wav", permittedUses: ["internal-testing"], rightsStatus: "verified", selectionStatus: "approved" }];
  const spec = makeProductionSpec([{ assetId: "asset-1" }]);
  await writeFile(join(testDir, "spec.json"), JSON.stringify(spec));
  await writeFile(join(testDir, "catalog.json"), JSON.stringify(makeAudioCatalog(audioAssets)));
  await writeFile(join(testDir, "provenance.json"), JSON.stringify(makeVisualProvenance([])));

  const result = await validateRights({
    productionSpecPath: join(testDir, "spec.json"),
    audioCataloguePath: join(testDir, "catalog.json"),
    visualProvenancePath: join(testDir, "provenance.json"),
    requiredPermittedUses: ["commercial-advertising"],
    deliveryMode: "preview",
    developmentOverride: false
  });

  assert.equal(result.passed, false);
  assert.ok(result.audioResults[0].errors.some(e => e.includes("requires developmentOverride")));
});

test("validate-rights: visual asset with valid provenance passes", async () => {
  const testDir = await setupTestDir();
  // Create the actual asset file
  await writeFile(join(testDir, "logo.svg"), "<svg></svg>");
  const visualAssets = [{ assetId: "vis-1", filePath: "logo.svg", permittedUses: ["commercial-advertising"], verificationEvidence: [{ type: "original-work", review: { evidenceExaminedAttestation: true, independenceAttestation: true } }] }];
  const spec = makeProductionSpec([], [{ assetId: "vis-1" }]);
  await writeFile(join(testDir, "spec.json"), JSON.stringify(spec));
  await writeFile(join(testDir, "catalog.json"), JSON.stringify(makeAudioCatalog([])));
  await writeFile(join(testDir, "provenance.json"), JSON.stringify(makeVisualProvenance(visualAssets)));

  const result = await validateRights({
    productionSpecPath: join(testDir, "spec.json"),
    audioCataloguePath: join(testDir, "catalog.json"),
    visualProvenancePath: join(testDir, "provenance.json"),
    requiredPermittedUses: ["commercial-advertising"],
    deliveryMode: "final",
    developmentOverride: false
  });

  assert.equal(result.passed, true);
  assert.equal(result.visualResults[0].passed, true);
  assert.equal(result.visualResults[0].fileAccessible, true);
});

test("validate-rights: visual asset missing verification evidence fails", async () => {
  const testDir = await setupTestDir();
  // Create the actual asset file
  await writeFile(join(testDir, "logo.svg"), "<svg></svg>");
  const visualAssets = [{ assetId: "vis-1", filePath: "logo.svg", permittedUses: ["commercial-advertising"], verificationEvidence: [] }];
  const spec = makeProductionSpec([], [{ assetId: "vis-1" }]);
  await writeFile(join(testDir, "spec.json"), JSON.stringify(spec));
  await writeFile(join(testDir, "catalog.json"), JSON.stringify(makeAudioCatalog([])));
  await writeFile(join(testDir, "provenance.json"), JSON.stringify(makeVisualProvenance(visualAssets)));

  const result = await validateRights({
    productionSpecPath: join(testDir, "spec.json"),
    audioCataloguePath: join(testDir, "catalog.json"),
    visualProvenancePath: join(testDir, "provenance.json"),
    requiredPermittedUses: ["commercial-advertising"],
    deliveryMode: "final",
    developmentOverride: false
  });

  assert.equal(result.passed, false);
  assert.ok(result.visualResults[0].errors.some(e => e.includes("no verification evidence")));
});

test("validate-rights: visual sample asset fails final delivery", async () => {
  const testDir = await setupTestDir();
  // Create the actual asset file
  await writeFile(join(testDir, "logo.svg"), "<svg></svg>");
  const visualAssets = [{ assetId: "vis-1", filePath: "logo.svg", permittedUses: ["commercial-advertising"], verificationEvidence: [{ type: "original-work", review: { evidenceExaminedAttestation: true, independenceAttestation: true } }], sample: true }];
  const spec = makeProductionSpec([], [{ assetId: "vis-1" }]);
  await writeFile(join(testDir, "spec.json"), JSON.stringify(spec));
  await writeFile(join(testDir, "catalog.json"), JSON.stringify(makeAudioCatalog([])));
  await writeFile(join(testDir, "provenance.json"), JSON.stringify(makeVisualProvenance(visualAssets)));

  const result = await validateRights({
    productionSpecPath: join(testDir, "spec.json"),
    audioCataloguePath: join(testDir, "catalog.json"),
    visualProvenancePath: join(testDir, "provenance.json"),
    requiredPermittedUses: ["commercial-advertising"],
    deliveryMode: "final",
    developmentOverride: false
  });

  assert.equal(result.passed, false);
  assert.ok(result.visualResults[0].errors.some(e => e.includes("Sample asset used in final delivery")));
});

// --- Visual restriction evaluation tests ---

const REQ = ["commercial-advertising"];
const R = (restrictions, ctx) => validateVisualRestrictions(restrictions, REQ, ctx);

test("restrictions: ISO set has 249 codes and includes GB/US, excludes UK/EU/XX", () => {
  assert.equal(ISO_3166_1_ALPHA2_CODES.length, 249);
  assert.ok(ISO_3166_1_ALPHA2_CODES.includes("GB"));
  assert.ok(!ISO_3166_1_ALPHA2_CODES.includes("UK"));
  assert.ok(!ISO_3166_1_ALPHA2_CODES.includes("EU"));
  assert.ok(!ISO_3166_1_ALPHA2_CODES.includes("XX"));
});

test("restrictions: empty restrictions pass regardless of context", () => {
  assert.deepEqual(R([], undefined).errors, []);
  assert.deepEqual(R([], {}).results, []);
});

test("restrictions: territory allow-only corrected WORLDWIDE semantics", () => {
  const allow = (values) => [{ type: "territory", operator: "allow-only", values }];
  // Previously incorrect combination: WORLDWIDE context + individual codes must FAIL
  let r = R(allow(["US", "GB"]), { territories: ["WORLDWIDE"] });
  assert.equal(r.results[0].status, "fail");
  assert.ok(r.errors.length > 0);
  // WORLDWIDE context + WORLDWIDE restriction passes
  assert.equal(R(allow(["WORLDWIDE"]), { territories: ["WORLDWIDE"] }).results[0].status, "pass");
  // Individual context + WORLDWIDE restriction passes
  assert.equal(R(allow(["WORLDWIDE"]), { territories: ["US", "GB"] }).results[0].status, "pass");
  // Individual context fully covered / partially covered
  assert.equal(R(allow(["US", "GB"]), { territories: ["US"] }).results[0].status, "pass");
  assert.equal(R(allow(["US", "GB"]), { territories: ["US", "CA"] }).results[0].status, "fail");
  // Lowercase normalised
  assert.equal(R(allow(["US"]), { territories: ["us"] }).results[0].status, "pass");
});

test("restrictions: territory deny semantics incl WORLDWIDE context", () => {
  const deny = (values) => [{ type: "territory", operator: "deny", values }];
  assert.equal(R(deny(["US"]), { territories: ["WORLDWIDE"] }).results[0].status, "fail");
  assert.equal(R(deny(["US"]), { territories: ["DE"] }).results[0].status, "pass");
  assert.equal(R(deny(["US"]), { territories: ["DE", "US"] }).results[0].status, "fail");
  // WORLDWIDE in deny values is invalid
  assert.equal(R(deny(["WORLDWIDE"]), { territories: ["DE"] }).results[0].status, "invalid");
  // Mixed WORLDWIDE + codes invalid on either side
  assert.equal(R([{ type: "territory", operator: "allow-only", values: ["WORLDWIDE", "US"] }], { territories: ["US"] }).results[0].status, "invalid");
  assert.equal(R([{ type: "territory", operator: "allow-only", values: ["US"] }], { territories: ["WORLDWIDE", "US"] }).results[0].status, "not-evaluable");
});

test("restrictions: invalid country codes rejected in context and values", () => {
  for (const code of ["XX", "UK", "EU", "USA", "1A"]) {
    const ctxBad = R([{ type: "territory", operator: "allow-only", values: ["US"] }], { territories: [code] });
    assert.equal(ctxBad.results[0].status, "not-evaluable", code);
    const valBad = R([{ type: "territory", operator: "allow-only", values: [code] }], { territories: ["US"] });
    assert.equal(valBad.results[0].status, "invalid", code);
  }
});

test("restrictions: client/platform/channel allow and deny", () => {
  assert.equal(R([{ type: "client", operator: "allow-only", values: ["acme"] }], { clientId: "acme" }).results[0].status, "pass");
  assert.equal(R([{ type: "client", operator: "allow-only", values: ["acme"] }], { clientId: "other" }).results[0].status, "fail");
  assert.equal(R([{ type: "client", operator: "deny", values: ["acme"] }], { clientId: "other" }).results[0].status, "pass");
  assert.equal(R([{ type: "platform", operator: "allow-only", values: ["instagram"] }], { platforms: ["instagram", "youtube"] }).results[0].status, "fail");
  assert.equal(R([{ type: "distribution-channel", operator: "deny", values: ["broadcast"] }], { distributionChannels: ["paid-social"] }).results[0].status, "pass");
});

test("restrictions: term dates", () => {
  assert.equal(R([{ type: "term-distribution-end", operator: "ends-on-or-before", values: ["2027-01-01"] }], { distributionEndDate: "2026-06-01" }).results[0].status, "pass");
  assert.equal(R([{ type: "term-distribution-end", operator: "ends-on-or-before", values: ["2027-01-01"] }], { distributionEndDate: "2028-01-01" }).results[0].status, "fail");
  assert.equal(R([{ type: "term-production", operator: "starts-on-or-after", values: ["2026-01-01"] }], { productionDate: "2025-12-31" }).results[0].status, "fail");
  assert.equal(R([{ type: "term-distribution-end", operator: "ends-on-or-before", values: ["2026-02-30"] }], { distributionEndDate: "2026-01-01" }).results[0].status, "invalid");
  assert.equal(R([{ type: "term-distribution-end", operator: "ends-on-or-before", values: ["2027-01-01"] }], { distributionEndDate: "2026-13-01" }).results[0].status, "not-evaluable");
});

test("restrictions: attribution required", () => {
  const attr = [{ type: "attribution", operator: "required", values: ["Music by X"] }];
  assert.equal(R(attr, { attributionConfirmed: true, attributionText: "Music by X" }).results[0].status, "pass");
  assert.equal(R(attr, { attributionConfirmed: true, attributionText: "Other" }).results[0].status, "fail");
  assert.equal(R(attr, { attributionConfirmed: false, attributionText: "Music by X" }).results[0].status, "fail");
  assert.equal(R(attr, {}).results[0].status, "not-evaluable");
});

test("restrictions: missing/malformed context fails closed (incl deny)", () => {
  assert.equal(R([{ type: "client", operator: "allow-only", values: ["acme"] }], undefined).results[0].status, "not-evaluable");
  assert.equal(R([{ type: "client", operator: "deny", values: ["acme"] }], {}).results[0].status, "not-evaluable");
  assert.equal(R([{ type: "client", operator: "allow-only", values: ["acme"] }], { clientId: "  " }).results[0].status, "not-evaluable");
  assert.equal(R([{ type: "client", operator: "allow-only", values: ["acme"] }], { clientId: 42 }).results[0].status, "not-evaluable");
  assert.equal(R([{ type: "client", operator: "allow-only", values: ["acme"] }], { bogusField: 1, clientId: "acme" }).results[0].status, "not-evaluable");
});

test("restrictions: appliesToUses absent=all, invalid fails closed, disjoint not-applicable", () => {
  // absent -> applies to required use -> evaluated
  assert.equal(R([{ type: "client", operator: "allow-only", values: ["acme"] }], { clientId: "other" }).results[0].status, "fail");
  // present valid but disjoint -> not-applicable
  const disjoint = R([{ type: "client", operator: "allow-only", values: ["acme"], appliesToUses: ["personal"] }], { clientId: "other" });
  assert.equal(disjoint.results[0].status, "not-applicable");
  assert.deepEqual(disjoint.errors, []);
  // present empty / invalid / duplicate -> invalid
  assert.equal(R([{ type: "client", operator: "allow-only", values: ["acme"], appliesToUses: [] }], { clientId: "acme" }).results[0].status, "invalid");
  assert.equal(R([{ type: "client", operator: "allow-only", values: ["acme"], appliesToUses: ["bogus-use"] }], { clientId: "acme" }).results[0].status, "invalid");
  assert.equal(R([{ type: "client", operator: "allow-only", values: ["acme"], appliesToUses: ["personal", "personal"] }], { clientId: "acme" }).results[0].status, "invalid");
  assert.equal(R([{ type: "client", operator: "allow-only", values: ["acme"], appliesToUses: "personal" }], { clientId: "acme" }).results[0].status, "invalid");
});

test("restrictions: manual-review is a permanent blocker with no bypass", () => {
  const mr = [{ type: "other", operator: "manual-review", values: ["human must review"], reviewedBy: "someone", attestation: "done" }];
  const r = R(mr, { clientId: "acme" });
  assert.equal(r.results[0].status, "fail");
  assert.ok(r.errors.some(e => e.includes("permanent blocker")));
  // even with full context it still blocks
  assert.equal(R(mr, undefined).results[0].status, "fail");
});

test("restrictions: malformed entries invalid (string entry, unknown type/operator, duplicate values)", () => {
  assert.equal(R(["territory: US only"], { territories: ["US"] }).results[0].status, "invalid");
  assert.equal(R([{ type: "bogus", operator: "allow-only", values: ["x"] }], {}).results[0].status, "invalid");
  assert.equal(R([{ type: "client", operator: "required", values: ["x"] }], {}).results[0].status, "invalid");
  assert.equal(R([{ type: "territory", operator: "allow-only", values: ["US", "us"] }], { territories: ["US"] }).results[0].status, "invalid");
  assert.equal(R([{ type: "client", operator: "allow-only", values: [] }], {}).results[0].status, "invalid");
});

test("restrictions: contradictory restrictions both evaluated, asset fails naming failure", () => {
  const r = R([
    { type: "territory", operator: "allow-only", values: ["GB"] },
    { type: "territory", operator: "allow-only", values: ["DE"] }
  ], { territories: ["GB"] });
  assert.equal(r.results[0].status, "pass");
  assert.equal(r.results[1].status, "fail");
  assert.ok(r.errors.length >= 1);
});

test("validate-rights: restricted visual asset fails final, passes with satisfying context", async () => {
  const testDir = await setupTestDir();
  await writeFile(join(testDir, "logo.svg"), "<svg></svg>");
  const visualAssets = [{
    assetId: "vis-1", filePath: "logo.svg", permittedUses: ["commercial-advertising"],
    verificationEvidence: [{ type: "original-work", review: { evidenceExaminedAttestation: true } }],
    restrictions: [{ type: "territory", operator: "allow-only", values: ["US", "GB"] }]
  }];
  const spec = makeProductionSpec([], [{ assetId: "vis-1" }]);
  await writeFile(join(testDir, "spec.json"), JSON.stringify(spec));
  await writeFile(join(testDir, "catalog.json"), JSON.stringify(makeAudioCatalog([])));
  await writeFile(join(testDir, "provenance.json"), JSON.stringify({ schemaVersion: "1.0", assets: visualAssets.map(a => ({ ...a, kind: "image", sample: false })) }));

  const failResult = await validateRights({
    productionSpecPath: join(testDir, "spec.json"), audioCataloguePath: join(testDir, "catalog.json"),
    visualProvenancePath: join(testDir, "provenance.json"), requiredPermittedUses: REQ,
    deliveryMode: "final", developmentOverride: false, productionContext: { territories: ["WORLDWIDE"] }
  });
  assert.equal(failResult.passed, false);
  assert.equal(failResult.visualResults[0].restrictionResults[0].status, "fail");

  const passResult = await validateRights({
    productionSpecPath: join(testDir, "spec.json"), audioCataloguePath: join(testDir, "catalog.json"),
    visualProvenancePath: join(testDir, "provenance.json"), requiredPermittedUses: REQ,
    deliveryMode: "final", developmentOverride: false, productionContext: { territories: ["US"] }
  });
  assert.equal(passResult.passed, true);
});