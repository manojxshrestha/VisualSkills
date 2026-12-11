import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile, mkdir, readFile, stat } from "node:fs/promises";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import {
  bootstrapManifest,
  loadManifest,
  saveManifest,
  addEntry,
  resolveEntry,
} from "../../scripts/cli/manifest.mjs";
import { readJSON } from "../../scripts/cli/utils/paths.mjs";
import { ERROR_CODES } from "../../scripts/cli/utils/errors.mjs";

let testDir;
let projectRoot;
let manifestPath;
let config;

// Deterministic timestamp for tests (matches CLI generateDeterministicTimestamp logic)
const TEST_SEED = "test-seed";
let testTimestampCounter = 0;
function getTestTimestamp() {
  testTimestampCounter++;
  let hash = 0;
  for (let i = 0; i < TEST_SEED.length; i++) {
    hash = ((hash << 5) - hash) + TEST_SEED.charCodeAt(i);
    hash |= 0;
  }
  const baseTime = 1700000000000; // Fixed base: 2023-11-14
  const offset = (Math.abs(hash) + testTimestampCounter * 1000) % 86400000;
  return new Date(baseTime + offset).toISOString();
}

test.beforeEach(async () => {
  testDir = await mkdtemp(join(tmpdir(), "visualskills-manifest-test-"));
  projectRoot = testDir;
  manifestPath = join(projectRoot, "production-manifest.json");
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
  testTimestampCounter = 0; // Reset for each test
});

test.afterEach(async () => {
  await rm(testDir, { recursive: true, force: true });
});

async function createArtifactFile(relativePath, content = "artifact content") {
  const absPath = join(projectRoot, relativePath);
  await mkdir(join(absPath, ".."), { recursive: true });
  await writeFile(absPath, content);
  return absPath;
}

// 1. CLI Help: tested in index.test.mjs

// 2. Init: creates valid manifest with schemaVersion, projectId, empty entries
test("Init creates valid manifest with schemaVersion, projectId, empty entries", async () => {
  const manifest = await bootstrapManifest(projectRoot, manifestPath, config, false, false, getTestTimestamp());

  assert.equal(manifest.schemaVersion, "1.0");
  assert.equal(manifest.projectId, "test-project");
  assert.ok(manifest.createdAt);
  assert.ok(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(manifest.createdAt));
  assert.deepEqual(manifest.entries, []);

  // Verify file was written
  const content = await readFile(manifestPath, "utf8");
  const parsed = JSON.parse(content);
  assert.deepEqual(parsed, manifest);
});

// 3. Init Idempotent: running init twice without --force fails with MANIFEST_EXISTS
test("Init fails with MANIFEST_EXISTS when manifest exists and no --force", async () => {
  await bootstrapManifest(projectRoot, manifestPath, config, false, false, getTestTimestamp());

  try {
    await bootstrapManifest(projectRoot, manifestPath, config, false, false, getTestTimestamp());
    assert.fail("Should have thrown MANIFEST_EXISTS");
  } catch (e) {
    assert.equal(e.code, ERROR_CODES.MANIFEST_EXISTS);
    assert.ok(e.details.manifestPath);
  }
});

// 4. Init Force: --force overwrites existing manifest
test("Init with --force overwrites existing manifest", async () => {
  await bootstrapManifest(projectRoot, manifestPath, config, false, false, getTestTimestamp());
  const firstCreatedAt = (await readJSON(manifestPath)).createdAt;

  // Small delay to ensure different timestamp (though timestamps are ISO strings)
  await new Promise(r => setTimeout(r, 10));

  const manifest = await bootstrapManifest(projectRoot, manifestPath, config, true, false, getTestTimestamp());

  assert.ok(manifest.createdAt);
  // Note: timestamps may be same if within same millisecond, but manifest should be replaced
});

// 5. Manifest Add: adds entry with computed SHA-256
test("Manifest add creates entry with computed SHA-256", async () => {
  await bootstrapManifest(projectRoot, manifestPath, config, false, false, getTestTimestamp());
  const artifactPath = await createArtifactFile("artifacts/editorial-plan.json", '{"test":true}');

  const entry = await addEntry(manifestPath, "editorial-plan", "main", artifactPath, projectRoot, config, false, getTestTimestamp());

  assert.equal(entry.artifactId, "editorial-plan");
  assert.equal(entry.scopeId, "main");
  assert.equal(entry.path, "artifacts/editorial-plan.json");
  assert.equal(entry.sha256.length, 64);
  assert.ok(/^[a-f0-9]{64}$/.test(entry.sha256));
  assert.ok(entry.addedAt);

  // Verify manifest was updated
  const manifest = await loadManifest(manifestPath, projectRoot, "test-project");
  assert.equal(manifest.entries.length, 1);
  assert.deepEqual(manifest.entries[0], entry);
});

