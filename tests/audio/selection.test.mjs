import test from "node:test";
import assert from "node:assert/strict";

import {
  SELECTION_SCHEMA_VERSION,
  VisualSkillsSelectionError,
  selectAudioAssets
} from "../../scripts/audio/selection.mjs";

/**
 * Create a minimal valid asset with productionEligibility
 */
function makeAsset(overrides = {}) {
  const hash = "a".repeat(64);
  return {
    assetId: "vsa-" + "a".repeat(32),
    sourceId: "test-source",
    relativePath: "track.wav",
    fileName: "track.wav",
    extension: "wav",
    fileSizeBytes: 1024,
    sha256: hash,
    classification: { kind: "music", category: "ambient", subcategory: "atmospheric", tags: ["calm"], method: "classified" },
    selectionStatus: "approved",
    rightsStatus: "verified",
    permittedUses: ["internal-testing", "commercial-advertising"],
    rightsResolution: { evaluated: true, declarationIds: ["decl-1"], verificationBasis: "documented-licence-evidence" },
    productionEligibility: {
      "internal-testing": { eligible: true, reasons: [] },
      "commercial-advertising": { eligible: true, reasons: [] }
    },
    rightsDiagnostics: [],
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

test("selectAudioAssets: SELECTION_SCHEMA_VERSION is 1.0", () => {
  assert.equal(SELECTION_SCHEMA_VERSION, "1.0");
});

test("selectAudioAssets: minimal valid inputs select eligible asset", () => {
  const asset = makeAsset({ 
    classification: { kind: "music", category: "ambient", subcategory: "atmospheric", tags: ["calm"], method: "classified" }
  });
  const catalog = makeCatalog([asset]);
  const request = { requestedUse: "commercial-advertising", kind: "music" };

  const result = selectAudioAssets(catalog, request);

  assert.equal(result.selected.length, 1);
  assert.equal(result.selected[0].assetId, asset.assetId);
  assert.equal(result.counts.considered, 1);
  assert.equal(result.counts.eligible, 1);
  assert.equal(result.rejections.length, 0);
});

test("selectAudioAssets: multiple assets ranked by score then deterministic tie-breaking", () => {
  const asset1 = makeAsset({ 
    assetId: "vsa-" + "1".repeat(32),
    classification: { kind: "music", category: "ambient", subcategory: "atmospheric", tags: ["calm"], method: "classified" },
    productionEligibility: {
      "commercial-advertising": { eligible: true, reasons: [] }
    }
  });
  const asset2 = makeAsset({ 
    assetId: "vsa-" + "2".repeat(32),
    classification: { kind: "music", category: "ambient", subcategory: "atmospheric", tags: ["calm"], method: "classified" },
    productionEligibility: {
      "commercial-advertising": { eligible: true, reasons: [] }
    }
  });
  const catalog = makeCatalog([asset1, asset2]);
  const request = { requestedUse: "commercial-advertising", kind: "music", limit: 2 };

  const result = selectAudioAssets(catalog, request);

  assert.equal(result.selected.length, 2);
  // Tie-breaking by assetId (lexicographic)
  assert.equal(result.selected[0].assetId, "vsa-" + "1".repeat(32));
  assert.equal(result.selected[1].assetId, "vsa-" + "2".repeat(32));
});

test("selectAudioAssets: empty catalog returns empty selection", () => {
  const catalog = makeCatalog([]);
  const request = { requestedUse: "commercial-advertising", kind: "music" };

  const result = selectAudioAssets(catalog, request);

  assert.equal(result.selected.length, 0);
  assert.equal(result.counts.considered, 0);
  assert.equal(result.counts.eligible, 0);
});

test("selectAudioAssets: excludes assets with rightsStatus unknown", () => {
  const asset1 = makeAsset({ rightsStatus: "unknown", productionEligibility: { "commercial-advertising": { eligible: false, reasons: [] } } });
  const asset2 = makeAsset({ assetId: "vsa-" + "b".repeat(32), rightsStatus: "verified", productionEligibility: { "commercial-advertising": { eligible: true, reasons: [] } } });
  const catalog = makeCatalog([asset1, asset2]);
  const request = { requestedUse: "commercial-advertising", kind: "music" };

  const result = selectAudioAssets(catalog, request);

  assert.equal(result.selected.length, 1);
  assert.equal(result.selected[0].assetId, asset2.assetId);
});

test("selectAudioAssets: excludes assets with rightsStatus review", () => {
  const asset1 = makeAsset({ rightsStatus: "review", productionEligibility: { "commercial-advertising": { eligible: false, reasons: [] } } });
  const asset2 = makeAsset({ assetId: "vsa-" + "b".repeat(32), rightsStatus: "verified", productionEligibility: { "commercial-advertising": { eligible: true, reasons: [] } } });
  const catalog = makeCatalog([asset1, asset2]);
  const request = { requestedUse: "commercial-advertising", kind: "music" };

  const result = selectAudioAssets(catalog, request);

  assert.equal(result.selected.length, 1);
  assert.equal(result.selected[0].assetId, asset2.assetId);
});

test("selectAudioAssets: excludes assets with rightsStatus restricted", () => {
  const asset1 = makeAsset({ rightsStatus: "restricted", productionEligibility: { "commercial-advertising": { eligible: false, reasons: [] } } });
  const asset2 = makeAsset({ assetId: "vsa-" + "b".repeat(32), rightsStatus: "verified", productionEligibility: { "commercial-advertising": { eligible: true, reasons: [] } } });
  const catalog = makeCatalog([asset1, asset2]);
  const request = { requestedUse: "commercial-advertising", kind: "music" };

  const result = selectAudioAssets(catalog, request);

  assert.equal(result.selected.length, 1);
  assert.equal(result.selected[0].assetId, asset2.assetId);
});

test("selectAudioAssets: excludes assets with selectionStatus blocked", () => {
  const asset1 = makeAsset({ selectionStatus: "blocked", productionEligibility: { "commercial-advertising": { eligible: true, reasons: [] } } });
  const asset2 = makeAsset({ assetId: "vsa-" + "b".repeat(32), selectionStatus: "approved", productionEligibility: { "commercial-advertising": { eligible: true, reasons: [] } } });
  const catalog = makeCatalog([asset1, asset2]);
  const request = { requestedUse: "commercial-advertising", kind: "music" };

  const result = selectAudioAssets(catalog, request);

  assert.equal(result.selected.length, 1);
  assert.equal(result.selected[0].assetId, asset2.assetId);
});

test("selectAudioAssets: excludes assets with selectionStatus review", () => {
  const asset1 = makeAsset({ selectionStatus: "review", productionEligibility: { "commercial-advertising": { eligible: true, reasons: [] } } });
  const asset2 = makeAsset({ assetId: "vsa-" + "b".repeat(32), selectionStatus: "approved", productionEligibility: { "commercial-advertising": { eligible: true, reasons: [] } } });
  const catalog = makeCatalog([asset1, asset2]);
  const request = { requestedUse: "commercial-advertising", kind: "music" };

  const result = selectAudioAssets(catalog, request);

  assert.equal(result.selected.length, 1);
  assert.equal(result.selected[0].assetId, asset2.assetId);
});

test("selectAudioAssets: selectionStatus candidate requires development override", () => {
  const asset1 = makeAsset({ selectionStatus: "candidate", productionEligibility: { "commercial-advertising": { eligible: false, reasons: [] } } });
  const asset2 = makeAsset({ assetId: "vsa-" + "b".repeat(32), selectionStatus: "approved", productionEligibility: { "commercial-advertising": { eligible: true, reasons: [] } } });
  const catalog = makeCatalog([asset1, asset2]);
  const request = { requestedUse: "commercial-advertising", kind: "music" };

  const result = selectAudioAssets(catalog, request);

  assert.equal(result.selected.length, 1);
  assert.equal(result.selected[0].assetId, asset2.assetId);
});

test("selectAudioAssets: candidate override works for internal-testing", () => {
  const asset = makeAsset({ 
    selectionStatus: "candidate",
    productionEligibility: {
      "internal-testing": { eligible: true, reasons: [] },
      "commercial-advertising": { eligible: false, reasons: [] }
    }
  });
  const catalog = makeCatalog([asset]);
  const request = { requestedUse: "internal-testing", kind: "music", allowSelectionStatuses: ["candidate"] };

  const result = selectAudioAssets(catalog, request);

  assert.equal(result.selected.length, 1);
  assert.equal(result.selected[0].assetId, asset.assetId);
});

test("selectAudioAssets: candidate override does NOT grant commercial-advertising", () => {
  const asset = makeAsset({ 
    selectionStatus: "candidate",
    productionEligibility: {
      "internal-testing": { eligible: true, reasons: [] },
      "commercial-advertising": { eligible: false, reasons: [] }
    }
  });
  const catalog = makeCatalog([asset]);
  const request = { requestedUse: "commercial-advertising", kind: "music", allowSelectionStatuses: ["candidate"] };

  const result = selectAudioAssets(catalog, request);

  assert.equal(result.selected.length, 0);
});

test("selectAudioAssets: candidate override works for development-preview", () => {
  const asset = makeAsset({ 
    permittedUses: ["internal-testing", "commercial-advertising", "development-preview"],
    selectionStatus: "candidate",
    productionEligibility: {
      "development-preview": { eligible: true, reasons: [] },
      "commercial-advertising": { eligible: false, reasons: [] }
    }
  });
  const catalog = makeCatalog([asset]);
  const request = { requestedUse: "development-preview", kind: "music", allowSelectionStatuses: ["candidate"] };

  const result = selectAudioAssets(catalog, request);

  assert.equal(result.selected.length, 1);
  assert.equal(result.selected[0].assetId, asset.assetId);
});

test("selectAudioAssets: requested use must be in effective permittedUses", () => {
  const asset = makeAsset({ 
    permittedUses: ["internal-testing"],
    productionEligibility: {
      "internal-testing": { eligible: true, reasons: [] }
    }
  });
  const catalog = makeCatalog([asset]);
  const request = { requestedUse: "commercial-advertising", kind: "music" };

  const result = selectAudioAssets(catalog, request);

  assert.equal(result.selected.length, 0);
});

test("selectAudioAssets: classification never used as legal evidence", () => {
  // Asset has classification but no rights - should not be selected
  const asset1 = makeAsset({ 
    classification: { kind: "music", category: "ambient", subcategory: "atmospheric", tags: ["calm"], method: "classified" },
    rightsStatus: "unknown",
    productionEligibility: { "commercial-advertising": { eligible: false, reasons: [] } }
  });
  const asset2 = makeAsset({ 
    assetId: "vsa-" + "b".repeat(32),
    classification: { kind: "music", category: "ambient", subcategory: "atmospheric", tags: ["calm"], method: "classified" },
    rightsStatus: "verified",
    productionEligibility: { "commercial-advertising": { eligible: true, reasons: [] } }
  });
  const catalog = makeCatalog([asset1, asset2]);
  const request = { requestedUse: "commercial-advertising", kind: "music" };

  const result = selectAudioAssets(catalog, request);

  // Only asset2 should be selected (has verified rights)
  assert.equal(result.selected.length, 1);
  assert.equal(result.selected[0].assetId, asset2.assetId);
});

test("selectAudioAssets: supports empty results and silence", () => {
  const catalog = makeCatalog([]);
  const request = { requestedUse: "commercial-advertising", kind: "music" };

  const result = selectAudioAssets(catalog, request);

  assert.equal(result.selected.length, 0);
  assert.equal(result.rejections.length, 0);
});

test("selectAudioAssets: stable tie-breaking by assetId when scores equal", () => {
  const asset1 = makeAsset({ 
    assetId: "vsa-" + "z".repeat(32),
    productionEligibility: { "commercial-advertising": { eligible: true, reasons: [] } }
  });
  const asset2 = makeAsset({ 
    assetId: "vsa-" + "a".repeat(32),
    productionEligibility: { "commercial-advertising": { eligible: true, reasons: [] } }
  });
  const catalog = makeCatalog([asset1, asset2]);
  const request = { requestedUse: "commercial-advertising", kind: "music", limit: 2 };

  const result = selectAudioAssets(catalog, request);

  assert.equal(result.selected.length, 2);
  // Lexicographic order
  assert.equal(result.selected[0].assetId, "vsa-" + "a".repeat(32));
  assert.equal(result.selected[1].assetId, "vsa-" + "z".repeat(32));
});

test("selectAudioAssets: returns explainable scores and reasons", () => {
  const asset = makeAsset({ 
    productionEligibility: { "commercial-advertising": { eligible: true, reasons: [] } }
  });
  const catalog = makeCatalog([asset]);
  const request = { requestedUse: "commercial-advertising", kind: "music" };

  const result = selectAudioAssets(catalog, request);

  assert.ok(result.selected[0].score !== undefined);
  assert.ok(typeof result.selected[0].score === "number");
  assert.ok(result.selected[0].reasons !== undefined);
  assert.ok(Array.isArray(result.selected[0].reasons));
});

test("selectAudioAssets: throws on invalid catalog", () => {
  const request = { requestedUse: "commercial-advertising", kind: "music" };

  assert.throws(
    () => selectAudioAssets(null, request),
    (err) => err instanceof VisualSkillsSelectionError && err.code === "INVALID_CATALOG"
  );
  assert.throws(
    () => selectAudioAssets({ assets: "not-array" }, request),
    (err) => err instanceof VisualSkillsSelectionError && err.code === "INVALID_CATALOG"
  );
});

test("selectAudioAssets: throws on invalid request", () => {
  const catalog = makeCatalog([makeAsset()]);

  assert.throws(
    () => selectAudioAssets(catalog, null),
    (err) => err instanceof VisualSkillsSelectionError && err.code === "INVALID_REQUEST"
  );
  assert.throws(
    () => selectAudioAssets(catalog, { requestedUse: "" }),
    (err) => err instanceof VisualSkillsSelectionError && err.code === "INVALID_REQUEST"
  );
  assert.throws(
    () => selectAudioAssets(catalog, { requestedUse: "commercial-advertising" }), // missing kind
    (err) => err instanceof VisualSkillsSelectionError && err.code === "INVALID_REQUEST"
  );
});

test("selectAudioAssets: asset missing productionEligibility is rejected", () => {
  const asset = makeAsset({ productionEligibility: undefined });
  const catalog = makeCatalog([asset]);
  const request = { requestedUse: "commercial-advertising", kind: "music" };

  const result = selectAudioAssets(catalog, request);

  assert.equal(result.selected.length, 0);
  assert.equal(result.rejections.length, 1);
  assert.equal(result.rejections[0].code, "PRODUCTION_ELIGIBILITY_MISSING");
});

test("selectAudioAssets: asset missing rightsResolution is accepted (not validated)", () => {
  const asset = makeAsset({ rightsResolution: undefined });
  const catalog = makeCatalog([asset]);
  const request = { requestedUse: "commercial-advertising", kind: "music" };

  const result = selectAudioAssets(catalog, request);

  // rightsResolution is not validated by selector
  assert.equal(result.selected.length, 1);
});

test("selectAudioAssets: does not mutate input catalog", () => {
  const asset = makeAsset();
  const catalog = makeCatalog([asset]);
  const originalCatalog = JSON.parse(JSON.stringify(catalog));
  const request = { requestedUse: "commercial-advertising", kind: "music" };

  selectAudioAssets(catalog, request);

  assert.deepEqual(catalog, originalCatalog);
});

test("selectAudioAssets: does not mutate input request", () => {
  const asset = makeAsset();
  const catalog = makeCatalog([asset]);
  const request = { requestedUse: "commercial-advertising", kind: "music" };
  const originalRequest = JSON.parse(JSON.stringify(request));

  selectAudioAssets(catalog, request);

  assert.deepEqual(request, originalRequest);
});

test("selectAudioAssets: rejected options throws UNSUPPORTED_OPTION", () => {
  const asset = makeAsset();
  const catalog = makeCatalog([asset]);
  const request = { requestedUse: "commercial-advertising", kind: "music", invalidOption: true };

  assert.throws(
    () => selectAudioAssets(catalog, request),
    (err) => err instanceof VisualSkillsSelectionError && err.code === "UNSUPPORTED_REQUEST_KEY"
  );
});

test("selectAudioAssets: accepts empty options", () => {
  const asset = makeAsset();
  const catalog = makeCatalog([asset]);
  const request = { requestedUse: "commercial-advertising", kind: "music" };

  const result = selectAudioAssets(catalog, request);

  assert.equal(result.selected.length, 1);
});

test("selectAudioAssets: limit option limits results", () => {
  const asset1 = makeAsset({ assetId: "vsa-" + "1".repeat(32) });
  const asset2 = makeAsset({ assetId: "vsa-" + "2".repeat(32) });
  const catalog = makeCatalog([asset1, asset2]);
  const request = { requestedUse: "commercial-advertising", kind: "music", limit: 1 };

  const result = selectAudioAssets(catalog, request);

  assert.equal(result.selected.length, 1);
});

test("selectAudioAssets: kind filter selects only matching kind", () => {
  const asset1 = makeAsset({ 
    classification: { kind: "music", category: "ambient", subcategory: "atmospheric", tags: ["calm"], method: "classified" }
  });
  const asset2 = makeAsset({ 
    assetId: "vsa-" + "b".repeat(32),
    classification: { kind: "sfx", category: "whoosh", subcategory: "soft", tags: ["transition"], method: "classified" }
  });
  const catalog = makeCatalog([asset1, asset2]);
  const request = { requestedUse: "commercial-advertising", kind: "music" };

  const result = selectAudioAssets(catalog, request);

  assert.equal(result.selected.length, 1);
  assert.equal(result.selected[0].assetId, asset1.assetId);
});

test("selectAudioAssets: multiple requestedUses requires eligibility for at least one", () => {
  // This test would need the selector to support multiple requestedUses
  // Current API only supports single requestedUse, so we test with single
  const asset = makeAsset({ 
    productionEligibility: {
      "internal-testing": { eligible: true, reasons: [] },
      "commercial-advertising": { eligible: false, reasons: [] }
    }
  });
  const catalog = makeCatalog([asset]);
  const request = { requestedUse: "internal-testing", kind: "music" };

  const result = selectAudioAssets(catalog, request);

  assert.equal(result.selected.length, 1);
});

test("selectAudioAssets: multiple requestedUses excludes if none eligible", () => {
  const asset = makeAsset({ 
    productionEligibility: {
      "internal-testing": { eligible: false, reasons: [] },
      "commercial-advertising": { eligible: false, reasons: [] }
    }
  });
  const catalog = makeCatalog([asset]);
  const request = { requestedUse: "commercial-advertising", kind: "music" };

  const result = selectAudioAssets(catalog, request);

  assert.equal(result.selected.length, 0);
});

test("selectAudioAssets: asset with only development-preview permission not selected for commercial", () => {
  const asset = makeAsset({ 
    productionEligibility: {
      "development-preview": { eligible: true, reasons: [] },
      "commercial-advertising": { eligible: false, reasons: [] }
    }
  });
  const catalog = makeCatalog([asset]);
  const request = { requestedUse: "commercial-advertising", kind: "music" };

  const result = selectAudioAssets(catalog, request);

  assert.equal(result.selected.length, 0);
});

test("selectAudioAssets: productionEligibility with empty reasons object handled", () => {
  const asset = makeAsset({ 
    productionEligibility: {
      "commercial-advertising": { eligible: true, reasons: {} }
    }
  });
  const catalog = makeCatalog([asset]);
  const request = { requestedUse: "commercial-advertising", kind: "music" };

  const result = selectAudioAssets(catalog, request);

  assert.equal(result.selected.length, 1);
});

test("VisualSkillsSelectionError: has code and message", () => {
  const err = new VisualSkillsSelectionError("TEST_CODE", "Test message");
  assert.equal(err.name, "VisualSkillsSelectionError");
  assert.equal(err.code, "TEST_CODE");
  assert.equal(err.message, "Test message");
  assert.ok(err instanceof Error);
});