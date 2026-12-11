import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile, mkdir, readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import {
  buildMediaIndex,
  validateMediaIndex,
  saveMediaIndex,
  loadMediaIndex,
  PROBE_VERSION,
  MEDIA_INDEX_SCHEMA_VERSION
} from "../../scripts/analyze/probe.mjs";

function generateDeterministicTimestamp(seed) {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = ((hash << 5) - hash) + seed.charCodeAt(i);
    hash |= 0;
  }
  const baseTime = 1700000000000;
  const offset = Math.abs(hash) % 86400000;
  return new Date(baseTime + offset).toISOString();
}

let testDir;
let projectRoot;

function createTestVideoFile(dir, name, content = "test video content") {
  const filePath = join(dir, name);
  // Create a minimal file - in real tests we'd use actual video files
  // For now, we'll test with mock data since we can't run ffprobe in CI
  return filePath;
}

test.beforeEach(async () => {
  testDir = await mkdtemp(join(tmpdir(), "visualskills-analyze-test-"));
  projectRoot = testDir;
});

test.afterEach(async () => {
  await rm(testDir, { recursive: true, force: true });
});

test("PROBE_VERSION is exported", () => {
  assert.equal(typeof PROBE_VERSION, "string");
  assert.ok(PROBE_VERSION.length > 0);
});

test("MEDIA_INDEX_SCHEMA_VERSION is 1.0", () => {
  assert.equal(MEDIA_INDEX_SCHEMA_VERSION, "1.0");
});

test("generateDeterministicTimestamp produces deterministic output", () => {
  const ts1 = generateDeterministicTimestamp("test-seed");
  const ts2 = generateDeterministicTimestamp("test-seed");
  assert.equal(ts1, ts2);
  assert.ok(ts1.endsWith("Z")); // ISO format
});

test("generateDeterministicTimestamp produces different output for different seeds", () => {
  const ts1 = generateDeterministicTimestamp("seed-1");
  const ts2 = generateDeterministicTimestamp("seed-2");
  assert.notEqual(ts1, ts2);
});

test("validateMediaIndex: valid MediaIndex passes", () => {
  const mediaIndex = {
    mediaIndexSchemaVersion: "1.0",
    mediaIndexId: "mi-abc123",
    sources: [{
      assetId: "src-01",
      sha256: "sha256:" + "a".repeat(64),
      path: "footage/clip1.mp4",
      durationSeconds: 10.5,
      frameRate: 30,
      width: 1920,
      height: 1080,
      rotation: 0,
      hasAudio: true,
      readable: true
    }],
    shots: [],
    signals: [],
    execution: {
      probedAt: "2023-11-14T12:00:00.000Z",
      host: "linux",
      ffmpeg: "7.0.2"
    },
    warnings: []
  };

  const result = validateMediaIndex(mediaIndex);
  assert.equal(result.valid, true);
  assert.deepEqual(result.errors, []);
});

test("validateMediaIndex: invalid schema version fails", () => {
  const mediaIndex = {
    mediaIndexSchemaVersion: "2.0",
    mediaIndexId: "mi-abc123",
    sources: [],
    shots: [],
    signals: [],
    execution: { probedAt: "2023-11-14T12:00:00.000Z", host: "linux", ffmpeg: "7.0.2" },
    warnings: []
  };

  const result = validateMediaIndex(mediaIndex);
  assert.equal(result.valid, false);
  assert.ok(result.errors.some(e => e.includes("mediaIndexSchemaVersion")));
});

test("validateMediaIndex: missing mediaIndexId fails", () => {
  const mediaIndex = {
    mediaIndexSchemaVersion: "1.0",
    mediaIndexId: "",
    sources: [],
    shots: [],
    signals: [],
    execution: { probedAt: "2023-11-14T12:00:00.000Z", host: "linux", ffmpeg: "7.0.2" },
    warnings: []
  };

  const result = validateMediaIndex(mediaIndex);
  assert.equal(result.valid, false);
  assert.ok(result.errors.some(e => e.includes("mediaIndexId")));
});

test("validateMediaIndex: duplicate assetId fails", () => {
  const mediaIndex = {
    mediaIndexSchemaVersion: "1.0",
    mediaIndexId: "mi-abc123",
    sources: [
      { assetId: "src-01", sha256: "sha256:" + "a".repeat(64), path: "a.mp4", durationSeconds: 10, frameRate: 30, width: 1920, height: 1080, rotation: 0, hasAudio: true, readable: true },
      { assetId: "src-01", sha256: "sha256:" + "b".repeat(64), path: "b.mp4", durationSeconds: 10, frameRate: 30, width: 1920, height: 1080, rotation: 0, hasAudio: true, readable: true }
    ],
    shots: [],
    signals: [],
    execution: { probedAt: "2023-11-14T12:00:00.000Z", host: "linux", ffmpeg: "7.0.2" },
    warnings: []
  };

  const result = validateMediaIndex(mediaIndex);
  assert.equal(result.valid, false);
  assert.ok(result.errors.some(e => e.includes("duplicate assetId")));
});

