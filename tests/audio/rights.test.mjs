import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";

import {
  SUPPORTED_POLICY_SCHEMA_VERSION,
  VisualSkillsRightsError,
  evaluateAudioRights
} from "../../scripts/audio/rights.mjs";

/**
 * Load the actual audio policy from config file.
 * This ensures all required fields are present with valid values.
 */
async function loadTestPolicy() {
  const policyPath = path.join(process.cwd(), "config/audio-policy.json");
  const content = await readFile(policyPath, "utf8");
  return JSON.parse(content);
}

let TEST_POLICY = null;

async function getTestPolicy() {
  if (!TEST_POLICY) {
    TEST_POLICY = await loadTestPolicy();
  }
  return TEST_POLICY;
}

/**
 * Create a minimal valid catalog asset
 */
function makeAsset(overrides = {}) {
  const baseHash = "a".repeat(64);
  return {
    assetId: "vsa-" + "a".repeat(32),
    sourceId: "test-source",
    relativePath: "track.wav",
    fileName: "track.wav",
    extension: "wav",
    fileSizeBytes: 1024,
    sha256: baseHash,
    classification: { kind: null, category: null, subcategory: null, tags: [], method: "unclassified" },
    selectionStatus: "candidate",
    rightsStatus: "unknown",
    permittedUses: [],
    rightsResolution: { evaluated: false, declarationIds: [], verificationBasis: null },
    ...overrides
  };
}

/**
 * Create a valid catalog
 */
function makeCatalog(assets = []) {
  return {
    catalogSchemaVersion: "1.0",
    assetCount: assets.length,
    sourceIds: ["test-source"],
    assets,
    duplicateGroups: []
  };
}

/**
 * Create a minimal valid production context
 */
function makeProductionContext(overrides = {}) {
  return {
    requestedUses: ["internal-testing"],
    clientId: null,
    territories: null,
    platforms: null,
    distributionChannels: null,
    productionDate: null,
    distributionStartDate: null,
    distributionEndDate: null,
    attributionConfirmed: null,
    attributionText: null,
    developmentContext: null,
    rightsDeclarations: [],
    assetGroupsByAssetId: {},
    ...overrides
  };
}

/**
 * Create a valid declaration
 */
function makeDeclaration(overrides = {}) {
  const baseHash = "a".repeat(64);
  return {
    declarationId: "decl-1",
    scope: "asset",
    scopeReference: baseHash,
    declaredBy: "Test User",
    declaredByRole: "Owner",
    declaredByOrganization: "Test Org",
    dateDeclared: "2026-01-01",
    verificationBasis: "user-declaration",
    evidenceType: "user-attestation",
    evidenceReference: "test-attestation-1",
    permittedUses: ["internal-testing"],
    limitations: [],
    restricted: false,
    exclusions: [],
    attributionMatch: "exact",
    ...overrides
  };
}

test("evaluateAudioRights: SUPPORTED_POLICY_SCHEMA_VERSION is 1.9", () => {
  assert.equal(SUPPORTED_POLICY_SCHEMA_VERSION, "1.9");
});

test("evaluateAudioRights: minimal valid inputs produce verified asset with permitted use", async () => {
  const policy = await getTestPolicy();
  const asset = makeAsset({ sha256: "a".repeat(64) });
  const catalog = makeCatalog([asset]);
  const ctx = makeProductionContext({
    rightsDeclarations: [makeDeclaration({ scopeReference: "a".repeat(64) })]
  });

  const result = evaluateAudioRights(catalog, policy, ctx);

  assert.equal(result.assets.length, 1);
  const evaluatedAsset = result.assets[0];
  assert.equal(evaluatedAsset.rightsStatus, "verified");
  assert.deepEqual(evaluatedAsset.permittedUses, ["internal-testing"]);
  assert.ok(evaluatedAsset.rightsResolution.evaluated);
  assert.deepEqual(evaluatedAsset.rightsResolution.declarationIds, ["decl-1"]);
  assert.equal(evaluatedAsset.rightsResolution.verificationBasis, "user-declaration");
  assert.ok(evaluatedAsset.productionEligibility["internal-testing"].eligible);
});

test("evaluateAudioRights: no declarations -> unknown rightsStatus but evaluated true", async () => {
  const policy = await getTestPolicy();
  const asset = makeAsset();
  const catalog = makeCatalog([asset]);
  const ctx = makeProductionContext();

  const result = evaluateAudioRights(catalog, policy, ctx);

  assert.equal(result.assets[0].rightsStatus, "unknown");
  assert.deepEqual(result.assets[0].permittedUses, []);
  assert.ok(result.assets[0].rightsResolution.evaluated);
  assert.deepEqual(result.assets[0].rightsResolution.declarationIds, []);
});

test("evaluateAudioRights: asset scope declaration covers matching hash", async () => {
  const policy = await getTestPolicy();
  const hash = "b".repeat(64);
  const asset = makeAsset({ sha256: hash });
  const catalog = makeCatalog([asset]);
  const ctx = makeProductionContext({
    rightsDeclarations: [makeDeclaration({ scope: "asset", scopeReference: hash, permittedUses: ["commercial-advertising"] })]
  });

  const result = evaluateAudioRights(catalog, policy, ctx);
  assert.equal(result.assets[0].rightsStatus, "verified");
  assert.deepEqual(result.assets[0].permittedUses, ["commercial-advertising"]);
});

test("evaluateAudioRights: asset scope declaration does NOT cover non-matching hash", async () => {
  const policy = await getTestPolicy();
  const asset = makeAsset({ sha256: "a".repeat(64) });
  const catalog = makeCatalog([asset]);
  const ctx = makeProductionContext({
    rightsDeclarations: [makeDeclaration({ scope: "asset", scopeReference: "b".repeat(64), permittedUses: ["commercial-advertising"] })]
  });

  const result = evaluateAudioRights(catalog, policy, ctx);
  assert.equal(result.assets[0].rightsStatus, "unknown");
  assert.deepEqual(result.assets[0].permittedUses, []);
});