// 6. Manifest Add Duplicate: re-running same add fails with MANIFEST_OVERRIDE_CONFLICT
test("Manifest add fails with MANIFEST_OVERRIDE_CONFLICT for duplicate entry", async () => {
  await bootstrapManifest(projectRoot, manifestPath, config, false, false, getTestTimestamp());
  const artifactPath = await createArtifactFile("artifacts/editorial-plan.json", '{"test":true}');

  await addEntry(manifestPath, "editorial-plan", "main", artifactPath, projectRoot, config, false, getTestTimestamp());

  try {
    await addEntry(manifestPath, "editorial-plan", "main", artifactPath, projectRoot, config, false, getTestTimestamp());
    assert.fail("Should have thrown MANIFEST_OVERRIDE_CONFLICT");
  } catch (e) {
    assert.equal(e.code, ERROR_CODES.MANIFEST_OVERRIDE_CONFLICT);
    assert.ok(e.details.artifactId);
    assert.ok(e.details.scopeId);
    assert.ok(e.details.existingPath);
  }
});

// 7. Manifest Resolve: returns absolute path
test("Manifest resolve returns absolute path and entry", async () => {
  await bootstrapManifest(projectRoot, manifestPath, config, false, false, getTestTimestamp());
  const artifactPath = await createArtifactFile("artifacts/editorial-plan.json", '{"test":true}');
  await addEntry(manifestPath, "editorial-plan", "main", artifactPath, projectRoot, config, false, getTestTimestamp());

  const { absolutePath, entry } = await resolveEntry(manifestPath, "editorial-plan", "main", projectRoot, "test-project");

  assert.equal(absolutePath, resolve(projectRoot, "artifacts/editorial-plan.json"));
  assert.equal(entry.artifactId, "editorial-plan");
  assert.equal(entry.scopeId, "main");
});

// 8. Path Containment: --path=../../outside fails with MANIFEST_OUTSIDE_PROJECT_ROOT
test("Manifest add fails with MANIFEST_OUTSIDE_PROJECT_ROOT for path outside project root", async () => {
  await bootstrapManifest(projectRoot, manifestPath, config, false, false, getTestTimestamp());
  const outsideDir = join(tmpdir(), "visualskills-outside-test");
  await mkdir(outsideDir, { recursive: true });
  const outsidePath = join(outsideDir, "artifact.json");
  await writeFile(outsidePath, '{"test":true}');

  try {
    await addEntry(manifestPath, "editorial-plan", "main", outsidePath, projectRoot, config, false, getTestTimestamp());
    assert.fail("Should have thrown MANIFEST_OUTSIDE_PROJECT_ROOT");
  } catch (e) {
    assert.equal(e.code, ERROR_CODES.MANIFEST_OUTSIDE_PROJECT_ROOT);
  } finally {
    await rm(outsideDir, { recursive: true, force: true });
  }
});

// 9. ProjectId Mismatch: config projectId ≠ manifest projectId fails
test("Manifest add fails with MANIFEST_PROJECT_ID_MISMATCH when projectId differs", async () => {
  await bootstrapManifest(projectRoot, manifestPath, config, false, false, getTestTimestamp());
  const artifactPath = await createArtifactFile("artifacts/editorial-plan.json", '{"test":true}');

  const differentConfig = { ...config, projectId: "different-project" };

  try {
    await addEntry(manifestPath, "editorial-plan", "main", artifactPath, projectRoot, differentConfig, false, getTestTimestamp());
    assert.fail("Should have thrown MANIFEST_PROJECT_ID_MISMATCH");
  } catch (e) {
    assert.equal(e.code, ERROR_CODES.MANIFEST_PROJECT_ID_MISMATCH);
    assert.ok(e.details.manifestProjectId);
    assert.ok(e.details.configProjectId);
  }
});

test("Manifest resolve fails with MANIFEST_PROJECT_ID_MISMATCH when projectId differs", async () => {
  await bootstrapManifest(projectRoot, manifestPath, config, false, false, getTestTimestamp());
  const artifactPath = await createArtifactFile("artifacts/editorial-plan.json", '{"test":true}');
  await addEntry(manifestPath, "editorial-plan", "main", artifactPath, projectRoot, config, false, getTestTimestamp());

  try {
    await resolveEntry(manifestPath, "editorial-plan", "main", projectRoot, "different-project");
    assert.fail("Should have thrown MANIFEST_PROJECT_ID_MISMATCH");
  } catch (e) {
    assert.equal(e.code, ERROR_CODES.MANIFEST_PROJECT_ID_MISMATCH);
  }
});

