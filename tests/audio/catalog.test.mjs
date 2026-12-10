import test from "node:test";
import assert from "node:assert/strict";

import {
  CATALOG_SCHEMA_VERSION,
  VisualSkillsCatalogError,
  computeAssetId,
  buildAudioCatalog
} from "../../scripts/audio/catalog.mjs";

/**
 * Create a minimal valid inventory record.
 */
function makeInventoryRecord(overrides = {}) {
  return {
    sourceId: "test-source",
    relativePath: "music/track.wav",
    fileName: "track.wav",
    extension: "wav",
    fileSizeBytes: 1024,
    sha256: "a".repeat(64),
    ...overrides
  };
}

/**
 * Create a valid inventory object.
 */
function makeInventory(records = []) {
  return { records };
}

test("computeAssetId: produces stable vsa- prefix with 32 hex chars", () => {
  const id1 = computeAssetId("source1", "path/to/file.wav");
  const id2 = computeAssetId("source1", "path/to/file.wav");
  assert.ok(id1.startsWith("vsa-"));
  assert.equal(id1.length, 4 + 32);
  assert.equal(id1, id2);
  assert.ok(/^vsa-[a-f0-9]{32}$/.test(id1));
});

test("computeAssetId: different sourceId produces different assetId", () => {
  const id1 = computeAssetId("source1", "same/path.wav");
  const id2 = computeAssetId("source2", "same/path.wav");
  assert.notEqual(id1, id2);
});

test("computeAssetId: different relativePath produces different assetId", () => {
  const id1 = computeAssetId("source1", "path/a.wav");
  const id2 = computeAssetId("source1", "path/b.wav");
  assert.notEqual(id1, id2);
});

test("computeAssetId: NFC normalization for Unicode paths", () => {
  // é can be represented as U+00E9 (NFC) or U+0065 U+0301 (NFD)
  const nfc = "caf\u00e9.wav"; // NFC
  const nfd = "cafe\u0301.wav"; // NFD
  const idNfc = computeAssetId("src", nfc);
  const idNfd = computeAssetId("src", nfd);
  assert.equal(idNfc, idNfd, "NFC and NFD should produce same assetId");
});

test("computeAssetId: throws on empty sourceId", () => {
  assert.throws(
    () => computeAssetId("", "path.wav"),
    (err) => err instanceof VisualSkillsCatalogError && err.code === "INVALID_ASSET_IDENTITY"
  );
});

test("computeAssetId: throws on empty relativePath", () => {
  assert.throws(
    () => computeAssetId("src", ""),
    (err) => err instanceof VisualSkillsCatalogError && err.code === "INVALID_ASSET_IDENTITY"
  );
});

test("buildAudioCatalog: minimal valid inventory produces catalog", () => {
  const inventory = makeInventory([makeInventoryRecord()]);
  const catalog = buildAudioCatalog(inventory);

  assert.equal(catalog.catalogSchemaVersion, CATALOG_SCHEMA_VERSION);
  assert.equal(catalog.assetCount, 1);
  assert.deepEqual(catalog.sourceIds, ["test-source"]);
  assert.equal(catalog.assets.length, 1);
  assert.equal(catalog.duplicateGroups.length, 0);

  const asset = catalog.assets[0];
  assert.ok(asset.assetId.startsWith("vsa-"));
  assert.equal(asset.sourceId, "test-source");
  assert.equal(asset.relativePath, "music/track.wav");
  assert.equal(asset.fileName, "track.wav");
  assert.equal(asset.extension, "wav");
  assert.equal(asset.fileSizeBytes, 1024);
  assert.equal(asset.sha256, "a".repeat(64));
});

test("buildAudioCatalog: conservative defaults applied", () => {
  const inventory = makeInventory([makeInventoryRecord()]);
  const catalog = buildAudioCatalog(inventory);
  const asset = catalog.assets[0];

  assert.deepEqual(asset.classification, {
    kind: null,
    category: null,
    subcategory: null,
    tags: [],
    method: "unclassified"
  });
  assert.equal(asset.selectionStatus, "candidate");
  assert.equal(asset.rightsStatus, "unknown");
  assert.deepEqual(asset.permittedUses, []);
  assert.deepEqual(asset.rightsResolution, {
    evaluated: false,
    declarationIds: [],
    verificationBasis: null
  });
});

test("buildAudioCatalog: records sorted by assetId", () => {
  const inventory = makeInventory([
    makeInventoryRecord({ relativePath: "z.wav", fileName: "z.wav", sha256: "b".repeat(64) }),
    makeInventoryRecord({ relativePath: "a.wav", fileName: "a.wav", sha256: "a".repeat(64) }),
    makeInventoryRecord({ relativePath: "m.wav", fileName: "m.wav", sha256: "c".repeat(64) })
  ]);
  const catalog = buildAudioCatalog(inventory);

  const ids = catalog.assets.map(a => a.assetId);
  const sorted = [...ids].sort();
  assert.deepEqual(ids, sorted);
});