test("evaluateAudioRights: source scope with valid inventorySnapshot covering hash", async () => {
  const policy = await getTestPolicy();
  const hash = "c".repeat(64);
  const asset = makeAsset({ sha256: hash, sourceId: "my-source" });
  const catalog = makeCatalog([asset]);
  const ctx = makeProductionContext({
    rightsDeclarations: [{
      ...makeDeclaration(),
      scope: "source",
      scopeReference: "my-source",
      inventorySnapshot: [hash],
      permittedUses: ["commercial-content"]
    }]
  });

  const result = evaluateAudioRights(catalog, policy, ctx);
  assert.equal(result.assets[0].rightsStatus, "verified");
  assert.deepEqual(result.assets[0].permittedUses, ["commercial-content"]);
});

test("evaluateAudioRights: source scope with valid inventorySnapshot NOT covering hash -> unknown", async () => {
  const policy = await getTestPolicy();
  const asset = makeAsset({ sha256: "a".repeat(64), sourceId: "my-source" });
  const catalog = makeCatalog([asset]);
  const ctx = makeProductionContext({
    rightsDeclarations: [{
      ...makeDeclaration(),
      scope: "source",
      scopeReference: "my-source",
      inventorySnapshot: ["b".repeat(64)],
      permittedUses: ["commercial-content"]
    }]
  });

  const result = evaluateAudioRights(catalog, policy, ctx);
  assert.equal(result.assets[0].rightsStatus, "unknown");
  assert.deepEqual(result.assets[0].permittedUses, []);
  const diag = result.assets[0].rightsDiagnostics.find(d => d.code === "hash-not-covered");
  assert.ok(diag, "Expected hash-not-covered diagnostic");
});

test("evaluateAudioRights: source scope with invalid inventorySnapshot -> review", async () => {
  const policy = await getTestPolicy();
  const asset = makeAsset({ sourceId: "my-source" });
  const catalog = makeCatalog([asset]);
  const ctx = makeProductionContext({
    rightsDeclarations: [{
      ...makeDeclaration(),
      scope: "source",
      scopeReference: "my-source",
      inventorySnapshot: "not-an-array",
      permittedUses: ["commercial-content"]
    }]
  });

  const result = evaluateAudioRights(catalog, policy, ctx);
  assert.equal(result.assets[0].rightsStatus, "review");
  assert.deepEqual(result.assets[0].permittedUses, []);
  const diag = result.assets[0].rightsDiagnostics.find(d => d.code === "coverage-undeterminable");
  assert.ok(diag, "Expected coverage-undeterminable diagnostic");
});

test("evaluateAudioRights: assetGroup scope with valid inventorySnapshot covering hash", async () => {
  const policy = await getTestPolicy();
  const hash = "d".repeat(64);
  const asset = makeAsset({ sha256: hash });
  const catalog = makeCatalog([asset]);
  const ctx = makeProductionContext({
    rightsDeclarations: [{
      ...makeDeclaration(),
      scope: "assetGroup",
      scopeReference: "group-1",
      inventorySnapshot: [hash],
      permittedUses: ["client-work"]
    }],
    assetGroupsByAssetId: { [asset.assetId]: ["group-1"] }
  });

  const result = evaluateAudioRights(catalog, policy, ctx);
  assert.equal(result.assets[0].rightsStatus, "verified");
  assert.deepEqual(result.assets[0].permittedUses, ["client-work"]);
});

test("evaluateAudioRights: assetGroup scope requires assetGroupsByAssetId when undefined", async () => {
  const policy = await getTestPolicy();
  const asset = makeAsset();
  const catalog = makeCatalog([asset]);
  const ctx = makeProductionContext({
    assetGroupsByAssetId: undefined,
    rightsDeclarations: [{
      ...makeDeclaration(),
      scope: "assetGroup",
      scopeReference: "group-1",
      inventorySnapshot: ["a".repeat(64)],
      permittedUses: ["client-work"]
    }]
  });

  await assert.rejects(
    async () => evaluateAudioRights(catalog, policy, ctx),
    (err) => err instanceof VisualSkillsRightsError && err.code === "INVALID_PRODUCTION_CONTEXT"
  );
});

test("evaluateAudioRights: restricted true takes precedence over everything", async () => {
  const policy = await getTestPolicy();
  const asset = makeAsset({ sha256: "a".repeat(64) });
  const catalog = makeCatalog([asset]);
  const ctx = makeProductionContext({
    rightsDeclarations: [
      makeDeclaration({ scopeReference: "a".repeat(64), permittedUses: ["commercial-advertising"] }),
      { ...makeDeclaration(), declarationId: "decl-restricted", scopeReference: "a".repeat(64), restricted: true, permittedUses: ["internal-testing"] }
    ]
  });

  const result = evaluateAudioRights(catalog, policy, ctx);
  assert.equal(result.assets[0].rightsStatus, "restricted");
  assert.deepEqual(result.assets[0].permittedUses, []);
  const diag = result.assets[0].rightsDiagnostics.find(d => d.code === "explicitly-restricted");
  assert.ok(diag, "Expected explicitly-restricted diagnostic");
});

test("evaluateAudioRights: valid exclusion match restricts asset", async () => {
  const policy = await getTestPolicy();
  const hash = "a".repeat(64);
  const asset = makeAsset({ sha256: hash });
  const catalog = makeCatalog([asset]);
  const ctx = makeProductionContext({
    rightsDeclarations: [{
      ...makeDeclaration(),
      declarationId: "decl-exclusion",
      scopeReference: hash,
      exclusions: [hash],
      permittedUses: ["commercial-advertising"]
    }]
  });

  const result = evaluateAudioRights(catalog, policy, ctx);
  assert.equal(result.assets[0].rightsStatus, "restricted");
  assert.deepEqual(result.assets[0].permittedUses, []);
  const diag = result.assets[0].rightsDiagnostics.find(d => d.code === "explicitly-restricted");
  assert.ok(diag, "Expected explicitly-restricted diagnostic");
});

test("evaluateAudioRights: invalid exclusion entry makes declaration invalid -> review", async () => {
  const policy = await getTestPolicy();
  const hash = "a".repeat(64);
  const asset = makeAsset({ sha256: hash });
  const catalog = makeCatalog([asset]);
  const ctx = makeProductionContext({
    rightsDeclarations: [{
      ...makeDeclaration(),
      declarationId: "decl-bad-exclusion",
      scopeReference: hash,
      exclusions: ["not-a-valid-hash"],
      permittedUses: ["commercial-advertising"]
    }]
  });

  const result = evaluateAudioRights(catalog, policy, ctx);
  assert.equal(result.assets[0].rightsStatus, "review");
  const diag = result.assets[0].rightsDiagnostics.find(d => d.code === "declaration-invalid-coverage-uncertain");
  assert.ok(diag, "Expected declaration-invalid-coverage-uncertain diagnostic");
});

