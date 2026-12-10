import test from "node:test";
import assert from "node:assert/strict";
import { tmpdir } from "node:os";
import { mkdtemp, writeFile, rm, mkdir, symlink, stat, unlink } from "node:fs/promises";
import path from "node:path";
import { constants } from "node:fs";

import {
  VisualSkillsInventoryError,
  buildAudioInventory
} from "../../scripts/audio/inventory.mjs";

const SUPPORTED_EXTS = ["wav", "mp3", "m4a", "aac", "flac", "ogg", "opus", "aiff", "aif", "wma"];

/**
 * Create a temporary directory structure with test audio files.
 */
async function createAudioFixture() {
  const root = await mkdtemp(path.join(tmpdir(), "vs-inventory-test-"));
  const sourceRoot = path.join(root, "audio-source");
  await mkdir(sourceRoot, { recursive: true });

  // Create test files with known content for deterministic hashes
  const files = {
    "track1.wav": "RIFF....WAVEfmt ", // Minimal WAV-like content
    "track2.mp3": "ID3....MP3 content",
    "track3.flac": "fLaC....FLAC content",
    "track4.ogg": "OggS....OGG content",
    "subdir/nested.aiff": "FORM....AIFF content",
    "subdir/deep/track.opus": "OpusHead....OPUS content",
    "UPPERCASE.WAV": "uppercase extension test",
    "mixed.CaSe.Mp3": "mixed case extension",
    "noext": "no extension file",
    "readme.txt": "not an audio file",
    ".hidden.wav": "hidden file",
  };

  for (const [relPath, content] of Object.entries(files)) {
    const absPath = path.join(sourceRoot, relPath);
    await mkdir(path.dirname(absPath), { recursive: true });
    await writeFile(absPath, content, "utf8");
  }

  // Create a symlink to test symlink refusal (only on supported platforms)
  let symlinkCreated = false;
  if (process.platform !== "win32") {
    try {
      await symlink(path.join(sourceRoot, "track1.wav"), path.join(sourceRoot, "symlink.wav"));
      symlinkCreated = true;
    } catch {
      // Symlinks may not be supported in some environments
    }
  }

  // Create a symlink directory
  let symlinkDirCreated = false;
  if (process.platform !== "win32") {
    try {
      await mkdir(path.join(sourceRoot, "real-dir"), { recursive: true });
      await writeFile(path.join(sourceRoot, "real-dir", "inside.wav"), "inside content", "utf8");
      await symlink(path.join(sourceRoot, "real-dir"), path.join(sourceRoot, "symlink-dir"));
      symlinkDirCreated = true;
    } catch {
      // Symlinks may not be supported
    }
  }

  return { root, sourceRoot, symlinkCreated, symlinkDirCreated, cleanup: async () => rm(root, { recursive: true, force: true }) };
}

/**
 * Build a minimal resolved config for testing.
 */
function makeResolvedConfig(sourceId, sourcePath) {
  return {
    audioSources: [{ id: sourceId, resolvedPath: sourcePath, origin: "path" }],
    visualskillsDir: "/tmp/vs",
    catalogDir: "/tmp/catalog",
    publicAssetsDir: "/tmp/public",
    deliveryProfile: null,
    projectId: null,
    seed: null,
    schemaVersion: "1.0",
    projectRoot: "/tmp",
    configPath: "/tmp/visualskills.config.json",
    unavailableAudioSources: [],
    raw: {}
  };
}

test("buildAudioInventory: discovers supported audio files recursively", async () => {
  const { sourceRoot, cleanup } = await createAudioFixture();
  try {
    const config = makeResolvedConfig("test-source", sourceRoot);
    const inventory = await buildAudioInventory(config);

    // Should find: track1.wav, track2.mp3, track3.flac, track4.ogg, nested.aiff, track.opus,
    // UPPERCASE.WAV, mixed.CaSe.Mp3, .hidden.wav, real-dir/inside.wav (real dir, not symlink)
    // Should NOT find: noext, readme.txt, symlink.wav (symlink file), symlink-dir (symlink dir)
    const expectedCount = 10;
    assert.equal(inventory.records.length, expectedCount, `Expected ${expectedCount} records, got ${inventory.records.length}`);

    const extensions = new Set(inventory.records.map(r => r.extension));
    for (const ext of ["wav", "mp3", "flac", "ogg", "aiff", "opus"]) {
      assert.ok(extensions.has(ext), `Missing extension: ${ext}`);
    }

    // Check sourceSummaries
    assert.equal(inventory.sourceSummaries.length, 1);
    assert.equal(inventory.sourceSummaries[0].sourceId, "test-source");
    assert.equal(inventory.sourceSummaries[0].fileCount, expectedCount);
    assert.equal(inventory.sourceSummaries[0].rootPath, sourceRoot);
  } finally {
    await cleanup();
  }
});