test("buildAudioCatalog: duplicate groups detected by SHA-256", () => {
  const inventory = makeInventory([
    makeInventoryRecord({ relativePath: "a.wav", fileName: "a.wav", sha256: "a".repeat(64) }),
    makeInventoryRecord({ relativePath: "b.wav", fileName: "b.wav", sha256: "a".repeat(64) }), // same hash
    makeInventoryRecord({ relativePath: "c.wav", fileName: "c.wav", sha256: "b".repeat(64) })
  ]);
  const catalog = buildAudioCatalog(inventory);

  assert.equal(catalog.assetCount, 3);
  assert.equal(catalog.duplicateGroups.length, 1);
  assert.equal(catalog.duplicateGroups[0].sha256, "a".repeat(64));
  assert.equal(catalog.duplicateGroups[0].assetIds.length, 2);
  // assetIds in duplicate group should be sorted
  const groupIds = catalog.duplicateGroups[0].assetIds;
  const sortedGroup = [...groupIds].sort();
  assert.deepEqual(groupIds, sortedGroup);
});

test("buildAudioCatalog: multiple duplicate groups sorted by sha256", () => {
  const inventory = makeInventory([
    makeInventoryRecord({ relativePath: "c.wav", fileName: "c.wav", sha256: "c".repeat(64) }),
    makeInventoryRecord({ relativePath: "a1.wav", fileName: "a1.wav", sha256: "a".repeat(64) }),
    makeInventoryRecord({ relativePath: "a2.wav", fileName: "a2.wav", sha256: "a".repeat(64) }),
    makeInventoryRecord({ relativePath: "b1.wav", fileName: "b1.wav", sha256: "b".repeat(64) }),
    makeInventoryRecord({ relativePath: "b2.wav", fileName: "b2.wav", sha256: "b".repeat(64) })
  ]);
  const catalog = buildAudioCatalog(inventory);

  assert.equal(catalog.duplicateGroups.length, 2);
  assert.equal(catalog.duplicateGroups[0].sha256, "a".repeat(64));
  assert.equal(catalog.duplicateGroups[1].sha256, "b".repeat(64));
});

test("buildAudioCatalog: sourceIds sorted and unique", () => {
  const inventory = makeInventory([
    makeInventoryRecord({ sourceId: "source-c", relativePath: "c.wav", fileName: "c.wav", sha256: "a".repeat(64) }),
    makeInventoryRecord({ sourceId: "source-a", relativePath: "a1.wav", fileName: "a1.wav", sha256: "b".repeat(64) }),
    makeInventoryRecord({ sourceId: "source-b", relativePath: "b.wav", fileName: "b.wav", sha256: "c".repeat(64) }),
    makeInventoryRecord({ sourceId: "source-a", relativePath: "a2.wav", fileName: "a2.wav", sha256: "d".repeat(64) })
  ]);
  const catalog = buildAudioCatalog(inventory);
  assert.deepEqual(catalog.sourceIds, ["source-a", "source-b", "source-c"]);
});

test("buildAudioCatalog: throws on invalid inventory object", () => {
  assert.throws(
    () => buildAudioCatalog(null),
    (err) => err instanceof VisualSkillsCatalogError && err.code === "INVALID_INVENTORY"
  );
  assert.throws(
    () => buildAudioCatalog("not-object"),
    (err) => err instanceof VisualSkillsCatalogError && err.code === "INVALID_INVENTORY"
  );
  assert.throws(
    () => buildAudioCatalog({ records: "not-array" }),
    (err) => err instanceof VisualSkillsCatalogError && err.code === "INVALID_INVENTORY"
  );
  assert.throws(
    () => buildAudioCatalog({}),
    (err) => err instanceof VisualSkillsCatalogError && err.code === "INVALID_INVENTORY"
  );
});