test("evaluateAudioRights: permission intersection across multiple valid covering declarations", async () => {
  const policy = await getTestPolicy();
  const hash = "a".repeat(64);
  const asset = makeAsset({ sha256: hash });
  const catalog = makeCatalog([asset]);
  const ctx = makeProductionContext({
    requestedUses: ["commercial-advertising", "client-work", "paid-social-advertising"],
    rightsDeclarations: [
      { ...makeDeclaration(), declarationId: "decl-1", scopeReference: hash, permittedUses: ["commercial-advertising", "client-work"] },
      { ...makeDeclaration(), declarationId: "decl-2", scopeReference: hash, permittedUses: ["commercial-advertising", "paid-social-advertising"] }
    ]
  });

  const result = evaluateAudioRights(catalog, policy, ctx);
  assert.equal(result.assets[0].rightsStatus, "verified");
  assert.deepEqual(result.assets[0].permittedUses, ["commercial-advertising"]);
  const diag = result.assets[0].rightsDiagnostics.find(d => d.code === "permission-not-common");
  assert.ok(diag, "Expected permission-not-common diagnostic");
  assert.deepEqual(diag.missingUses.sort(), ["client-work", "paid-social-advertising"].sort());
});

test("evaluateAudioRights: empty intersection stays verified but no eligible uses", async () => {
  const policy = await getTestPolicy();
  const hash = "a".repeat(64);
  const asset = makeAsset({ sha256: hash });
  const catalog = makeCatalog([asset]);
  const ctx = makeProductionContext({
    requestedUses: ["commercial-advertising", "client-work"],
    rightsDeclarations: [
      { ...makeDeclaration(), declarationId: "decl-1", scopeReference: hash, permittedUses: ["commercial-advertising"] },
      { ...makeDeclaration(), declarationId: "decl-2", scopeReference: hash, permittedUses: ["client-work"] }
    ]
  });

  const result = evaluateAudioRights(catalog, policy, ctx);
  assert.equal(result.assets[0].rightsStatus, "verified");
  assert.deepEqual(result.assets[0].permittedUses, []);
});

test("evaluateAudioRights: allow-only client limitation passes when clientId matches", async () => {
  const policy = await getTestPolicy();
  const hash = "a".repeat(64);
  const asset = makeAsset({ sha256: hash });
  const catalog = makeCatalog([asset]);
  const ctx = makeProductionContext({
    requestedUses: ["commercial-advertising"],
    clientId: "client-123",
    rightsDeclarations: [{
      ...makeDeclaration(),
      scopeReference: hash,
      permittedUses: ["commercial-advertising"],
      limitations: [{ type: "client", operator: "allow-only", appliesToUses: ["commercial-advertising"], values: ["client-123"] }]
    }]
  });

  const result = evaluateAudioRights(catalog, policy, ctx);
  assert.equal(result.assets[0].rightsStatus, "verified");
  assert.ok(result.assets[0].productionEligibility["commercial-advertising"].eligible);
});

test("evaluateAudioRights: allow-only client limitation fails when clientId not in list", async () => {
  const policy = await getTestPolicy();
  const hash = "a".repeat(64);
  const asset = makeAsset({ sha256: hash });
  const catalog = makeCatalog([asset]);
  const ctx = makeProductionContext({
    requestedUses: ["commercial-advertising"],
    clientId: "other-client",
    rightsDeclarations: [{
      ...makeDeclaration(),
      scopeReference: hash,
      permittedUses: ["commercial-advertising"],
      limitations: [{ type: "client", operator: "allow-only", appliesToUses: ["commercial-advertising"], values: ["client-123"] }]
    }]
  });

  const result = evaluateAudioRights(catalog, policy, ctx);
  assert.equal(result.assets[0].rightsStatus, "verified");
  assert.ok(!result.assets[0].productionEligibility["commercial-advertising"].eligible);
  const reasons = result.assets[0].productionEligibility["commercial-advertising"].reasons;
  assert.ok(reasons.some(r => r.code === "limitation-not-satisfied"));
});

test("evaluateAudioRights: allow-only client limitation fails closed when clientId missing", async () => {
  const policy = await getTestPolicy();
  const hash = "a".repeat(64);
  const asset = makeAsset({ sha256: hash });
  const catalog = makeCatalog([asset]);
  const ctx = makeProductionContext({
    requestedUses: ["commercial-advertising"],
    clientId: null,
    rightsDeclarations: [{
      ...makeDeclaration(),
      scopeReference: hash,
      permittedUses: ["commercial-advertising"],
      limitations: [{ type: "client", operator: "allow-only", appliesToUses: ["commercial-advertising"], values: ["client-123"] }]
    }]
  });

  const result = evaluateAudioRights(catalog, policy, ctx);
  assert.ok(!result.assets[0].productionEligibility["commercial-advertising"].eligible);
  const reasons = result.assets[0].productionEligibility["commercial-advertising"].reasons;
  assert.ok(reasons.some(r => r.code === "limitation-not-evaluable"));
});

test("evaluateAudioRights: deny client limitation fails when clientId in deny list", async () => {
  const policy = await getTestPolicy();
  const hash = "a".repeat(64);
  const asset = makeAsset({ sha256: hash });
  const catalog = makeCatalog([asset]);
  const ctx = makeProductionContext({
    requestedUses: ["commercial-advertising"],
    clientId: "blocked-client",
    rightsDeclarations: [{
      ...makeDeclaration(),
      scopeReference: hash,
      permittedUses: ["commercial-advertising"],
      limitations: [{ type: "client", operator: "deny", appliesToUses: ["commercial-advertising"], values: ["blocked-client"] }]
    }]
  });

  const result = evaluateAudioRights(catalog, policy, ctx);
  assert.ok(!result.assets[0].productionEligibility["commercial-advertising"].eligible);
});