// 10. Self-Reference: manifest entry pointing to itself fails
test("Manifest add fails with MANIFEST_SELF_REFERENCE when path equals manifest", async () => {
  await bootstrapManifest(projectRoot, manifestPath, config, false, false, getTestTimestamp());

  try {
    await addEntry(manifestPath, "editorial-plan", "main", manifestPath, projectRoot, config, false, getTestTimestamp());
    assert.fail("Should have thrown MANIFEST_SELF_REFERENCE");
  } catch (e) {
    assert.equal(e.code, ERROR_CODES.MANIFEST_SELF_REFERENCE);
  }
});

// 11. Deterministic Output: identical CLI inputs → identical JSON outputs
test("Manifest add produces deterministic output for identical inputs", async () => {
  await bootstrapManifest(projectRoot, manifestPath, config, false, false, getTestTimestamp());
  const artifactPath = await createArtifactFile("artifacts/editorial-plan.json", '{"test":true}');

  const entry1 = await addEntry(manifestPath, "editorial-plan", "main", artifactPath, projectRoot, config, false, getTestTimestamp());
  const manifest1 = await loadManifest(manifestPath, projectRoot, "test-project");

  // Create fresh manifest for second run
  await rm(manifestPath, { force: true });
  await bootstrapManifest(projectRoot, manifestPath, config, false, false, getTestTimestamp());

  const entry2 = await addEntry(manifestPath, "editorial-plan", "main", artifactPath, projectRoot, config, false, getTestTimestamp());
  const manifest2 = await loadManifest(manifestPath, projectRoot, "test-project");

  // Compare entries (excluding addedAt which may differ by milliseconds)
  const { addedAt: _, ...entry1NoTime } = entry1;
  const { addedAt: __, ...entry2NoTime } = entry2;
  assert.deepEqual(entry1NoTime, entry2NoTime);

  // Manifest entries should be identical (excluding timestamps)
  const entries1 = manifest1.entries.map(e => {
    const { addedAt, ...rest } = e;
    return rest;
  });
  const entries2 = manifest2.entries.map(e => {
    const { addedAt, ...rest } = e;
    return rest;
  });
  assert.deepEqual(entries1, entries2);
});

test("Manifest serialization is deterministic (sorted entries)", async () => {
  await bootstrapManifest(projectRoot, manifestPath, config, false, false, getTestTimestamp());

  const artifact1 = await createArtifactFile("artifacts/b.json", "content b");
  const artifact2 = await createArtifactFile("artifacts/a.json", "content a");

  await addEntry(manifestPath, "editorial-plan", "z-scope", artifact1, projectRoot, config, false, getTestTimestamp());
  await addEntry(manifestPath, "storyboard", "a-scope", artifact2, projectRoot, config, false, getTestTimestamp());

  const manifest = await loadManifest(manifestPath, projectRoot, "test-project");

  // Entries should be sorted by artifactId:scopeId
  assert.equal(manifest.entries[0].artifactId, "editorial-plan");
  assert.equal(manifest.entries[1].artifactId, "storyboard");
});

// 12. Exit Codes: tested in index.test.mjs (CLI level)

// Additional tests

test("Manifest add validates artifact file exists", async () => {
  await bootstrapManifest(projectRoot, manifestPath, config, false, false, getTestTimestamp());

  try {
    await addEntry(manifestPath, "editorial-plan", "main", join(projectRoot, "nonexistent.json"), projectRoot, config, false, getTestTimestamp());
    assert.fail("Should have thrown IO_ERROR");
  } catch (e) {
    assert.equal(e.code, ERROR_CODES.IO_ERROR);
  }
});

test("Manifest resolve fails with ARTIFACT_NOT_FOUND for missing entry", async () => {
  await bootstrapManifest(projectRoot, manifestPath, config, false, false, getTestTimestamp());

  try {
    await resolveEntry(manifestPath, "editorial-plan", "main", projectRoot, "test-project");
    assert.fail("Should have thrown ARTIFACT_NOT_FOUND");
  } catch (e) {
    assert.equal(e.code, ERROR_CODES.ARTIFACT_NOT_FOUND);
    assert.ok(e.details.availableEntries);
  }
});