test("buildAudioInventory: returns deterministic ordering by sourceId then relativePath", async () => {
  const { sourceRoot, cleanup } = await createAudioFixture();
  try {
    const config = makeResolvedConfig("test-source", sourceRoot);
    const inv1 = await buildAudioInventory(config);
    const inv2 = await buildAudioInventory(config);

    assert.equal(inv1.records.length, inv2.records.length);
    for (let i = 0; i < inv1.records.length; i++) {
      assert.equal(inv1.records[i].assetId, inv2.records[i].assetId);
      assert.equal(inv1.records[i].relativePath, inv2.records[i].relativePath);
      assert.equal(inv1.records[i].sha256, inv2.records[i].sha256);
    }
  } finally {
    await cleanup();
  }
});

test("buildAudioInventory: records have correct structure", async () => {
  const { sourceRoot, cleanup } = await createAudioFixture();
  try {
    const config = makeResolvedConfig("test-source", sourceRoot);
    const inventory = await buildAudioInventory(config);

    for (const record of inventory.records) {
      assert.ok(record.sourceId === "test-source");
      assert.ok(typeof record.relativePath === "string" && record.relativePath.length > 0);
      assert.ok(typeof record.fileName === "string" && record.fileName.length > 0);
      assert.ok(typeof record.extension === "string" && record.extension.length > 0);
      assert.ok(Number.isInteger(record.fileSizeBytes) && record.fileSizeBytes > 0);
      assert.ok(typeof record.sha256 === "string" && /^[a-f0-9]{64}$/.test(record.sha256));
      // relativePath should use forward slashes
      assert.ok(!record.relativePath.includes("\\"));
      // fileName should match last segment of relativePath
      const lastSegment = record.relativePath.split("/").pop();
      assert.equal(record.fileName, lastSegment);
      // extension should match fileName
      const ext = path.posix.extname(record.fileName).slice(1).toLowerCase();
      assert.equal(record.extension, ext);
    }
  } finally {
    await cleanup();
  }
});

test("buildAudioInventory: case-insensitive extension matching", async () => {
  const { sourceRoot, cleanup } = await createAudioFixture();
  try {
    const config = makeResolvedConfig("test-source", sourceRoot);
    const inventory = await buildAudioInventory(config);

    const exts = inventory.records.map(r => r.extension).sort();
    // Should have 4 wav entries: track1.wav, UPPERCASE.WAV, .hidden.wav, real-dir/inside.wav
    const wavCount = exts.filter(e => e === "wav").length;
    assert.equal(wavCount, 4);

    // Should have mp3 entries (track2.mp3 and mixed.CaSe.Mp3)
    const mp3Count = exts.filter(e => e === "mp3").length;
    assert.equal(mp3Count, 2);
  } finally {
    await cleanup();
  }
});

test("buildAudioInventory: ignores non-audio files", async () => {
  const { sourceRoot, cleanup } = await createAudioFixture();
  try {
    const config = makeResolvedConfig("test-source", sourceRoot);
    const inventory = await buildAudioInventory(config);

    const fileNames = inventory.records.map(r => r.fileName);
    assert.ok(!fileNames.includes("readme.txt"));
    assert.ok(!fileNames.includes("noext"));
  } finally {
    await cleanup();
  }
});