test("evaluateAudioRights: allow-only territory with WORLDWIDE passes any territories", async () => {
  const policy = await getTestPolicy();
  const hash = "a".repeat(64);
  const asset = makeAsset({ sha256: hash });
  const catalog = makeCatalog([asset]);
  const ctx = makeProductionContext({
    requestedUses: ["commercial-advertising"],
    territories: ["US", "GB", "DE"],
    rightsDeclarations: [{
      ...makeDeclaration(),
      scopeReference: hash,
      permittedUses: ["commercial-advertising"],
      limitations: [{ type: "territory", operator: "allow-only", appliesToUses: ["commercial-advertising"], values: ["WORLDWIDE"] }]
    }]
  });

  const result = evaluateAudioRights(catalog, policy, ctx);
  assert.ok(result.assets[0].productionEligibility["commercial-advertising"].eligible);
});

test("evaluateAudioRights: allow-only territory with country codes fails for non-listed", async () => {
  const policy = await getTestPolicy();
  const hash = "a".repeat(64);
  const asset = makeAsset({ sha256: hash });
  const catalog = makeCatalog([asset]);
  const ctx = makeProductionContext({
    requestedUses: ["commercial-advertising"],
    territories: ["US", "FR"],
    rightsDeclarations: [{
      ...makeDeclaration(),
      scopeReference: hash,
      permittedUses: ["commercial-advertising"],
      limitations: [{ type: "territory", operator: "allow-only", appliesToUses: ["commercial-advertising"], values: ["US", "GB"] }]
    }]
  });

  const result = evaluateAudioRights(catalog, policy, ctx);
  assert.ok(!result.assets[0].productionEligibility["commercial-advertising"].eligible);
});

test("evaluateAudioRights: deny territory fails when territory in deny list", async () => {
  const policy = await getTestPolicy();
  const hash = "a".repeat(64);
  const asset = makeAsset({ sha256: hash });
  const catalog = makeCatalog([asset]);
  const ctx = makeProductionContext({
    requestedUses: ["commercial-advertising"],
    territories: ["US", "CN"],
    rightsDeclarations: [{
      ...makeDeclaration(),
      scopeReference: hash,
      permittedUses: ["commercial-advertising"],
      limitations: [{ type: "territory", operator: "deny", appliesToUses: ["commercial-advertising"], values: ["CN"] }]
    }]
  });

  const result = evaluateAudioRights(catalog, policy, ctx);
  assert.ok(!result.assets[0].productionEligibility["commercial-advertising"].eligible);
});

test("evaluateAudioRights: WORLDWIDE in deny list makes declaration invalid -> review", async () => {
  const policy = await getTestPolicy();
  const hash = "a".repeat(64);
  const asset = makeAsset({ sha256: hash });
  const catalog = makeCatalog([asset]);
  const ctx = makeProductionContext({
    requestedUses: ["commercial-advertising"],
    territories: ["US"],
    rightsDeclarations: [{
      ...makeDeclaration(),
      scopeReference: hash,
      permittedUses: ["commercial-advertising"],
      limitations: [{ type: "territory", operator: "deny", appliesToUses: ["commercial-advertising"], values: ["WORLDWIDE"] }]
    }]
  });

  const result = evaluateAudioRights(catalog, policy, ctx);
  assert.equal(result.assets[0].rightsStatus, "review");
});

test("evaluateAudioRights: attribution limitation passes with exact match", async () => {
  const policy = await getTestPolicy();
  const hash = "a".repeat(64);
  const asset = makeAsset({ sha256: hash });
  const catalog = makeCatalog([asset]);
  const ctx = makeProductionContext({
    requestedUses: ["commercial-advertising"],
    attributionConfirmed: true,
    attributionText: "© 2026 Test Corp",
    rightsDeclarations: [{
      ...makeDeclaration(),
      scopeReference: hash,
      permittedUses: ["commercial-advertising"],
      limitations: [{ type: "attribution", operator: "required", appliesToUses: ["commercial-advertising"], values: ["© 2026 Test Corp"] }],
      attributionMatch: "exact"
    }]
  });

  const result = evaluateAudioRights(catalog, policy, ctx);
  assert.ok(result.assets[0].productionEligibility["commercial-advertising"].eligible);
});

test("evaluateAudioRights: attribution limitation fails with case mismatch on exact", async () => {
  const policy = await getTestPolicy();
  const hash = "a".repeat(64);
  const asset = makeAsset({ sha256: hash });
  const catalog = makeCatalog([asset]);
  const ctx = makeProductionContext({
    requestedUses: ["commercial-advertising"],
    attributionConfirmed: true,
    attributionText: "© 2026 test corp",
    rightsDeclarations: [{
      ...makeDeclaration(),
      scopeReference: hash,
      permittedUses: ["commercial-advertising"],
      limitations: [{ type: "attribution", operator: "required", appliesToUses: ["commercial-advertising"], values: ["© 2026 Test Corp"] }],
      attributionMatch: "exact"
    }]
  });

  const result = evaluateAudioRights(catalog, policy, ctx);
  assert.ok(!result.assets[0].productionEligibility["commercial-advertising"].eligible);
});

test("evaluateAudioRights: attribution limitation passes with case-insensitive match", async () => {
  const policy = await getTestPolicy();
  const hash = "a".repeat(64);
  const asset = makeAsset({ sha256: hash });
  const catalog = makeCatalog([asset]);
  const ctx = makeProductionContext({
    requestedUses: ["commercial-advertising"],
    attributionConfirmed: true,
    attributionText: "© 2026 test corp",
    rightsDeclarations: [{
      ...makeDeclaration(),
      scopeReference: hash,
      permittedUses: ["commercial-advertising"],
      limitations: [{ type: "attribution", operator: "required", appliesToUses: ["commercial-advertising"], values: ["© 2026 Test Corp"] }],
      attributionMatch: "case-insensitive"
    }]
  });

  const result = evaluateAudioRights(catalog, policy, ctx);
  assert.ok(result.assets[0].productionEligibility["commercial-advertising"].eligible);
});