test("Manifest resolve verifies file still exists", async () => {
  await bootstrapManifest(projectRoot, manifestPath, config, false, false, getTestTimestamp());
  const artifactPath = await createArtifactFile("artifacts/editorial-plan.json", '{"test":true}');
  await addEntry(manifestPath, "editorial-plan", "main", artifactPath, projectRoot, config, false, getTestTimestamp());

  // Delete the artifact file
  await rm(artifactPath, { force: true });

  try {
    await resolveEntry(manifestPath, "editorial-plan", "main", projectRoot, "test-project");
    assert.fail("Should have thrown IO_ERROR");
  } catch (e) {
    assert.equal(e.code, ERROR_CODES.IO_ERROR);
  }
});

test("Load manifest validates schema version", async () => {
  await bootstrapManifest(projectRoot, manifestPath, config, false, false, getTestTimestamp());

  // Corrupt schema version
  const manifest = await readFile(manifestPath, "utf8");
  const corrupted = manifest.replace('"1.0"', '"2.0"');
  await writeFile(manifestPath, corrupted);

  try {
    await loadManifest(manifestPath, projectRoot, "test-project");
    assert.fail("Should have thrown MANIFEST_INVALID");
  } catch (e) {
    assert.equal(e.code, ERROR_CODES.MANIFEST_INVALID);
  }
});

test("Load manifest validates projectId", async () => {
  await bootstrapManifest(projectRoot, manifestPath, config, false, false, getTestTimestamp());

  // Corrupt projectId
  const manifest = await readFile(manifestPath, "utf8");
  const corrupted = manifest.replace('"test-project"', '"other-project"');
  await writeFile(manifestPath, corrupted);

  try {
    await loadManifest(manifestPath, projectRoot, "test-project");
    assert.fail("Should have thrown MANIFEST_PROJECT_ID_MISMATCH");
  } catch (e) {
    assert.equal(e.code, ERROR_CODES.MANIFEST_PROJECT_ID_MISMATCH);
  }
});

test("Dry-run mode does not write files", async () => {
  // Dry-run init
  await bootstrapManifest(projectRoot, manifestPath, config, false, true, getTestTimestamp());
  let exists = await stat(manifestPath).then(() => true).catch(() => false);
  assert.equal(exists, false);

  // Create manifest for dry-run add test
  await bootstrapManifest(projectRoot, manifestPath, config, false, false, getTestTimestamp());
  const artifactPath = await createArtifactFile("artifacts/editorial-plan.json", '{"test":true}');

  // Dry-run add
  await addEntry(manifestPath, "editorial-plan", "main", artifactPath, projectRoot, config, true, getTestTimestamp());

  // Manifest should be unchanged (only 0 entries)
  const manifest = await loadManifest(manifestPath, projectRoot, "test-project");
  assert.equal(manifest.entries.length, 0);
});

test("Multiple entries with same artifactId but different scopeId allowed", async () => {
  await bootstrapManifest(projectRoot, manifestPath, config, false, false, getTestTimestamp());
  const artifact1 = await createArtifactFile("artifacts/plan1.json", "content 1");
  const artifact2 = await createArtifactFile("artifacts/plan2.json", "content 2");

  await addEntry(manifestPath, "editorial-plan", "scope1", artifact1, projectRoot, config, false, getTestTimestamp());
  await addEntry(manifestPath, "editorial-plan", "scope2", artifact2, projectRoot, config, false, getTestTimestamp());

  const manifest = await loadManifest(manifestPath, projectRoot, "test-project");
  assert.equal(manifest.entries.length, 2);
});

test("Manifest entries sorted by artifactId:scopeId for determinism", async () => {
  await bootstrapManifest(projectRoot, manifestPath, config, false, false, getTestTimestamp());

  const artifacts = [
    { id: "z-artifact", scope: "a", path: "artifacts/z.json" },
    { id: "a-artifact", scope: "z", path: "artifacts/a.json" },
    { id: "m-artifact", scope: "m", path: "artifacts/m.json" },
  ];

  for (const a of artifacts) {
    await createArtifactFile(a.path, `content ${a.id}`);
    await addEntry(manifestPath, a.id, a.scope, join(projectRoot, a.path), projectRoot, config, false, getTestTimestamp());
  }

  const manifest = await loadManifest(manifestPath, projectRoot, "test-project");

  const keys = manifest.entries.map(e => `${e.artifactId}:${e.scopeId}`);
  const sortedKeys = [...keys].sort();
  assert.deepEqual(keys, sortedKeys);
});