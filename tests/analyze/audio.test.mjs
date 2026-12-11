import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile, mkdir, readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import {
  analyzeAudio,
  validateAudioAnalysis,
  saveAudioAnalysis,
  loadAudioAnalysis,
  generateAnalysisId,
  AUDIO_ANALYSIS_VERSION,
  AUDIO_ANALYSIS_SCHEMA_VERSION
} from "../../scripts/analyze/audio.mjs";

let testDir;
let projectRoot;

test.beforeEach(async () => {
  testDir = await mkdtemp(join(tmpdir(), "visualskills-audio-test-"));
  projectRoot = testDir;
});

test.afterEach(async () => {
  await rm(testDir, { recursive: true, force: true });
});

test("AUDIO_ANALYSIS_VERSION is exported", () => {
  assert.equal(typeof AUDIO_ANALYSIS_VERSION, "string");
  assert.ok(AUDIO_ANALYSIS_VERSION.length > 0);
});

test("AUDIO_ANALYSIS_SCHEMA_VERSION is 1.0", () => {
  assert.equal(AUDIO_ANALYSIS_SCHEMA_VERSION, "1.0");
});

test("generateAnalysisId is deterministic", () => {
  const id1 = generateAnalysisId("sha256:abc", "tool-1.0", { param: "value" }, "payloadhash");
  const id2 = generateAnalysisId("sha256:abc", "tool-1.0", { param: "value" }, "payloadhash");
  assert.equal(id1, id2);
  assert.ok(id1.startsWith("an-"));
});

test("generateAnalysisId changes with different inputs", () => {
  const id1 = generateAnalysisId("sha256:abc", "tool-1.0", { param: "value" }, "payloadhash");
  const id2 = generateAnalysisId("sha256:def", "tool-1.0", { param: "value" }, "payloadhash");
  assert.notEqual(id1, id2);
});

test("validateAudioAnalysis: valid AudioAnalysis passes", () => {
  const audioAnalysis = {
    audioAnalysisSchemaVersion: "1.0",
    analysisId: "an-abc123",
    source: {
      assetId: "src-01",
      sha256: "sha256:" + "a".repeat(64),
      path: "footage/clip1.mp4",
      durationSeconds: 10.5
    },
    payload: {
      duration: 10.5,
      sampleRate: 44100,
      tempo: {
        value: 120.0,
        confidence: 0.8,
        confidenceSource: "derived",
        method: "librosa.beat.beat_track",
        stability: { meanInterval: 0.5, stdInterval: 0.01, cvInterval: 0.02, changes: [] }
      },
      beats: [{ index: 0, t: 0.5, confidence: 0.9, confidenceSource: "derived", method: "librosa.beat.beat_track" }],
      downbeats: [{ index: 0, t: 0.5, confidence: 0.8, confidenceSource: "derived", method: "librosa.beat.beat_track", beatIndex: 0, barIndex: 0 }],
      sections: [{ id: "sec-1", type: "intro", start: 0, end: 10.5, confidence: 0.5 }],
      onsets: [{ index: 0, t: 0.5, strength: 0.8, confidence: 0.7 }],
      spectral: { centroid: [], bandwidth: [], rolloff: [], contrast: [], rms: [], zcr: [], times: [] },
      energyCurve: [],
      dialogueIntervals: [],
      silenceIntervals: [],
      events: [],
      musicalKey: { key: "C", mode: "major", confidence: 0.6, confidenceSource: "derived", method: "librosa.chroma_cqt" }
    },
    payloadSha256: "sha256:" + "b".repeat(64),
    config: { targetSampleRate: 44100, hopLength: 512, nMfcc: 13, sectionCount: 8 },
    execution: {
      analyzedAt: "2023-11-14T12:00:00.000Z",
      host: "linux",
      tool: "librosa",
      toolVersion: "librosa-1.0.1_numpy-2.5.5_scipy-1.18.1",
      pythonVersion: "3.14.7"
    },
    warnings: []
  };

  const result = validateAudioAnalysis(audioAnalysis);
  assert.equal(result.valid, true);
  assert.deepEqual(result.errors, []);
});