test("evaluateAudioRights: attribution limitation fails when attributionConfirmed false", async () => {
  const policy = await getTestPolicy();
  const hash = "a".repeat(64);
  const asset = makeAsset({ sha256: hash });
  const catalog = makeCatalog([asset]);
  const ctx = makeProductionContext({
    requestedUses: ["commercial-advertising"],
    attributionConfirmed: false,
    attributionText: "© 2026 Test Corp",
    rightsDeclarations: [{
      ...makeDeclaration(),
      scopeReference: hash,
      permittedUses: ["commercial-advertising"],
      limitations: [{ type: "attribution", operator: "required", appliesToUses: ["commercial-advertising"], values: ["© 2026 Test Corp"] }]
    }]
  });

  const result = evaluateAudioRights(catalog, policy, ctx);
  assert.ok(!result.assets[0].productionEligibility["commercial-advertising"].eligible);
});

test("evaluateAudioRights: attribution limitation fails when attributionText missing", async () => {
  const policy = await getTestPolicy();
  const hash = "a".repeat(64);
  const asset = makeAsset({ sha256: hash });
  const catalog = makeCatalog([asset]);
  const ctx = makeProductionContext({
    requestedUses: ["commercial-advertising"],
    attributionConfirmed: true,
    attributionText: null,
    rightsDeclarations: [{
      ...makeDeclaration(),
      scopeReference: hash,
      permittedUses: ["commercial-advertising"],
      limitations: [{ type: "attribution", operator: "required", appliesToUses: ["commercial-advertising"], values: ["© 2026 Test Corp"] }]
    }]
  });

  const result = evaluateAudioRights(catalog, policy, ctx);
  assert.ok(!result.assets[0].productionEligibility["commercial-advertising"].eligible);
});

test("evaluateAudioRights: term-production limitation passes when productionDate >= start", async () => {
  const policy = await getTestPolicy();
  const hash = "a".repeat(64);
  const asset = makeAsset({ sha256: hash });
  const catalog = makeCatalog([asset]);
  const ctx = makeProductionContext({
    requestedUses: ["commercial-advertising"],
    productionDate: "2026-06-15",
    rightsDeclarations: [{
      ...makeDeclaration(),
      scopeReference: hash,
      permittedUses: ["commercial-advertising"],
      limitations: [{ type: "term-production", operator: "starts-on-or-after", appliesToUses: ["commercial-advertising"], values: ["2026-01-01"] }]
    }]
  });

  const result = evaluateAudioRights(catalog, policy, ctx);
  assert.ok(result.assets[0].productionEligibility["commercial-advertising"].eligible);
});

test("evaluateAudioRights: term-production limitation fails when productionDate < start", async () => {
  const policy = await getTestPolicy();
  const hash = "a".repeat(64);
  const asset = makeAsset({ sha256: hash });
  const catalog = makeCatalog([asset]);
  const ctx = makeProductionContext({
    requestedUses: ["commercial-advertising"],
    productionDate: "2025-12-31",
    rightsDeclarations: [{
      ...makeDeclaration(),
      scopeReference: hash,
      permittedUses: ["commercial-advertising"],
      limitations: [{ type: "term-production", operator: "starts-on-or-after", appliesToUses: ["commercial-advertising"], values: ["2026-01-01"] }]
    }]
  });

  const result = evaluateAudioRights(catalog, policy, ctx);
  assert.ok(!result.assets[0].productionEligibility["commercial-advertising"].eligible);
});

test("evaluateAudioRights: term-distribution-end limitation passes when endDate <= limit", async () => {
  const policy = await getTestPolicy();
  const hash = "a".repeat(64);
  const asset = makeAsset({ sha256: hash });
  const catalog = makeCatalog([asset]);
  const ctx = makeProductionContext({
    requestedUses: ["commercial-advertising"],
    distributionEndDate: "2026-12-31",
    rightsDeclarations: [{
      ...makeDeclaration(),
      scopeReference: hash,
      permittedUses: ["commercial-advertising"],
      limitations: [{ type: "term-distribution-end", operator: "ends-on-or-before", appliesToUses: ["commercial-advertising"], values: ["2027-01-01"] }]
    }]
  });

  const result = evaluateAudioRights(catalog, policy, ctx);
  assert.ok(result.assets[0].productionEligibility["commercial-advertising"].eligible);
});

test("evaluateAudioRights: term-distribution-end limitation fails when endDate > limit", async () => {
  const policy = await getTestPolicy();
  const hash = "a".repeat(64);
  const asset = makeAsset({ sha256: hash });
  const catalog = makeCatalog([asset]);
  const ctx = makeProductionContext({
    requestedUses: ["commercial-advertising"],
    distributionEndDate: "2027-02-01",
    rightsDeclarations: [{
      ...makeDeclaration(),
      scopeReference: hash,
      permittedUses: ["commercial-advertising"],
      limitations: [{ type: "term-distribution-end", operator: "ends-on-or-before", appliesToUses: ["commercial-advertising"], values: ["2027-01-01"] }]
    }]
  });

  const result = evaluateAudioRights(catalog, policy, ctx);
  assert.ok(!result.assets[0].productionEligibility["commercial-advertising"].eligible);
});

test("evaluateAudioRights: manual-review limitation always fails closed", async () => {
  const policy = await getTestPolicy();
  const hash = "a".repeat(64);
  const asset = makeAsset({ sha256: hash });
  const catalog = makeCatalog([asset]);
  const ctx = makeProductionContext({
    requestedUses: ["modification"],
    rightsDeclarations: [{
      ...makeDeclaration(),
      scopeReference: hash,
      permittedUses: ["modification"],
      limitations: [{ type: "modification", operator: "manual-review", appliesToUses: ["modification"], values: ["requires approval"] }]
    }]
  });

  const result = evaluateAudioRights(catalog, policy, ctx);
  assert.ok(!result.assets[0].productionEligibility["modification"].eligible);
  const reasons = result.assets[0].productionEligibility["modification"].reasons;
  assert.ok(reasons.some(r => r.code === "limitation-not-evaluable"));
});

test("evaluateAudioRights: convenience alias clientRestrictions translated to limitations", async () => {
  const policy = await getTestPolicy();
  const hash = "a".repeat(64);
  const asset = makeAsset({ sha256: hash });
  const catalog = makeCatalog([asset]);
  const ctx = makeProductionContext({
    requestedUses: ["commercial-advertising"],
    clientId: "allowed-client",
    rightsDeclarations: [{
      ...makeDeclaration(),
      scopeReference: hash,
      permittedUses: ["commercial-advertising"],
      clientRestrictions: { allowClientIds: ["allowed-client"] }
    }]
  });

  const result = evaluateAudioRights(catalog, policy, ctx);
  assert.ok(result.assets[0].productionEligibility["commercial-advertising"].eligible);
});

