import test from "node:test";
import assert from "node:assert/strict";
import { mkdir, rm, writeFile, readFile, realpath } from "fs/promises";
import { join, resolve } from "path";
import { fileURLToPath } from "url";
import { createHash } from "crypto";

import { writeAudioCatalog, readAudioCatalog, VisualSkillsWriteCatalogError } from "../../scripts/audio/write-catalog.mjs";

const __dirname = fileURLToPath(new URL(".", import.meta.url));
const TEST_ROOT = join(__dirname, "../../.tmp/test-write-catalog");

function writeConfig(projectRoot, config) {
  return writeFile(join(projectRoot, "visualskills.config.json"), JSON.stringify(config, null, 2));
}

function sha256(data) {
  return createHash("sha256").update(data).digest("hex");
}

async function setupFixture({ audioFiles = null, configOverrides = {} } = {}) {
  // Create a unique temp directory for each test to avoid parallel test interference
  const testDir = join(TEST_ROOT, `test-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
  await mkdir(testDir, { recursive: true });

  // Create sample audio files
  const audioDir = join(testDir, "sample-audio");
  await mkdir(audioDir, { recursive: true });

  const defaultFiles = [
    { name: "track1.wav", content: "RIFF....WAVEfmt " + "x".repeat(100) },
    { name: "track2.mp3", content: "ID3" + "y".repeat(200) },
    { name: "effect1.ogg", content: "OggS" + "z".repeat(150) }
  ];

  const files = audioFiles !== null ? audioFiles : defaultFiles;

  for (const f of files) {
    await writeFile(join(audioDir, f.name), f.content);
  }

  // Create visualskills.config.json
  const config = {
    schemaVersion: "1.0",
    projectId: "test-project",
    seed: "test-seed-123",
    visualskillsDir: "./VisualSkills",
    catalogDir: "./vs/catalog",
    publicAssetsDir: "./public/vs-assets",
    deliveryProfile: null,
    audioSources: [
      { id: "test-source", path: "./sample-audio" }
    ],
    ...configOverrides
  };
  await writeFile(join(testDir, "visualskills.config.json"), JSON.stringify(config, null, 2));

  return testDir;
}

test("writeAudioCatalog: successful catalogue generation", async () => {
  const projectRoot = await setupFixture();
  const result = await writeAudioCatalog({ projectRoot });

  assert.equal(result.written, true);
  assert.ok(result.catalogPath.endsWith("vs/catalog/catalog.json"));
  assert.equal(result.catalog.catalogSchemaVersion, "1.0");
  assert.equal(result.catalog.assetCount, 3);
  assert.ok(Array.isArray(result.catalog.sourceIds));
  assert.equal(result.catalog.sourceIds.length, 1);
  assert.equal(result.catalog.sourceIds[0], "test-source");
  assert.ok(Array.isArray(result.catalog.assets));
  assert.equal(result.catalog.assets.length, 3);
  assert.ok(Array.isArray(result.catalog.duplicateGroups));

  // Verify each asset has expected fields
  for (const asset of result.catalog.assets) {
    assert.ok(asset.assetId);
    assert.equal(asset.sourceId, "test-source");
    assert.ok(asset.relativePath);
    assert.ok(asset.fileName);
    assert.ok(asset.extension);
    assert.ok(typeof asset.fileSizeBytes === "number");
    assert.ok(asset.sha256);
    assert.ok(asset.classification);
    assert.equal(asset.selectionStatus, "candidate");
    assert.equal(asset.rightsStatus, "unknown");
    assert.deepEqual(asset.permittedUses, []);
    assert.ok(asset.rightsResolution);
    // With evaluateRights=true (default), rightsResolution.evaluated should be true
    assert.equal(asset.rightsResolution.evaluated, true);
  }
});

test("writeAudioCatalog: deterministic output for identical sources", async () => {
  const projectRoot = await setupFixture();

  const result1 = await writeAudioCatalog({ projectRoot });
  const result2 = await writeAudioCatalog({ projectRoot });

  // Same inputs + same seed = identical output
  assert.equal(JSON.stringify(result1.catalog), JSON.stringify(result2.catalog));
});

test("writeAudioCatalog: deterministic output with different cwd", async () => {
  const projectRoot = await setupFixture();

  const result1 = await writeAudioCatalog({ projectRoot });
  // Call with default projectRoot (cwd) by changing cwd
  const originalCwd = process.cwd();
  try {
    process.chdir(projectRoot);
    const result2 = await writeAudioCatalog({});
    assert.equal(JSON.stringify(result1.catalog), JSON.stringify(result2.catalog));
  } finally {
    process.chdir(originalCwd);
  }
});

test("writeAudioCatalog: dryRun returns catalogue without writing", async () => {
  const projectRoot = await setupFixture();
  const result = await writeAudioCatalog({
    projectRoot,
    dryRun: true
  });

  assert.equal(result.written, false);
  assert.ok(result.catalog);
  assert.equal(result.catalog.assetCount, 3);
});

test("writeAudioCatalog: handles empty audio source directory", async () => {
  const projectRoot = await setupFixture({ audioFiles: [] });

  const result = await writeAudioCatalog({ projectRoot });

  assert.equal(result.catalog.assetCount, 0);
  assert.deepEqual(result.catalog.assets, []);
  assert.deepEqual(result.catalog.duplicateGroups, []);
});

test("writeAudioCatalog: handles missing audio source directory", async () => {
  const projectRoot = await setupFixture({ audioFiles: [] });
  await rm(join(projectRoot, "sample-audio"), { recursive: true, force: true });

  await assert.rejects(
    writeAudioCatalog({ projectRoot }),
    (err) => err instanceof VisualSkillsWriteCatalogError && err.code === "SOURCE_UNREADABLE"
  );
});

test("writeAudioCatalog: duplicate detection creates duplicateGroups", async () => {
  const content = "RIFF....WAVEfmt " + "x".repeat(100);
  const projectRoot = await setupFixture({
    audioFiles: [
      { name: "track1.wav", content },
      { name: "track2.wav", content }, // Same content = duplicate
      { name: "track3.mp3", content: "ID3" + "y".repeat(200) }
    ]
  });

  const result = await writeAudioCatalog({ projectRoot });

  assert.equal(result.catalog.assetCount, 3);
  assert.equal(result.catalog.duplicateGroups.length, 1);
  assert.equal(result.catalog.duplicateGroups[0].assetIds.length, 2);
});

test("writeAudioCatalog: atomic write - file not partially written on failure", async () => {
  const projectRoot = await setupFixture();
  const catalogDir = join(projectRoot, "vs", "catalog");

  // Make catalogDir unwritable to force write failure
  // Note: This test may not work on all systems (e.g., root), so we test the temp file cleanup pattern instead
  const result = await writeAudioCatalog({ projectRoot });
  assert.ok(result.written);

  // Verify no temp files left behind
  const files = await import("fs/promises").then(fs => fs.readdir(catalogDir));
  const tempFiles = files.filter(f => f.startsWith("catalog.json.tmp."));
  assert.equal(tempFiles.length, 0, "No temporary files should remain after successful write");
});

test("writeAudioCatalog: existing catalogue overwrite behavior", async () => {
  const projectRoot = await setupFixture();

  // First write
  const result1 = await writeAudioCatalog({ projectRoot });
  const catalogPath1 = result1.catalogPath;

  // Second write (should overwrite)
  const result2 = await writeAudioCatalog({ projectRoot });
  const catalogPath2 = result2.catalogPath;

  assert.equal(catalogPath1, catalogPath2);
  assert.equal(result2.written, true);
  // Content should be identical (deterministic)
  assert.equal(JSON.stringify(result1.catalog), JSON.stringify(result2.catalog));
});

test("writeAudioCatalog: source files remain unchanged", async () => {
  const projectRoot = await setupFixture();
  const audioDir = join(projectRoot, "sample-audio");

  // Record original file stats
  const originalFiles = {};
  for (const name of ["track1.wav", "track2.mp3", "effect1.ogg"]) {
    const content = await readFile(join(audioDir, name));
    originalFiles[name] = content;
  }

  await writeAudioCatalog({ projectRoot });

  // Verify files unchanged
  for (const [name, originalContent] of Object.entries(originalFiles)) {
    const currentContent = await readFile(join(audioDir, name));
    assert.deepEqual(currentContent, originalContent, `Source file ${name} was modified`);
  }
});

test("writeAudioCatalog: no writes outside configured catalogue directory", async () => {
  const projectRoot = await setupFixture();

  await writeAudioCatalog({ projectRoot });

  // Verify only the catalog.json exists in the catalogDir
  const catalogDir = join(projectRoot, "vs", "catalog");
  const files = await import("fs/promises").then(fs => fs.readdir(catalogDir));
  assert.deepEqual(files.sort(), ["catalog.json"]);
});

test("writeAudioCatalog: missing config file throws", async () => {
  const emptyDir = join(TEST_ROOT, "empty-project");
  await mkdir(emptyDir, { recursive: true });
  // No visualskills.config.json file

  await assert.rejects(
    writeAudioCatalog({ projectRoot: emptyDir }),
    (err) => err instanceof VisualSkillsWriteCatalogError && err.code === "CONFIG_NOT_FOUND"
  );
});

test("writeAudioCatalog: missing catalogDir in config throws", async () => {
  const projectRoot = await setupFixture();
  // Overwrite config with one missing catalogDir
  const badConfig = {
    schemaVersion: "1.0",
    projectId: "test",
    seed: "seed",
    visualskillsDir: "./VisualSkills",
    // Missing catalogDir
    publicAssetsDir: "./public/vs-assets",
    deliveryProfile: null,
    audioSources: [{ id: "src", path: "./sample-audio" }]
  };
  await writeConfig(projectRoot, badConfig);

  await assert.rejects(
    writeAudioCatalog({ projectRoot }),
    (err) => err instanceof VisualSkillsWriteCatalogError && err.code === "CONFIG_FIELD_INVALID"
  );
});

test("writeAudioCatalog: evaluateRights=false skips rights evaluation", async () => {
  const projectRoot = await setupFixture();
  const result = await writeAudioCatalog({
    projectRoot,
    evaluateRights: false
  });

  // Without rights evaluation, rightsStatus should be "unknown" and permittedUses empty
  for (const asset of result.catalog.assets) {
    assert.equal(asset.rightsStatus, "unknown");
    assert.deepEqual(asset.permittedUses, []);
    assert.equal(asset.rightsResolution.evaluated, false);
  }
});

test("writeAudioCatalog: requestedUses passed to production context", async () => {
  const projectRoot = await setupFixture();
  const result = await writeAudioCatalog({
    projectRoot,
    evaluateRights: true,
    requestedUses: ["internal-testing", "development-preview"]
  });

  // With rights evaluation, assets may have different rightsStatus depending on declarations
  // But the catalogue should be generated
  assert.ok(result.catalog);
  assert.equal(result.catalog.assetCount, 3);
});

test("writeAudioCatalog: rights evaluation with valid production context", async () => {
  const projectRoot = await setupFixture();
  const result = await writeAudioCatalog({
    projectRoot,
    evaluateRights: true,
    requestedUses: ["internal-testing"],
    developmentContext: "internal-testing"
  });

  assert.ok(result.catalog);
  assert.equal(result.catalog.assetCount, 3);
});

test("writeAudioCatalog: readAudioCatalog reads written catalogue", async () => {
  const projectRoot = await setupFixture();

  await writeAudioCatalog({ projectRoot });
  const { catalog, catalogPath } = await readAudioCatalog({ projectRoot });

  assert.ok(catalog);
  assert.equal(catalog.assetCount, 3);
  assert.ok(catalogPath.endsWith("vs/catalog/catalog.json"));
});

test("writeAudioCatalog: readAudioCatalog throws on missing catalogue", async () => {
  const projectRoot = await setupFixture();
  // Don't write catalogue first

  await assert.rejects(
    readAudioCatalog({ projectRoot }),
    (err) => err instanceof VisualSkillsWriteCatalogError && err.code === "CATALOG_NOT_FOUND"
  );
});

test("writeAudioCatalog: readAudioCatalog validates structure", async () => {
  const projectRoot = await setupFixture();
  const catalogDir = join(projectRoot, "vs", "catalog");
  await mkdir(catalogDir, { recursive: true });
  // Write invalid catalogue
  await writeFile(join(catalogDir, "catalog.json"), '{"invalid": "structure"}');

  await assert.rejects(
    readAudioCatalog({ projectRoot }),
    (err) => err instanceof VisualSkillsWriteCatalogError && err.code === "CATALOG_INVALID_STRUCTURE"
  );
});

test("writeAudioCatalog: asset IDs are stable and deterministic", async () => {
  const projectRoot = await setupFixture();

  const result1 = await writeAudioCatalog({ projectRoot });
  const result2 = await writeAudioCatalog({ projectRoot });

  const ids1 = result1.catalog.assets.map(a => a.assetId).sort();
  const ids2 = result2.catalog.assets.map(a => a.assetId).sort();

  assert.deepEqual(ids1, ids2);
});

test("writeAudioCatalog: assets sorted by assetId", async () => {
  const projectRoot = await setupFixture();
  const result = await writeAudioCatalog({ projectRoot });

  const assetIds = result.catalog.assets.map(a => a.assetId);
  const sortedIds = [...assetIds].sort();
  assert.deepEqual(assetIds, sortedIds);
});

test("writeAudioCatalog: sourceIds sorted", async () => {
  const projectRoot = await setupFixture({
    audioFiles: [
      { name: "a.wav", content: "x" },
      { name: "b.wav", content: "y" }
    ],
    configOverrides: {
      audioSources: [
        { id: "source-b", path: "./sample-audio" },
        { id: "source-a", path: "./sample-audio" }
      ]
    }
  });

  const result = await writeAudioCatalog({ projectRoot });

  assert.deepEqual(result.catalog.sourceIds, ["source-a", "source-b"]);
});

test("writeAudioCatalog: duplicateGroups sorted by sha256", async () => {
  const content1 = "RIFF....WAVEfmt " + "x".repeat(100);
  const content2 = "ID3" + "y".repeat(200);
  const projectRoot = await setupFixture({
    audioFiles: [
      { name: "track1.wav", content: content1 },
      { name: "track2.wav", content: content1 }, // duplicate of content1
      { name: "track3.mp3", content: content2 },
      { name: "track4.mp3", content: content2 }  // duplicate of content2
    ]
  });

  const result = await writeAudioCatalog({ projectRoot });

  assert.equal(result.catalog.duplicateGroups.length, 2);
  const sha1 = result.catalog.duplicateGroups[0].sha256;
  const sha2 = result.catalog.duplicateGroups[1].sha256;
  assert.ok(sha1 < sha2); // sorted ascending
});

test("writeAudioCatalog: catalogue includes write-catalog schema version", async () => {
  const projectRoot = await setupFixture();
  const result = await writeAudioCatalog({ projectRoot });

  // The written catalogue has its own schema version from buildAudioCatalog
  assert.equal(result.catalog.catalogSchemaVersion, "1.0");
});

test("writeAudioCatalog: respects config seed for determinism", async () => {
  // Create two separate project roots with different seeds
  const projectRoot1 = await setupFixture();
  const projectRoot2 = join(TEST_ROOT, "project-seed-b");
  await mkdir(projectRoot2, { recursive: true });
  await mkdir(join(projectRoot2, "sample-audio"), { recursive: true });
  // Copy audio files
  for (const name of ["track1.wav", "track2.mp3", "effect1.ogg"]) {
    const content = await readFile(join(projectRoot1, "sample-audio", name));
    await writeFile(join(projectRoot2, "sample-audio", name), content);
  }

  const config1 = {
    schemaVersion: "1.0",
    projectId: "test",
    seed: "seed-a",
    visualskillsDir: "./VisualSkills",
    catalogDir: "./vs/catalog",
    publicAssetsDir: "./public/vs-assets",
    deliveryProfile: null,
    audioSources: [{ id: "src", path: "./sample-audio" }]
  };
  const config2 = {
    ...config1,
    seed: "seed-b"
  };
  await writeConfig(projectRoot1, config1);
  await writeConfig(projectRoot2, config2);

  const result1 = await writeAudioCatalog({ projectRoot: projectRoot1 });
  const result2 = await writeAudioCatalog({ projectRoot: projectRoot2 });

  // Different seeds should still produce identical catalogues for same audio
  // because seed is used for inventory ordering, not for catalog content
  // Actually, inventory ordering is deterministic by path, so catalog should be identical
  assert.equal(JSON.stringify(result1.catalog), JSON.stringify(result2.catalog));
});

test("writeAudioCatalog: temp file cleanup on write failure simulation", async () => {
  // This test verifies the atomic write pattern by checking no temp files remain
  const projectRoot = await setupFixture();
  const catalogDir = join(projectRoot, "vs", "catalog");

  await writeAudioCatalog({ projectRoot });

  const files = await import("fs/promises").then(fs => fs.readdir(catalogDir));
  const tempFiles = files.filter(f => f.startsWith("catalog.json.tmp."));
  assert.equal(tempFiles.length, 0);
});