test("validateAudioAnalysis: invalid schema version fails", () => {
  const audioAnalysis = {
    audioAnalysisSchemaVersion: "2.0",
    analysisId: "an-abc123",
    source: { assetId: "src-01", sha256: "sha256:" + "a".repeat(64), path: "a.mp4", durationSeconds: 10 },
    payload: {},
    payloadSha256: "sha256:" + "b".repeat(64),
    config: {},
    execution: { analyzedAt: "2023-11-14T12:00:00.000Z", host: "linux", tool: "librosa", toolVersion: "1.0", pythonVersion: "3.14.7" },
    warnings: []
  };

  const result = validateAudioAnalysis(audioAnalysis);
  assert.equal(result.valid, false);
  assert.ok(result.errors.some(e => e.includes("audioAnalysisSchemaVersion")));
});

test("validateAudioAnalysis: missing analysisId fails", () => {
  const audioAnalysis = {
    audioAnalysisSchemaVersion: "1.0",
    analysisId: "",
    source: { assetId: "src-01", sha256: "sha256:" + "a".repeat(64), path: "a.mp4", durationSeconds: 10 },
    payload: {},
    payloadSha256: "sha256:" + "b".repeat(64),
    config: {},
    execution: { analyzedAt: "2023-11-14T12:00:00.000Z", host: "linux", tool: "librosa", toolVersion: "1.0", pythonVersion: "3.14.7" },
    warnings: []
  };

  const result = validateAudioAnalysis(audioAnalysis);
  assert.equal(result.valid, false);
  assert.ok(result.errors.some(e => e.includes("analysisId")));
});

test("validateAudioAnalysis: source validation", () => {
  const audioAnalysis = {
    audioAnalysisSchemaVersion: "1.0",
    analysisId: "an-abc123",
    source: { assetId: "src-01", sha256: "invalid", path: "a.mp4", durationSeconds: 10 },
    payload: {},
    payloadSha256: "sha256:" + "b".repeat(64),
    config: {},
    execution: { analyzedAt: "2023-11-11T12:00:00.000Z", host: "linux", tool: "librosa", toolVersion: "1.0", pythonVersion: "3.14.7" },
    warnings: []
  };

  const result = validateAudioAnalysis(audioAnalysis);
  assert.equal(result.valid, false);
  assert.ok(result.errors.some(e => e.includes("sha256")));
});

test("validateAudioAnalysis: tempo validation", () => {
  const audioAnalysis = {
    audioAnalysisSchemaVersion: "1.0",
    analysisId: "an-abc123",
    source: { assetId: "src-01", sha256: "sha256:" + "a".repeat(64), path: "a.mp4", durationSeconds: 10 },
    payload: {
      duration: 10,
      sampleRate: 44100,
      tempo: { value: -1, confidence: 0.8, confidenceSource: "derived", method: "test", stability: {} },
      beats: [],
      downbeats: [],
      sections: [],
      onsets: [],
      spectral: { centroid: [], bandwidth: [], rolloff: [], contrast: [], rms: [], zcr: [], times: [] },
      energyCurve: [],
      dialogueIntervals: [],
      silenceIntervals: [],
      events: [],
      musicalKey: { key: "C", mode: "major", confidence: 0.5, confidenceSource: "derived", method: "test" }
    },
    payloadSha256: "sha256:" + "b".repeat(64),
    config: {},
    execution: { analyzedAt: "2023-11-14T12:00:00.000Z", host: "linux", tool: "librosa", toolVersion: "1.0", pythonVersion: "3.14.7" },
    warnings: []
  };

  const result = validateAudioAnalysis(audioAnalysis);
  assert.equal(result.valid, false);
  assert.ok(result.errors.some(e => e.includes("tempo.value")));
});