test("validateMediaIndex: readable=false with sha256 fails", () => {
  const mediaIndex = {
    mediaIndexSchemaVersion: "1.0",
    mediaIndexId: "mi-abc123",
    sources: [{
      assetId: "src-01",
      sha256: "sha256:" + "a".repeat(64),
      path: "footage/clip1.mp4",
      durationSeconds: 10.5,
      frameRate: 30,
      width: 1920,
      height: 1080,
      rotation: 0,
      hasAudio: true,
      readable: false
    }],
    shots: [],
    signals: [],
    execution: { probedAt: "2023-11-14T12:00:00.000Z", host: "linux", ffmpeg: "7.0.2" },
    warnings: []
  };

  const result = validateMediaIndex(mediaIndex);
  assert.equal(result.valid, false);
  assert.ok(result.errors.some(e => e.includes("readable=false but sha256 is present")));
});

test("validateMediaIndex: readable=true without sha256 fails", () => {
  const mediaIndex = {
    mediaIndexSchemaVersion: "1.0",
    mediaIndexId: "mi-abc123",
    sources: [{
      assetId: "src-01",
      sha256: null,
      path: "footage/clip1.mp4",
      durationSeconds: 10.5,
      frameRate: 30,
      width: 1920,
      height: 1080,
      rotation: 0,
      hasAudio: true,
      readable: true
    }],
    shots: [],
    signals: [],
    execution: { probedAt: "2023-11-14T12:00:00.000Z", host: "linux", ffmpeg: "7.0.2" },
    warnings: []
  };

  const result = validateMediaIndex(mediaIndex);
  assert.equal(result.valid, false);
  assert.ok(result.errors.some(e => e.includes("readable=true requires valid sha256")));
});

test("validateMediaIndex: shot validation - duplicate shotId fails", () => {
  const mediaIndex = {
    mediaIndexSchemaVersion: "1.0",
    mediaIndexId: "mi-abc123",
    sources: [{
      assetId: "src-01",
      sha256: "sha256:" + "a".repeat(64),
      path: "footage/clip1.mp4",
      durationSeconds: 10.5,
      frameRate: 30,
      width: 1920,
      height: 1080,
      rotation: 0,
      hasAudio: true,
      readable: true
    }],
    shots: [
      { shotId: "src-01#s001", sourceAssetId: "src-01", startSeconds: 0, endSeconds: 5, startFrame: 0, endFrame: 150, detector: "ffmpeg.scdet", confidence: 0.8, contactSheet: "derived/src-01-s001.jpg" },
      { shotId: "src-01#s001", sourceAssetId: "src-01", startSeconds: 5, endSeconds: 10, startFrame: 150, endFrame: 300, detector: "ffmpeg.scdet", confidence: 0.8, contactSheet: "derived/src-01-s001.jpg" }
    ],
    signals: [],
    execution: { probedAt: "2023-11-14T12:00:00.000Z", host: "linux", ffmpeg: "7.0.2" },
    warnings: []
  };

  const result = validateMediaIndex(mediaIndex);
  assert.equal(result.valid, false);
  assert.ok(result.errors.some(e => e.includes("duplicate shotId")));
});

test("validateMediaIndex: shot validation - endSeconds <= startSeconds fails", () => {
  const mediaIndex = {
    mediaIndexSchemaVersion: "1.0",
    mediaIndexId: "mi-abc123",
    sources: [{
      assetId: "src-01",
      sha256: "sha256:" + "a".repeat(64),
      path: "footage/clip1.mp4",
      durationSeconds: 10.5,
      frameRate: 30,
      width: 1920,
      height: 1080,
      rotation: 0,
      hasAudio: true,
      readable: true
    }],
    shots: [
      { shotId: "src-01#s001", sourceAssetId: "src-01", startSeconds: 5, endSeconds: 3, startFrame: 150, endFrame: 90, detector: "ffmpeg.scdet", confidence: 0.8, contactSheet: "derived/src-01-s001.jpg" }
    ],
    signals: [],
    execution: { probedAt: "2023-11-14T12:00:00.000Z", host: "linux", ffmpeg: "7.0.2" },
    warnings: []
  };

  const result = validateMediaIndex(mediaIndex);
  assert.equal(result.valid, false);
  assert.ok(result.errors.some(e => e.includes("endSeconds must be > startSeconds")));
});

test("validateMediaIndex: signal validation - missing fields fails", () => {
  const mediaIndex = {
    mediaIndexSchemaVersion: "1.0",
    mediaIndexId: "mi-abc123",
    sources: [],
    shots: [],
    signals: [
      { shotId: "src-01#s001" } // missing metric, value, source, method
    ],
    execution: { probedAt: "2023-11-14T12:00:00.000Z", host: "linux", ffmpeg: "7.0.2" },
    warnings: []
  };

  const result = validateMediaIndex(mediaIndex);
  assert.equal(result.valid, false);
  assert.ok(result.errors.some(e => e.includes("missing metric")));
  assert.ok(result.errors.some(e => e.includes("missing source")));
  assert.ok(result.errors.some(e => e.includes("missing method")));
});

test("validateMediaIndex: execution metadata required", () => {
  const mediaIndex = {
    mediaIndexSchemaVersion: "1.0",
    mediaIndexId: "mi-abc123",
    sources: [],
    shots: [],
    signals: [],
    execution: { probedAt: "2023-11-14T12:00:00.000Z" }, // missing host, ffmpeg
    warnings: []
  };

  const result = validateMediaIndex(mediaIndex);
  assert.equal(result.valid, false);
  assert.ok(result.errors.some(e => e.includes("execution must contain")));
});