test("buildAudioInventory: ignores symbolic links to files", async () => {
  const { sourceRoot, symlinkCreated, cleanup } = await createAudioFixture();
  try {
    if (!symlinkCreated) {
      console.log("Skipping symlink test - symlinks not supported in this environment");
      return;
    }
    const config = makeResolvedConfig("test-source", sourceRoot);
    const inventory = await buildAudioInventory(config);

    const fileNames = inventory.records.map(r => r.fileName);
    assert.ok(!fileNames.includes("symlink.wav"), "Symlink file should be ignored");
  } finally {
    await cleanup();
  }
});

test("buildAudioInventory: ignores symbolic link directories", async () => {
  const { sourceRoot, symlinkDirCreated, cleanup } = await createAudioFixture();
  try {
    if (!symlinkDirCreated) {
      console.log("Skipping symlink dir test - symlinks not supported in this environment");
      return;
    }
    const config = makeResolvedConfig("test-source", sourceRoot);
    const inventory = await buildAudioInventory(config);

    // The file inside the real directory should be found, but not via the symlink
    // Since we only scan the source root once, and symlink-dir is a symlink, it should be skipped
    const relativePaths = inventory.records.map(r => r.relativePath);
    // The file inside real-dir should be found
    assert.ok(relativePaths.some(p => p.includes("real-dir/inside.wav")));
    // No files should have symlink-dir in their path
    assert.ok(!relativePaths.some(p => p.includes("symlink-dir")));
  } finally {
    await cleanup();
  }
});

test("buildAudioInventory: multiple sources scanned and sorted", async () => {
  const { root, cleanup } = await createAudioFixture();
  try {
    const source1 = path.join(root, "source1");
    const source2 = path.join(root, "source2");
    await mkdir(source1, { recursive: true });
    await mkdir(source2, { recursive: true });
    await writeFile(path.join(source1, "a.wav"), "content a", "utf8");
    await writeFile(path.join(source2, "b.mp3"), "content b", "utf8");

    const config = {
      audioSources: [
        { id: "source-b", resolvedPath: source2, origin: "path" },
        { id: "source-a", resolvedPath: source1, origin: "path" }
      ],
      visualskillsDir: "/tmp/vs",
      catalogDir: "/tmp/catalog",
      publicAssetsDir: "/tmp/public",
      deliveryProfile: null,
      projectId: null,
      seed: null,
      schemaVersion: "1.0",
      projectRoot: "/tmp",
      configPath: "/tmp/visualskills.config.json",
      unavailableAudioSources: [],
      raw: {}
    };

    const inventory = await buildAudioInventory(config);

    assert.equal(inventory.records.length, 2);
    // Sorted by sourceId first
    assert.equal(inventory.records[0].sourceId, "source-a");
    assert.equal(inventory.records[1].sourceId, "source-b");

    assert.equal(inventory.sourceSummaries.length, 2);
    assert.equal(inventory.sourceSummaries[0].sourceId, "source-a");
    assert.equal(inventory.sourceSummaries[1].sourceId, "source-b");
  } finally {
    await cleanup();
  }
});

test("buildAudioInventory: fails closed on invalid config object", async () => {
  await assert.rejects(
    buildAudioInventory(null),
    (err) => err instanceof VisualSkillsInventoryError && err.code === "INVALID_CONFIG"
  );
  await assert.rejects(
    buildAudioInventory("not-an-object"),
    (err) => err instanceof VisualSkillsInventoryError && err.code === "INVALID_CONFIG"
  );
});

test("buildAudioInventory: fails closed on missing audioSources array", async () => {
  await assert.rejects(
    buildAudioInventory({ audioSources: "not-array" }),
    (err) => err instanceof VisualSkillsInventoryError && err.code === "INVALID_CONFIG"
  );
  await assert.rejects(
    buildAudioInventory({}),
    (err) => err instanceof VisualSkillsInventoryError && err.code === "INVALID_CONFIG"
  );
});

test("buildAudioInventory: fails closed on invalid source object", async () => {
  await assert.rejects(
    buildAudioInventory({ audioSources: ["not-object"] }),
    (err) => err instanceof VisualSkillsInventoryError && err.code === "INVALID_CONFIG"
  );
});

test("buildAudioInventory: fails closed on missing source id", async () => {
  await assert.rejects(
    buildAudioInventory({ audioSources: [{ resolvedPath: "/tmp" }] }),
    (err) => err instanceof VisualSkillsInventoryError && err.code === "INVALID_CONFIG"
  );
});