test("validateAudioAnalysis: confidence bounds", () => {
  const audioAnalysis = {
    audioAnalysisSchemaVersion: "1.0",
    analysisId: "an-abc123",
    source: { assetId: "src-01", sha256: "sha256:" + "a".repeat(64), path: "a.mp4", durationSeconds: 10 },
    payload: {
      duration: 10,
      sampleRate: 44100,
      tempo: { value: 120, confidence: 1.5, confidenceSource: "derived", method: "test", stability: {} },
      beats: [],
      downbeats: [],
      sections: [],
      onsets: [],
      spectral: { centroid: [], bandwidth: [], rolloff: [], contrast: [], rms: [], zcr: [], times: [] },
      energyCurve: [],
      dialogueIntervals: [],
      silenceIntervals: [],
      events: [],
      musicalKey: { key: "C", mode: "major", confidence: 0.5, confidenceSource: "derived", method: "test" }
    },
    payloadSha256: "sha256:" + "b".repeat(64),
    config: {},
    execution: { analyzedAt: "2023-11-14T12:00:00.000Z", host: "linux", tool: "librosa", toolVersion: "1.0", pythonVersion: "3.14.7" },
    warnings: []
  };

  const result = validateAudioAnalysis(audioAnalysis);
  assert.equal(result.valid, false);
  assert.ok(result.errors.some(e => e.includes("confidence")));
});

test("validateAudioAnalysis: musical key validation", () => {
  const audioAnalysis = {
    audioAnalysisSchemaVersion: "1.0",
    analysisId: "an-abc123",
    source: { assetId: "src-01", sha256: "sha256:" + "a".repeat(64), path: "a.mp4", durationSeconds: 10 },
    payload: {
      duration: 10,
      sampleRate: 44100,
      tempo: { value: 120, confidence: 0.8, confidenceSource: "derived", method: "test", stability: {} },
      beats: [],
      downbeats: [],
      sections: [],
      onsets: [],
      spectral: { centroid: [], bandwidth: [], rolloff: [], contrast: [], rms: [], zcr: [], times: [] },
      energyCurve: [],
      dialogueIntervals: [],
      silenceIntervals: [],
      events: [],
      musicalKey: { key: "", mode: "major", confidence: 0.5, confidenceSource: "derived", method: "test" }
    },
    payloadSha256: "sha256:" + "b".repeat(64),
    config: {},
    execution: { analyzedAt: "2023-11-14T12:00:00.000Z", host: "linux", tool: "librosa", toolVersion: "1.0", pythonVersion: "3.14.7" },
    warnings: []
  };

  const result = validateAudioAnalysis(audioAnalysis);
  assert.equal(result.valid, false);
  assert.ok(result.errors.some(e => e.includes("musicalKey.key")));
});

test("validateAudioAnalysis: confidenceSource required", () => {
  const audioAnalysis = {
    audioAnalysisSchemaVersion: "1.0",
    analysisId: "an-abc123",
    source: { assetId: "src-01", sha256: "sha256:" + "a".repeat(64), path: "a.mp4", durationSeconds: 10 },
    payload: {
      duration: 10,
      sampleRate: 44100,
      tempo: { value: 120, confidence: 0.8, method: "test", stability: {} }, // missing confidenceSource
      beats: [],
      downbeats: [],
      sections: [],
      onsets: [],
      spectral: { centroid: [], bandwidth: [], rolloff: [], contrast: [], rms: [], zcr: [], times: [] },
      energyCurve: [],
      dialogueIntervals: [],
      silenceIntervals: [],
      events: [],
      musicalKey: { key: "C", mode: "major", confidence: 0.5, confidenceSource: "derived", method: "test" }
    },
    payloadSha256: "sha256:" + "b".repeat(64),
    config: {},
    execution: { analyzedAt: "2023-11-14T12:00:00.000Z", host: "linux", tool: "librosa", toolVersion: "1.0", pythonVersion: "3.14.7" },
    warnings: []
  };

  const result = validateAudioAnalysis(audioAnalysis);
  assert.equal(result.valid, false);
  assert.ok(result.errors.some(e => e.includes("confidenceSource")));
});