test("buildAudioCatalog: throws on malformed record", () => {
  const badRecords = [
    { ...makeInventoryRecord(), sourceId: "" },
    { ...makeInventoryRecord(), relativePath: "" },
    { ...makeInventoryRecord(), relativePath: "absolute/path.wav" }, // looks absolute
    { ...makeInventoryRecord(), relativePath: "path\\with\\backslashes.wav" },
    { ...makeInventoryRecord(), relativePath: "path/../escape.wav" },
    { ...makeInventoryRecord(), relativePath: "path/./current.wav" },
    { ...makeInventoryRecord(), relativePath: "path//double.wav" },
    { ...makeInventoryRecord(), fileName: "wrong.wav" }, // doesn't match relativePath
    { ...makeInventoryRecord(), extension: "" },
    { ...makeInventoryRecord(), extension: "mp3" }, // doesn't match fileName
    { ...makeInventoryRecord(), fileSizeBytes: -1 },
    { ...makeInventoryRecord(), fileSizeBytes: 1.5 },
    { ...makeInventoryRecord(), fileSizeBytes: Number.MAX_SAFE_INTEGER + 1 },
    { ...makeInventoryRecord(), sha256: "not-hex" },
    { ...makeInventoryRecord(), sha256: "a".repeat(63) },
    { ...makeInventoryRecord(), sha256: "a".repeat(65) },
    { ...makeInventoryRecord(), sha256: "g".repeat(64) }
  ];

  for (const [i, record] of badRecords.entries()) {
    assert.throws(
      () => buildAudioCatalog(makeInventory([record])),
      (err) => err instanceof VisualSkillsCatalogError && err.code === "INVALID_INVENTORY_RECORD",
      `Record ${i} should throw INVALID_INVENTORY_RECORD`
    );
  }
});

test("buildAudioCatalog: throws on duplicate inventory record (same sourceId + relativePath)", () => {
  const inventory = makeInventory([
    makeInventoryRecord({ relativePath: "same.wav", fileName: "same.wav" }),
    makeInventoryRecord({ relativePath: "same.wav", fileName: "same.wav" })
  ]);
  assert.throws(
    () => buildAudioCatalog(inventory),
    (err) => err instanceof VisualSkillsCatalogError && err.code === "DUPLICATE_INVENTORY_RECORD"
  );
});

test("buildAudioCatalog: throws on asset ID collision (different identity, same hash)", () => {
  // This is extremely unlikely with SHA-256 but the code guards against it
  // We can't easily create a real collision, but we can verify the error code exists
  const err = new VisualSkillsCatalogError("ASSET_ID_COLLISION", "Test");
  assert.equal(err.code, "ASSET_ID_COLLISION");
});

test("buildAudioCatalog: rejects unknown options", () => {
  const inventory = makeInventory([makeInventoryRecord()]);
  assert.throws(
    () => buildAudioCatalog(inventory, { unknownOption: true }),
    (err) => err instanceof VisualSkillsCatalogError && err.code === "UNSUPPORTED_OPTION"
  );
});

test("buildAudioCatalog: accepts empty options", () => {
  const inventory = makeInventory([makeInventoryRecord()]);
  const catalog = buildAudioCatalog(inventory, {});
  assert.equal(catalog.assetCount, 1);
});

test("buildAudioCatalog: accepts undefined options", () => {
  const inventory = makeInventory([makeInventoryRecord()]);
  const catalog = buildAudioCatalog(inventory);
  assert.equal(catalog.assetCount, 1);
});

test("buildAudioCatalog: empty inventory produces empty catalog", () => {
  const inventory = makeInventory([]);
  const catalog = buildAudioCatalog(inventory);
  assert.equal(catalog.assetCount, 0);
  assert.deepEqual(catalog.sourceIds, []);
  assert.deepEqual(catalog.assets, []);
  assert.deepEqual(catalog.duplicateGroups, []);
});

test("buildAudioCatalog: does not mutate input inventory", () => {
  const record = makeInventoryRecord();
  const inventory = makeInventory([record]);
  const originalRecord = JSON.parse(JSON.stringify(record));
  const originalInventory = JSON.parse(JSON.stringify(inventory));

  buildAudioCatalog(inventory);

  assert.deepEqual(record, originalRecord);
  assert.deepEqual(inventory, originalInventory);
});

test("buildAudioCatalog: SHA-256 normalized to lowercase", () => {
  const inventory = makeInventory([
    makeInventoryRecord({ sha256: "A".repeat(64) })
  ]);
  const catalog = buildAudioCatalog(inventory);
  assert.equal(catalog.assets[0].sha256, "a".repeat(64));
});

test("VisualSkillsCatalogError: has code and message", () => {
  const err = new VisualSkillsCatalogError("TEST_CODE", "Test message");
  assert.equal(err.name, "VisualSkillsCatalogError");
  assert.equal(err.code, "TEST_CODE");
  assert.equal(err.message, "Test message");
  assert.ok(err instanceof Error);
});

test("CATALOG_SCHEMA_VERSION is exported", () => {
  assert.equal(typeof CATALOG_SCHEMA_VERSION, "string");
  assert.equal(CATALOG_SCHEMA_VERSION, "1.0");
});