test("buildAudioInventory: fails closed on missing resolvedPath", async () => {
  await assert.rejects(
    buildAudioInventory({ audioSources: [{ id: "s1" }] }),
    (err) => err instanceof VisualSkillsInventoryError && err.code === "INVALID_CONFIG"
  );
});

test("buildAudioInventory: fails closed on duplicate source ids", async () => {
  await assert.rejects(
    buildAudioInventory({ audioSources: [{ id: "s1", resolvedPath: "/tmp/a" }, { id: "s1", resolvedPath: "/tmp/b" }] }),
    (err) => err instanceof VisualSkillsInventoryError && err.code === "INVALID_CONFIG"
  );
});

test("buildAudioInventory: SHA-256 is deterministic for same content", async () => {
  const { root, cleanup } = await createAudioFixture();
  try {
    const source1 = path.join(root, "src1");
    const source2 = path.join(root, "src2");
    await mkdir(source1, { recursive: true });
    await mkdir(source2, { recursive: true });
    const content = "identical content for hash test";
    await writeFile(path.join(source1, "file.wav"), content, "utf8");
    await writeFile(path.join(source2, "file.wav"), content, "utf8");

    const config = {
      audioSources: [
        { id: "src1", resolvedPath: source1, origin: "path" },
        { id: "src2", resolvedPath: source2, origin: "path" }
      ],
      visualskillsDir: "/tmp/vs",
      catalogDir: "/tmp/catalog",
      publicAssetsDir: "/tmp/public",
      deliveryProfile: null,
      projectId: null,
      seed: null,
      schemaVersion: "1.0",
      projectRoot: "/tmp",
      configPath: "/tmp/visualskills.config.json",
      unavailableAudioSources: [],
      raw: {}
    };

    const inventory = await buildAudioInventory(config);
    assert.equal(inventory.records.length, 2);
    assert.equal(inventory.records[0].sha256, inventory.records[1].sha256);
    // Different sourceId + same relativePath = different assetId (verified in catalog test)
  } finally {
    await cleanup();
  }
});

test("buildAudioInventory: file size from fstat on opened handle", async () => {
  const { sourceRoot, cleanup } = await createAudioFixture();
  try {
    const config = makeResolvedConfig("test-source", sourceRoot);
    const inventory = await buildAudioInventory(config);

    for (const record of inventory.records) {
      assert.ok(Number.isInteger(record.fileSizeBytes));
      assert.ok(record.fileSizeBytes > 0);
      // Size should match the actual content we wrote
      const expectedSizes = {
        "track1.wav": 16,
        "track2.mp3": 18,
        "track3.flac": 20,
        "track4.ogg": 19,
        "nested.aiff": 20,
        "track.opus": 24,
        "UPPERCASE.WAV": 24,
        "mixed.CaSe.Mp3": 20,
        ".hidden.wav": 11,
        "inside.wav": 14
      };
      const expected = expectedSizes[record.fileName];
      if (expected !== undefined) {
        assert.equal(record.fileSizeBytes, expected, `Size mismatch for ${record.fileName}`);
      }
    }
  } finally {
    await cleanup();
  }
});

test("VisualSkillsInventoryError: has code and message", () => {
  const err = new VisualSkillsInventoryError("TEST_CODE", "Test message");
  assert.equal(err.name, "VisualSkillsInventoryError");
  assert.equal(err.code, "TEST_CODE");
  assert.equal(err.message, "Test message");
  assert.ok(err instanceof Error);
});

// Platform-specific test: fails closed on Windows (or where O_NOFOLLOW not available)
// This test documents the expected behavior; it will pass on Linux/macOS and we just verify the error code exists
test("buildAudioInventory: PLATFORM_UNSAFE error code exists", () => {
  assert.ok(VisualSkillsInventoryError);
  // The actual platform test would require mocking process.platform or running on Windows
  // We verify the error class can be instantiated with that code
  const err = new VisualSkillsInventoryError("PLATFORM_UNSAFE", "Test");
  assert.equal(err.code, "PLATFORM_UNSAFE");
});