test("evaluateAudioRights: convenience alias territory translated to limitations", async () => {
  const policy = await getTestPolicy();
  const hash = "a".repeat(64);
  const asset = makeAsset({ sha256: hash });
  const catalog = makeCatalog([asset]);
  const ctx = makeProductionContext({
    requestedUses: ["commercial-advertising"],
    territories: ["US"],
    rightsDeclarations: [{
      ...makeDeclaration(),
      scopeReference: hash,
      permittedUses: ["commercial-advertising"],
      territory: { allow: ["US"] }
    }]
  });

  const result = evaluateAudioRights(catalog, policy, ctx);
  assert.ok(result.assets[0].productionEligibility["commercial-advertising"].eligible);
});

test("evaluateAudioRights: convenience alias term translated to limitations", async () => {
  const policy = await getTestPolicy();
  const hash = "a".repeat(64);
  const asset = makeAsset({ sha256: hash });
  const catalog = makeCatalog([asset]);
  const ctx = makeProductionContext({
    requestedUses: ["commercial-advertising"],
    distributionStartDate: "2026-06-15",
    distributionEndDate: "2026-12-31",
    rightsDeclarations: [{
      ...makeDeclaration(),
      scopeReference: hash,
      permittedUses: ["commercial-advertising"],
      term: { startsOn: "2026-01-01", endsOn: "2027-01-01" }
    }]
  });

  const result = evaluateAudioRights(catalog, policy, ctx);
  assert.ok(result.assets[0].productionEligibility["commercial-advertising"].eligible);
});

test("evaluateAudioRights: contradictory alias and limitation fails closed", async () => {
  const policy = await getTestPolicy();
  const hash = "a".repeat(64);
  const asset = makeAsset({ sha256: hash });
  const catalog = makeCatalog([asset]);
  const ctx = makeProductionContext({
    requestedUses: ["commercial-advertising"],
    clientId: "client-a",
    rightsDeclarations: [{
      ...makeDeclaration(),
      scopeReference: hash,
      permittedUses: ["commercial-advertising"],
      clientRestrictions: { allowClientIds: ["client-a"] },
      limitations: [{ type: "client", operator: "allow-only", appliesToUses: ["commercial-advertising"], values: ["client-b"] }]
    }]
  });

  const result = evaluateAudioRights(catalog, policy, ctx);
  assert.ok(!result.assets[0].productionEligibility["commercial-advertising"].eligible);
});

test("evaluateAudioRights: developmentContext internal-testing requires that permission in intersection", async () => {
  const policy = await getTestPolicy();
  const hash = "a".repeat(64);
  const asset = makeAsset({ sha256: hash });
  const catalog = makeCatalog([asset]);
  const ctx = makeProductionContext({
    requestedUses: ["internal-testing"],
    developmentContext: "internal-testing",
    rightsDeclarations: [{
      ...makeDeclaration(),
      scopeReference: hash,
      permittedUses: ["internal-testing"]
    }]
  });

  const result = evaluateAudioRights(catalog, policy, ctx);
  assert.equal(result.assets[0].rightsStatus, "verified");
  assert.ok(result.assets[0].productionEligibility["internal-testing"].eligible);
});

test("evaluateAudioRights: developmentContext internal-testing fails when permission not in intersection", async () => {
  const policy = await getTestPolicy();
  const hash = "a".repeat(64);
  const asset = makeAsset({ sha256: hash });
  const catalog = makeCatalog([asset]);
  const ctx = makeProductionContext({
    requestedUses: ["commercial-advertising", "internal-testing"],
    developmentContext: "internal-testing",
    rightsDeclarations: [{
      ...makeDeclaration(),
      scopeReference: hash,
      permittedUses: ["commercial-advertising"]
    }]
  });

  const result = evaluateAudioRights(catalog, policy, ctx);
  assert.equal(result.assets[0].rightsStatus, "verified");
  // development-context-not-granted appears on the use that IS in effective permittedUses
  const reasons = result.assets[0].productionEligibility["commercial-advertising"].reasons;
  assert.ok(reasons.some(r => r.code === "development-context-not-granted"));
});

test("evaluateAudioRights: developmentContext never overrides unknown/review/restricted", async () => {
  const policy = await getTestPolicy();
  const hash = "a".repeat(64);
  const asset = makeAsset({ sha256: hash });
  const catalog = makeCatalog([asset]);
  const ctx = makeProductionContext({
    requestedUses: ["internal-testing"],
    developmentContext: "internal-testing",
    rightsDeclarations: []
  });

  const result = evaluateAudioRights(catalog, policy, ctx);
  assert.equal(result.assets[0].rightsStatus, "unknown");
  assert.ok(!result.assets[0].productionEligibility["internal-testing"].eligible);
});

test("evaluateAudioRights: multiple assets evaluated independently", async () => {
  const policy = await getTestPolicy();
  const hash1 = "a".repeat(64);
  const hash2 = "b".repeat(64);
  const asset1 = makeAsset({ sha256: hash1, assetId: "vsa-" + "1".repeat(32) });
  const asset2 = makeAsset({ sha256: hash2, assetId: "vsa-" + "2".repeat(32) });
  const catalog = makeCatalog([asset1, asset2]);
  const ctx = makeProductionContext({
    rightsDeclarations: [
      makeDeclaration({ declarationId: "decl-1", scopeReference: hash1, permittedUses: ["commercial-advertising"] }),
      makeDeclaration({ declarationId: "decl-2", scopeReference: hash2, permittedUses: ["client-work"] })
    ]
  });

  const result = evaluateAudioRights(catalog, policy, ctx);
  assert.equal(result.assets[0].rightsStatus, "verified");
  assert.deepEqual(result.assets[0].permittedUses, ["commercial-advertising"]);
  assert.equal(result.assets[1].rightsStatus, "verified");
  assert.deepEqual(result.assets[1].permittedUses, ["client-work"]);
});

test("evaluateAudioRights: does not mutate input catalog", async () => {
  const policy = await getTestPolicy();
  const asset = makeAsset({ sha256: "a".repeat(64) });
  const catalog = makeCatalog([asset]);
  const originalCatalog = JSON.parse(JSON.stringify(catalog));
  const ctx = makeProductionContext({
    rightsDeclarations: [makeDeclaration({ scopeReference: "a".repeat(64) })]
  });

  evaluateAudioRights(catalog, policy, ctx);

  assert.deepEqual(catalog, originalCatalog);
});

test("evaluateAudioRights: does not mutate input policy", async () => {
  const policy = await getTestPolicy();
  const asset = makeAsset();
  const catalog = makeCatalog([asset]);
  const originalPolicy = JSON.parse(JSON.stringify(policy));
  const ctx = makeProductionContext();

  evaluateAudioRights(catalog, policy, ctx);

  assert.deepEqual(policy, originalPolicy);
});

test("evaluateAudioRights: does not mutate input productionContext", async () => {
  const policy = await getTestPolicy();
  const asset = makeAsset();
  const catalog = makeCatalog([asset]);
  const ctx = makeProductionContext();
  const originalCtx = JSON.parse(JSON.stringify(ctx));

  evaluateAudioRights(catalog, policy, ctx);

  assert.deepEqual(ctx, originalCtx);
});

test("evaluateAudioRights: invalid policy schemaVersion throws UNSUPPORTED_POLICY_SCHEMA", async () => {
  const policy = await getTestPolicy();
  const badPolicy = { ...policy, schemaVersion: "999.0" };
  const asset = makeAsset();
  const catalog = makeCatalog([asset]);
  const ctx = makeProductionContext();

  assert.throws(
    () => evaluateAudioRights(catalog, badPolicy, ctx),
    (err) => err instanceof VisualSkillsRightsError && err.code === "UNSUPPORTED_POLICY_SCHEMA"
  );
});

test("evaluateAudioRights: invalid catalog throws INVALID_CATALOG", async () => {
  const policy = await getTestPolicy();
  const ctx = makeProductionContext();

  assert.throws(
    () => evaluateAudioRights(null, policy, ctx),
    (err) => err instanceof VisualSkillsRightsError && err.code === "INVALID_CATALOG"
  );
  assert.throws(
    () => evaluateAudioRights({ assets: "not-array" }, policy, ctx),
    (err) => err instanceof VisualSkillsRightsError && err.code === "INVALID_CATALOG"
  );
});

test("evaluateAudioRights: invalid productionContext throws INVALID_PRODUCTION_CONTEXT", async () => {
  const policy = await getTestPolicy();
  const asset = makeAsset();
  const catalog = makeCatalog([asset]);

  assert.throws(
    () => evaluateAudioRights(catalog, policy, null),
    (err) => err instanceof VisualSkillsRightsError && err.code === "INVALID_PRODUCTION_CONTEXT"
  );
  assert.throws(
    () => evaluateAudioRights(catalog, policy, { requestedUses: [] }),
    (err) => err instanceof VisualSkillsRightsError && err.code === "INVALID_PRODUCTION_CONTEXT"
  );
  assert.throws(
    () => evaluateAudioRights(catalog, policy, { requestedUses: ["invalid-use"] }),
    (err) => err instanceof VisualSkillsRightsError && err.code === "INVALID_PRODUCTION_CONTEXT"
  );
});

test("evaluateAudioRights: rightsEvaluation summary present", async () => {
  const policy = await getTestPolicy();
  const asset = makeAsset({ sha256: "a".repeat(64) });
  const catalog = makeCatalog([asset]);
  const ctx = makeProductionContext({
    rightsDeclarations: [
      makeDeclaration({ declarationId: "decl-1", scopeReference: "a".repeat(64) }),
      { ...makeDeclaration(), declarationId: "decl-2", scope: "source", scopeReference: "src", inventorySnapshot: ["b".repeat(64)] }
    ]
  });

  const result = evaluateAudioRights(catalog, policy, ctx);

  assert.ok(result.rightsEvaluation);
  assert.equal(result.rightsEvaluation.policySchemaVersion, "1.9");
  assert.equal(result.rightsEvaluation.evaluatedAt, null);
  assert.deepEqual(result.rightsEvaluation.requestedUses, ["internal-testing"]);
  assert.equal(result.rightsEvaluation.declarationCount, 2);
  // The second declaration is valid but non-covering (different source), not invalid
  assert.equal(result.rightsEvaluation.invalidDeclarationCount, 0);
});

test("evaluateAudioRights: invalid-coverage-uncertain forces review even with valid covering", async () => {
  const policy = await getTestPolicy();
  const hash = "a".repeat(64);
  const asset = makeAsset({ sha256: hash, sourceId: "src" });
  const catalog = makeCatalog([asset]);
  const ctx = makeProductionContext({
    rightsDeclarations: [
      { ...makeDeclaration(), declarationId: "valid", scopeReference: hash, permittedUses: ["commercial-advertising"] },
      { ...makeDeclaration(), declarationId: "uncertain", scope: "source", scopeReference: "src", inventorySnapshot: "invalid" }
    ]
  });

  const result = evaluateAudioRights(catalog, policy, ctx);
  assert.equal(result.assets[0].rightsStatus, "review");
  assert.deepEqual(result.assets[0].permittedUses, []);
});

test("evaluateAudioRights: valid-non-covering ignored for permissions but restrictions still apply", async () => {
  const policy = await getTestPolicy();
  const hash = "a".repeat(64);
  const asset = makeAsset({ sha256: hash, sourceId: "src" });
  const catalog = makeCatalog([asset]);
  const ctx = makeProductionContext({
    rightsDeclarations: [{
      ...makeDeclaration(),
      declarationId: "non-covering",
      scope: "source",
      scopeReference: "src",
      inventorySnapshot: ["b".repeat(64)],
      restricted: true,
      permittedUses: ["commercial-advertising"]
    }]
  });

  const result = evaluateAudioRights(catalog, policy, ctx);
  assert.equal(result.assets[0].rightsStatus, "restricted");
  assert.deepEqual(result.assets[0].permittedUses, []);
});

test("evaluateAudioRights: independent-review requires both attestations", async () => {
  const policy = await getTestPolicy();
  const hash = "a".repeat(64);
  const asset = makeAsset({ sha256: hash });
  const catalog = makeCatalog([asset]);
  const ctx = makeProductionContext({
    requestedUses: ["commercial-advertising"],
    rightsDeclarations: [{
      ...makeDeclaration(),
      declarationId: "decl-ir",
      verificationBasis: "independent-review",
      evidenceType: "purchase-receipt",
      declaredByOrganization: "Test Org",
      reviewerIdentity: { name: "Reviewer", organization: "Other Org" },
      reviewDate: "2026-01-01",
      reviewScope: "full",
      reviewConclusion: "approved",
      reviewerIndependenceAttested: true,
      evidenceExaminedAttested: true,
      scopeReference: hash,
      permittedUses: ["commercial-advertising"]
    }]
  });

  const result = evaluateAudioRights(catalog, policy, ctx);
  assert.equal(result.assets[0].rightsStatus, "verified");
  assert.equal(result.assets[0].rightsResolution.verificationBasis, "independent-review");
});

test("evaluateAudioRights: independent-review fails when reviewer org matches declarer org -> review", async () => {
  const policy = await getTestPolicy();
  const hash = "a".repeat(64);
  const asset = makeAsset({ sha256: hash });
  const catalog = makeCatalog([asset]);
  const ctx = makeProductionContext({
    requestedUses: ["commercial-advertising"],
    rightsDeclarations: [{
      ...makeDeclaration(),
      declarationId: "decl-ir",
      verificationBasis: "independent-review",
      evidenceType: "purchase-receipt",
      declaredByOrganization: "Same Org",
      reviewerIdentity: { name: "Reviewer", organization: "Same Org" },
      reviewDate: "2026-01-01",
      reviewScope: "full",
      reviewConclusion: "approved",
      reviewerIndependenceAttested: true,
      evidenceExaminedAttested: true,
      scopeReference: hash,
      permittedUses: ["commercial-advertising"]
    }]
  });

  const result = evaluateAudioRights(catalog, policy, ctx);
  assert.equal(result.assets[0].rightsStatus, "review");
});

test("evaluateAudioRights: independent-review fails when attestations missing -> review", async () => {
  const policy = await getTestPolicy();
  const hash = "a".repeat(64);
  const asset = makeAsset({ sha256: hash });
  const catalog = makeCatalog([asset]);
  const ctx = makeProductionContext({
    requestedUses: ["commercial-advertising"],
    rightsDeclarations: [{
      ...makeDeclaration(),
      declarationId: "decl-ir",
      verificationBasis: "independent-review",
      evidenceType: "purchase-receipt",
      reviewerIdentity: { name: "Reviewer", organization: "Other Org" },
      reviewDate: "2026-01-01",
      reviewScope: "full",
      reviewConclusion: "approved",
      reviewerIndependenceAttested: false,
      evidenceExaminedAttested: true,
      scopeReference: hash,
      permittedUses: ["commercial-advertising"]
    }]
  });

  const result = evaluateAudioRights(catalog, policy, ctx);
  assert.equal(result.assets[0].rightsStatus, "review");
});

test("evaluateAudioRights: user-declaration reported as user-declaration basis", async () => {
  const policy = await getTestPolicy();
  const hash = "a".repeat(64);
  const asset = makeAsset({ sha256: hash });
  const catalog = makeCatalog([asset]);
  const ctx = makeProductionContext({
    requestedUses: ["commercial-advertising"],
    rightsDeclarations: [
      { ...makeDeclaration(), declarationId: "decl-1", verificationBasis: "user-declaration", scopeReference: hash, permittedUses: ["commercial-advertising"] },
      { ...makeDeclaration(), declarationId: "decl-2", verificationBasis: "documented-licence-evidence", scopeReference: hash, permittedUses: ["commercial-advertising"], evidenceType: "purchase-receipt" }
    ]
  });

  const result = evaluateAudioRights(catalog, policy, ctx);
  assert.equal(result.assets[0].rightsResolution.verificationBasis, "user-declaration");
});

test("evaluateAudioRights: documented-licence-evidence reported when no user-declaration", async () => {
  const policy = await getTestPolicy();
  const hash = "a".repeat(64);
  const asset = makeAsset({ sha256: hash });
  const catalog = makeCatalog([asset]);
  const ctx = makeProductionContext({
    requestedUses: ["commercial-advertising"],
    rightsDeclarations: [
      { ...makeDeclaration(), declarationId: "decl-1", verificationBasis: "documented-licence-evidence", scopeReference: hash, permittedUses: ["commercial-advertising"], evidenceType: "purchase-receipt" },
      { ...makeDeclaration(), declarationId: "decl-2", verificationBasis: "independent-review", scopeReference: hash, permittedUses: ["commercial-advertising"], evidenceType: "purchase-receipt", reviewerIdentity: { name: "Reviewer", organization: "Other Org" }, reviewDate: "2026-01-01", reviewScope: "full", reviewConclusion: "approved", reviewerIndependenceAttested: true, evidenceExaminedAttested: true }
    ]
  });

  const result = evaluateAudioRights(catalog, policy, ctx);
  assert.equal(result.assets[0].rightsResolution.verificationBasis, "documented-licence-evidence");
});

test("evaluateAudioRights: independent-review reported when only that basis", async () => {
  const policy = await getTestPolicy();
  const hash = "a".repeat(64);
  const asset = makeAsset({ sha256: hash });
  const catalog = makeCatalog([asset]);
  const ctx = makeProductionContext({
    requestedUses: ["commercial-advertising"],
    rightsDeclarations: [
      { ...makeDeclaration(), declarationId: "decl-1", verificationBasis: "independent-review", scopeReference: hash, permittedUses: ["commercial-advertising"], evidenceType: "purchase-receipt", reviewerIdentity: { name: "Reviewer", organization: "Other Org" }, reviewDate: "2026-01-01", reviewScope: "full", reviewConclusion: "approved", reviewerIndependenceAttested: true, evidenceExaminedAttested: true }
    ]
  });

  const result = evaluateAudioRights(catalog, policy, ctx);
  assert.equal(result.assets[0].rightsResolution.verificationBasis, "independent-review");
});

test("VisualSkillsRightsError: has code and message", () => {
  const err = new VisualSkillsRightsError("TEST_CODE", "Test message");
  assert.equal(err.name, "VisualSkillsRightsError");
  assert.equal(err.code, "TEST_CODE");
  assert.equal(err.message, "Test message");
  assert.ok(err instanceof Error);
});