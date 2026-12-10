import test from "node:test";
import assert from "node:assert/strict";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { mkdtemp, rm, writeFile, mkdir } from "node:fs/promises";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
import { validateSync, evaluateRenderedSyncEvidence, isValidInspectedAt } from "../../scripts/qa/validate-sync.mjs";
import {
  sceneAbsoluteRange,
  shotAbsoluteRange,
  validateMusicCue,
  validateMusicCueOverlap,
  validateCoverage,
  validateCaptionBounds,
  validateSfxAnchor
} from "../../scripts/qa/utils/timing.mjs";

const __dirname = fileURLToPath(new URL(".", import.meta.url));
const TEST_ROOT = join(__dirname, "../../.tmp/test-qa-sync");

async function setupTestDir() {
  await rm(TEST_ROOT, { recursive: true, force: true });
  await mkdir(TEST_ROOT, { recursive: true });
  const testDir = await mkdtemp(join(TEST_ROOT, "test-"));
  return testDir;
}

function makeStoryboard(scenes) {
  return { schemaVersion: "1.0", scenes };
}

function makeSpec(audioAssets = [], visualAssets = []) {
  return { schemaVersion: "1.0", audioAssets, visualAssets };
}

function makeScene(sceneId, startPercent, endPercent, shots = []) {
  return { sceneId, startPercent, endPercent, shots };
}

function makeShot(shotId, startPercent, endPercent, captions = [], audioCues = [], intentional = false) {
  return { shotId, startPercent, endPercent, captions, audioCues, intentional };
}

function makeCaption(startOffset, endOffset, text, intentional = false) {
  return { startOffset, endOffset, text, intentional };
}

function makeSfxCue(anchorTime, assetRef) {
  return { type: "sfx", anchorTime, assetRef };
}

function makeMusicCue(scope, startTime, endTime, assetRef, sceneId = null) {
  return { type: "music", scope, startTime, endTime, assetRef, sceneId };
}

// --- Timing utility tests ---

test("timing: sceneAbsoluteRange converts percentages correctly", () => {
  const scene = { startPercent: 0, endPercent: 50 };
  const range = sceneAbsoluteRange(scene, 30);
  assert.equal(range.start, 0);
  assert.equal(range.end, 15);
  assert.equal(range.duration, 15);
});

test("timing: sceneAbsoluteRange throws on invalid percentages", () => {
  assert.throws(() => sceneAbsoluteRange({ startPercent: -1, endPercent: 50 }, 30), /percentages must be in \[0, 100\]/);
  assert.throws(() => sceneAbsoluteRange({ startPercent: 50, endPercent: 30 }, 30), /endPercent must be greater/);
});

test("timing: shotAbsoluteRange converts scene-relative percentages correctly", () => {
  const scene = { startPercent: 0, endPercent: 50 }; // 0-15s
  const shot = { startPercent: 0, endPercent: 100 };
  const range = shotAbsoluteRange(shot, scene, 30);
  assert.equal(range.start, 0);
  assert.equal(range.end, 15);
  assert.equal(range.duration, 15);
});

test("timing: shotAbsoluteRange with partial shot", () => {
  const scene = { startPercent: 0, endPercent: 100 }; // 0-30s
  const shot = { startPercent: 25, endPercent: 75 }; // 25%-75% of scene = 7.5s-22.5s
  const range = shotAbsoluteRange(shot, scene, 30);
  assert.equal(range.start, 7.5);
  assert.equal(range.end, 22.5);
  assert.equal(range.duration, 15);
});

test("timing: validateMusicCue timeline scope within bounds passes", () => {
  const scenes = [makeScene("s1", 0, 100)];
  const cue = makeMusicCue("timeline", 0, 30, "music-1");
  const result = validateMusicCue(cue, scenes, 30);
  assert.equal(result.valid, true);
  assert.equal(result.errors.length, 0);
});

test("timing: validateMusicCue timeline scope exceeding bounds fails", () => {
  const scenes = [makeScene("s1", 0, 100)];
  const cue = makeMusicCue("timeline", -1, 30, "music-1");
  const result = validateMusicCue(cue, scenes, 30);
  assert.equal(result.valid, false);
  assert.ok(result.errors.some(e => e.includes("within")));
});

test("timing: validateMusicCue scene scope requires sceneId", () => {
  const scenes = [makeScene("s1", 0, 50)];
  const cue = makeMusicCue("scene", 0, 15, "music-1");
  const result = validateMusicCue(cue, scenes, 30);
  assert.equal(result.valid, false);
  assert.ok(result.errors.some(e => e.includes("requires sceneId")));
});

test("timing: validateMusicCue scene scope validates bounds", () => {
  const scenes = [makeScene("s1", 0, 50)]; // 0-15s
  const cue = makeMusicCue("scene", 0, 20, "music-1", "s1"); // exceeds scene
  const result = validateMusicCue(cue, scenes, 30);
  assert.equal(result.valid, false);
  assert.ok(result.errors.some(e => e.includes("within scene")));
});

test("timing: validateCoverage contiguous scenes passes", () => {
  const scenes = [
    { sceneId: "s1", startPercent: 0, endPercent: 50 },
    { sceneId: "s2", startPercent: 50, endPercent: 100 }
  ];
  const result = validateCoverage(scenes, { videoDuration: 30 });
  assert.equal(result.valid, true);
  assert.equal(result.errors.length, 0);
});

test("timing: validateCoverage scene gap fails", () => {
  const scenes = [
    { sceneId: "s1", startPercent: 0, endPercent: 40 },
    { sceneId: "s2", startPercent: 60, endPercent: 100 }
  ];
  const result = validateCoverage(scenes, { videoDuration: 30 });
  assert.equal(result.valid, false);
  assert.ok(result.errors.some(e => e.includes("Gap")));
});

test("timing: validateCoverage scene overlap fails", () => {
  const scenes = [
    { sceneId: "s1", startPercent: 0, endPercent: 60 },
    { sceneId: "s2", startPercent: 50, endPercent: 100 }
  ];
  const result = validateCoverage(scenes, { videoDuration: 30 });
  assert.equal(result.valid, false);
  assert.ok(result.errors.some(e => e.includes("Overlap")));
});

test("timing: validateCoverage intentional gap allowed with flag", () => {
  const scenes = [
    { sceneId: "s1", startPercent: 0, endPercent: 40, intentional: true },
    { sceneId: "s2", startPercent: 60, endPercent: 100, intentional: true }
  ];
  const result = validateCoverage(scenes, { videoDuration: 30, allowIntentionalGaps: true });
  assert.equal(result.valid, true);
  assert.ok(result.warnings.some(w => w.includes("Intentional gap")));
});

test("timing: validateCaptionBounds within shot passes", () => {
  const shotRange = { start: 5, end: 10 };
  const caption = makeCaption(6, 9, "Test");
  const result = validateCaptionBounds(caption, shotRange);
  assert.equal(result.valid, true);
});

test("timing: validateCaptionBounds exceeding shot fails", () => {
  const shotRange = { start: 5, end: 10 };
  const caption = makeCaption(4, 11, "Test");
  const result = validateCaptionBounds(caption, shotRange);
  assert.equal(result.valid, false);
  assert.ok(result.errors.some(e => e.includes("exceeds shot bounds")));
});

test("timing: validateSfxAnchor within shot passes", () => {
  const shotRange = { start: 5, end: 10 };
  const sfx = makeSfxCue(7, "asset-1");
  const result = validateSfxAnchor(sfx, shotRange);
  assert.equal(result.valid, true);
});

test("timing: validateSfxAnchor outside shot fails", () => {
  const shotRange = { start: 5, end: 10 };
  const sfx = makeSfxCue(12, "asset-1");
  const result = validateSfxAnchor(sfx, shotRange);
  assert.equal(result.valid, false);
  assert.ok(result.errors.some(e => e.includes("outside shot bounds")));
});

// --- validate-sync integration tests ---

test("validate-sync: valid storyboard and spec passes", async () => {
  const testDir = await setupTestDir();
  const storyboard = makeStoryboard([
    makeScene("s1", 0, 50, [
      makeShot("shot-1", 0, 100, [makeCaption(1, 14, "Test")], [makeSfxCue(2, "asset-1")])
    ]),
    makeScene("s2", 50, 100, [
      makeShot("shot-2", 0, 100, [makeCaption(16, 29, "Test")], [makeMusicCue("timeline", 15, 30, "music-1")])
    ])
  ]);
  const spec = makeSpec(
    [{ assetId: "asset-1" }],
    [{ assetId: "vis-1" }]
  );
  await writeFile(join(testDir, "storyboard.json"), JSON.stringify(storyboard));
  await writeFile(join(testDir, "spec.json"), JSON.stringify(spec));
  await writeFile(join(testDir, "catalog.json"), JSON.stringify({ assets: [{ assetId: "asset-1" }, { assetId: "music-1" }] }));
  await writeFile(join(testDir, "provenance.json"), JSON.stringify({ assets: [{ assetId: "vis-1" }] }));

  const result = await validateSync({
    storyboardPath: join(testDir, "storyboard.json"),
    productionSpecPath: join(testDir, "spec.json"),
    audioCataloguePath: join(testDir, "catalog.json"),
    visualProvenancePath: join(testDir, "provenance.json"),
    videoDurationSeconds: 30
  });

  assert.equal(result.passed, true);
  assert.equal(result.summary.errors, 0);
});

test("validate-sync: scene gap fails", async () => {
  const testDir = await setupTestDir();
  const storyboard = makeStoryboard([
    makeScene("s1", 0, 40, [makeShot("shot-1", 0, 100)]),
    makeScene("s2", 60, 100, [makeShot("shot-2", 0, 100)])
  ]);
  const spec = makeSpec();
  await writeFile(join(testDir, "storyboard.json"), JSON.stringify(storyboard));
  await writeFile(join(testDir, "spec.json"), JSON.stringify(spec));

  const result = await validateSync({
    storyboardPath: join(testDir, "storyboard.json"),
    productionSpecPath: join(testDir, "spec.json"),
    videoDurationSeconds: 30
  });

  assert.equal(result.passed, false);
  assert.ok(result.checks.sceneCoverage.errors.some(e => e.includes("Gap")));
});

test("validate-sync: shot gap fails", async () => {
  const testDir = await setupTestDir();
  const storyboard = makeStoryboard([
    makeScene("s1", 0, 100, [
      makeShot("shot-1", 0, 50),
      makeShot("shot-2", 60, 100)
    ])
  ]);
  const spec = makeSpec();
  await writeFile(join(testDir, "storyboard.json"), JSON.stringify(storyboard));
  await writeFile(join(testDir, "spec.json"), JSON.stringify(spec));

  const result = await validateSync({
    storyboardPath: join(testDir, "storyboard.json"),
    productionSpecPath: join(testDir, "spec.json"),
    videoDurationSeconds: 30
  });

  assert.equal(result.passed, false);
  assert.ok(result.checks.shotCoverage.errors.some(e => e.includes("Gap")));
});

test("validate-sync: intentional shot gap allowed", async () => {
  const testDir = await setupTestDir();
  const storyboard = makeStoryboard([
    makeScene("s1", 0, 100, [
      makeShot("shot-1", 0, 50, [], [], true),
      makeShot("shot-2", 60, 100, [], [], true)
    ])
  ]);
  const spec = makeSpec();
  await writeFile(join(testDir, "storyboard.json"), JSON.stringify(storyboard));
  await writeFile(join(testDir, "spec.json"), JSON.stringify(spec));

  const result = await validateSync({
    storyboardPath: join(testDir, "storyboard.json"),
    productionSpecPath: join(testDir, "spec.json"),
    videoDurationSeconds: 30
  });

  assert.equal(result.passed, true);
  assert.ok(result.checks.shotCoverage.warnings.some(w => w.includes("Intentional gap")));
});

test("validate-sync: caption outside shot bounds fails", async () => {
  const testDir = await setupTestDir();
  const storyboard = makeStoryboard([
    makeScene("s1", 0, 100, [
      makeShot("shot-1", 0, 100, [makeCaption(35, 40, "Test")]) // shot is 0-30s, caption at 35-40s
    ])
  ]);
  const spec = makeSpec();
  await writeFile(join(testDir, "storyboard.json"), JSON.stringify(storyboard));
  await writeFile(join(testDir, "spec.json"), JSON.stringify(spec));

  const result = await validateSync({
    storyboardPath: join(testDir, "storyboard.json"),
    productionSpecPath: join(testDir, "spec.json"),
    videoDurationSeconds: 30
  });

  assert.equal(result.passed, false);
  assert.ok(result.checks.captionBounds.errors.some(e => e.includes("exceeds shot bounds")));
});

test("validate-sync: SFX anchor outside shot bounds fails", async () => {
  const testDir = await setupTestDir();
  const storyboard = makeStoryboard([
    makeScene("s1", 0, 100, [
      makeShot("shot-1", 0, 100, [], [makeSfxCue(35, "asset-1")]) // shot is 0-30s
    ])
  ]);
  const spec = makeSpec();
  await writeFile(join(testDir, "storyboard.json"), JSON.stringify(storyboard));
  await writeFile(join(testDir, "spec.json"), JSON.stringify(spec));

  const result = await validateSync({
    storyboardPath: join(testDir, "storyboard.json"),
    productionSpecPath: join(testDir, "spec.json"),
    videoDurationSeconds: 30
  });

  assert.equal(result.passed, false);
  assert.ok(result.checks.sfxAnchorBounds.errors.some(e => e.includes("outside shot bounds")));
});

test("validate-sync: music cue scene scope without sceneId fails", async () => {
  const testDir = await setupTestDir();
  const storyboard = makeStoryboard([
    makeScene("s1", 0, 100, [
      makeShot("shot-1", 0, 100, [], [makeMusicCue("scene", 0, 30, "music-1")]) // missing sceneId
    ])
  ]);
  const spec = makeSpec();
  await writeFile(join(testDir, "storyboard.json"), JSON.stringify(storyboard));
  await writeFile(join(testDir, "spec.json"), JSON.stringify(spec));

  const result = await validateSync({
    storyboardPath: join(testDir, "storyboard.json"),
    productionSpecPath: join(testDir, "spec.json"),
    videoDurationSeconds: 30
  });

  assert.equal(result.passed, false);
  assert.ok(result.checks.musicCueBounds.errors.some(e => e.includes("requires sceneId")));
});

test("validate-sync: music cue scene scope exceeding scene bounds fails", async () => {
  const testDir = await setupTestDir();
  const storyboard = makeStoryboard([
    makeScene("s1", 0, 50, [ // scene 0-15s
      makeShot("shot-1", 0, 100, [], [makeMusicCue("scene", 0, 30, "music-1", "s1")]) // cue 0-30s exceeds scene
    ])
  ]);
  const spec = makeSpec();
  await writeFile(join(testDir, "storyboard.json"), JSON.stringify(storyboard));
  await writeFile(join(testDir, "spec.json"), JSON.stringify(spec));

  const result = await validateSync({
    storyboardPath: join(testDir, "storyboard.json"),
    productionSpecPath: join(testDir, "spec.json"),
    videoDurationSeconds: 30
  });

  assert.equal(result.passed, false);
  assert.ok(result.checks.musicCueBounds.errors.some(e => e.includes("within scene")));
});

test("validate-sync: audio asset reference missing from catalogue fails", async () => {
  const testDir = await setupTestDir();
  const storyboard = makeStoryboard([makeScene("s1", 0, 100, [makeShot("shot-1", 0, 100)])]);
  const spec = makeSpec([{ assetId: "missing-asset" }]);
  await writeFile(join(testDir, "storyboard.json"), JSON.stringify(storyboard));
  await writeFile(join(testDir, "spec.json"), JSON.stringify(spec));
  await writeFile(join(testDir, "catalog.json"), JSON.stringify({ assets: [] }));

  const result = await validateSync({
    storyboardPath: join(testDir, "storyboard.json"),
    productionSpecPath: join(testDir, "spec.json"),
    audioCataloguePath: join(testDir, "catalog.json"),
    videoDurationSeconds: 30
  });

  assert.equal(result.passed, false);
  assert.ok(result.checks.audioAssetReferences.errors.some(e => e.includes("not found in catalogue")));
});

test("validate-sync: visual asset reference missing from provenance fails", async () => {
  const testDir = await setupTestDir();
  const storyboard = makeStoryboard([makeScene("s1", 0, 100, [makeShot("shot-1", 0, 100)])]);
  const spec = makeSpec([], [{ assetId: "missing-visual" }]);
  await writeFile(join(testDir, "storyboard.json"), JSON.stringify(storyboard));
  await writeFile(join(testDir, "spec.json"), JSON.stringify(spec));
  await writeFile(join(testDir, "provenance.json"), JSON.stringify({ assets: [] }));

  const result = await validateSync({
    storyboardPath: join(testDir, "storyboard.json"),
    productionSpecPath: join(testDir, "spec.json"),
    visualProvenancePath: join(testDir, "provenance.json"),
    videoDurationSeconds: 30
  });

  assert.equal(result.passed, false);
  assert.ok(result.checks.visualAssetReferences.errors.some(e => e.includes("not found in provenance")));
});

test("validate-sync: timeline bounds check catches invalid scene percentages", async () => {
  const testDir = await setupTestDir();
  const storyboard = makeStoryboard([
    makeScene("s1", 0, 120, [makeShot("shot-1", 0, 100)]) // scene ends at 120% - invalid
  ]);
  const spec = makeSpec();
  await writeFile(join(testDir, "storyboard.json"), JSON.stringify(storyboard));
  await writeFile(join(testDir, "spec.json"), JSON.stringify(spec));

  const result = await validateSync({
    storyboardPath: join(testDir, "storyboard.json"),
    productionSpecPath: join(testDir, "spec.json"),
    videoDurationSeconds: 30
  });

  assert.equal(result.passed, false);
  // Scene validation should catch this first
  assert.ok(result.checks.sceneCoverage.errors.some(e => e.includes("percentages must be in [0, 100]")));
});

// --- Music overlap / crossfade tests ---

function overlapCues(specs) {
  return specs.map((s, i) => ({ cueId: `cue-${i}`, assetRef: s.assetRef ?? "music-1", startTime: s.start, endTime: s.end, ...(s.crossfade !== undefined ? { crossfade: s.crossfade } : {}) }));
}

test("overlap: adjacent cues do not overlap", () => {
  const r = validateMusicCueOverlap(overlapCues([{ start: 0, end: 10 }, { start: 10, end: 20 }]));
  assert.equal(r.valid, true);
  assert.equal(r.overlaps.length, 0);
});

test("overlap: undeclared same-asset overlap fails", () => {
  const r = validateMusicCueOverlap(overlapCues([{ start: 0, end: 10 }, { start: 8, end: 20 }]));
  assert.equal(r.valid, false);
  assert.ok(r.errors.some(e => e.includes("crossfade not declared on both")));
});

test("overlap: crossfade on both cues same asset passes as declared", () => {
  const r = validateMusicCueOverlap(overlapCues([{ start: 0, end: 10, crossfade: true }, { start: 8, end: 20, crossfade: true }]));
  assert.equal(r.valid, true);
  assert.equal(r.overlaps[0].kind, "crossfade");
});

test("overlap: one-sided crossfade fails", () => {
  const r = validateMusicCueOverlap(overlapCues([{ start: 0, end: 10, crossfade: true }, { start: 8, end: 20 }]));
  assert.equal(r.valid, false);
});

test("overlap: flagged different-asset overlap fails", () => {
  const r = validateMusicCueOverlap(overlapCues([{ start: 0, end: 10, crossfade: true }, { start: 8, end: 20, crossfade: true, assetRef: "music-2" }]));
  assert.equal(r.valid, false);
  assert.ok(r.errors.some(e => e.includes("different assetRefs")));
});

test("overlap: non-boolean crossfade flag is malformed", () => {
  const r = validateMusicCueOverlap(overlapCues([{ start: 0, end: 10, crossfade: "true" }, { start: 20, end: 30 }]));
  assert.equal(r.valid, false);
  assert.ok(r.errors.some(e => e.includes("must be a boolean")));
});

test("overlap: three-cue cluster requires all pairs valid", () => {
  const ok = validateMusicCueOverlap(overlapCues([
    { start: 0, end: 10, crossfade: true }, { start: 5, end: 15, crossfade: true }, { start: 12, end: 20, crossfade: true }
  ]));
  assert.equal(ok.valid, true);
  const bad = validateMusicCueOverlap(overlapCues([
    { start: 0, end: 10, crossfade: true }, { start: 5, end: 15 }, { start: 12, end: 20, crossfade: true }
  ]));
  assert.equal(bad.valid, false);
});

test("validate-sync: undeclared music overlap fails integration", async () => {
  const testDir = await setupTestDir();
  const storyboard = makeStoryboard([
    makeScene("s1", 0, 100, [
      makeShot("shot-1", 0, 100, [], [
        makeMusicCue("timeline", 0, 20, "music-1"),
        makeMusicCue("timeline", 15, 30, "music-1")
      ])
    ])
  ]);
  await writeFile(join(testDir, "storyboard.json"), JSON.stringify(storyboard));
  await writeFile(join(testDir, "spec.json"), JSON.stringify(makeSpec()));
  const result = await validateSync({
    storyboardPath: join(testDir, "storyboard.json"),
    productionSpecPath: join(testDir, "spec.json"),
    videoDurationSeconds: 30
  });
  assert.equal(result.passed, false);
  assert.ok(result.checks.musicCueOverlap.errors.length > 0);
});

test("validate-sync: declared crossfade passes and intentional gaps recorded in details", async () => {
  const testDir = await setupTestDir();
  const musicA = { ...makeMusicCue("timeline", 0, 20, "music-1"), crossfade: true };
  const musicB = { ...makeMusicCue("timeline", 15, 30, "music-1"), crossfade: true };
  const storyboard = makeStoryboard([
    makeScene("s1", 0, 100, [
      makeShot("shot-1", 0, 50, [], [musicA], true),
      makeShot("shot-2", 60, 100, [], [musicB], true)
    ])
  ]);
  await writeFile(join(testDir, "storyboard.json"), JSON.stringify(storyboard));
  await writeFile(join(testDir, "spec.json"), JSON.stringify(makeSpec()));
  const result = await validateSync({
    storyboardPath: join(testDir, "storyboard.json"),
    productionSpecPath: join(testDir, "spec.json"),
    videoDurationSeconds: 30
  });
  assert.ok(result.checks.musicCueOverlap.valid, JSON.stringify(result.checks.musicCueOverlap.errors));
  assert.ok(result.checks.intentionalGaps.details.length > 0, "intentional gap details must be populated");
});

test("validate-sync: storyboard cue assetRef missing from catalogue fails", async () => {
  const testDir = await setupTestDir();
  const storyboard = makeStoryboard([
    makeScene("s1", 0, 100, [makeShot("shot-1", 0, 100, [], [makeSfxCue(1, "missing-sfx")])])
  ]);
  await writeFile(join(testDir, "storyboard.json"), JSON.stringify(storyboard));
  await writeFile(join(testDir, "spec.json"), JSON.stringify(makeSpec()));
  await writeFile(join(testDir, "catalog.json"), JSON.stringify({ assets: [] }));
  const result = await validateSync({
    storyboardPath: join(testDir, "storyboard.json"),
    productionSpecPath: join(testDir, "spec.json"),
    audioCataloguePath: join(testDir, "catalog.json"),
    videoDurationSeconds: 30
  });
  assert.equal(result.passed, false);
  assert.ok(result.checks.storyboardAssetReferences.errors.some(e => e.includes("missing-sfx")));
});

// --- renderedSync evidence tests ---

const HASH_A = "a".repeat(64);
const HASH_B = "b".repeat(64);
function validEvidence(overrides = {}) {
  return {
    outcome: "passed",
    inspector: "qa-operator",
    inspectedAt: "2026-12-10T10:00:00Z",
    renderSha256: HASH_A,
    inspectionScope: "full-render",
    evidenceReference: "qa/inspection-001",
    ...overrides
  };
}

test("inspectedAt: complete ISO 8601 contract", () => {
  assert.equal(isValidInspectedAt("2024-02-29T10:00:00.123456789+14:00"), true);
  assert.equal(isValidInspectedAt("2026-12-10T10:00:00Z"), true);
  assert.equal(isValidInspectedAt("2026-12-10T10:00:00+05:30"), true);
  assert.equal(isValidInspectedAt("2026-02-29T10:00:00Z"), false); // 2026 not leap
  assert.equal(isValidInspectedAt("2026-12-10T10:00:00+14:30"), false);
  assert.equal(isValidInspectedAt("2026-12-10T10:00:00-00:00"), false);
  assert.equal(isValidInspectedAt("2026-12-10T24:00:00Z"), false);
  assert.equal(isValidInspectedAt("2026-12-10T10:00:60Z"), false);
  assert.equal(isValidInspectedAt("2026-12-10"), false);
  assert.equal(isValidInspectedAt("2026-12-10 10:00:00Z"), false);
  assert.equal(isValidInspectedAt("2026-12-10T10:00:00"), false); // no timezone
  assert.equal(isValidInspectedAt("2026-12-10T10:00:00+0000"), false); // colon mandatory
  assert.equal(isValidInspectedAt("0000-01-01T00:00:00Z"), false);
});

test("renderedSync: final mode without expected hash cannot be satisfied (direct call semantics)", () => {
  const r = evaluateRenderedSyncEvidence(validEvidence(), { deliveryMode: "final" });
  assert.equal(r.status, "invalid-evidence");
  assert.equal(r.valid, false);
  assert.ok(r.errors.length > 0);
  const r2 = evaluateRenderedSyncEvidence(validEvidence(), { deliveryMode: "final", expectedRenderSha256: HASH_B });
  assert.equal(r2.status, "invalid-evidence");
  const r3 = evaluateRenderedSyncEvidence(validEvidence(), { deliveryMode: "final", expectedRenderSha256: HASH_A.toUpperCase() });
  assert.equal(r3.status, "satisfied");
  assert.equal(r3.valid, true);
  assert.equal(r3.hashCrossChecked, true);
});

test("renderedSync: preview optional hash cross-check, partial scope, failed outcome", () => {
  assert.equal(evaluateRenderedSyncEvidence(validEvidence(), { deliveryMode: "preview" }).status, "satisfied");
  assert.equal(evaluateRenderedSyncEvidence(validEvidence(), { deliveryMode: "preview" }).hashCrossChecked, false);
  assert.equal(evaluateRenderedSyncEvidence(validEvidence(), { deliveryMode: "preview", expectedRenderSha256: HASH_B }).status, "invalid-evidence");
  const partial = evaluateRenderedSyncEvidence(validEvidence({ inspectionScope: "partial" }), { deliveryMode: "preview" });
  assert.equal(partial.status, "manual-required");
  assert.equal(partial.errors.length, 0);
  const partialFinal = evaluateRenderedSyncEvidence(validEvidence({ inspectionScope: "partial" }), { deliveryMode: "final", expectedRenderSha256: HASH_A });
  assert.equal(partialFinal.status, "manual-required");
  assert.ok(partialFinal.errors.length > 0);
  const failed = evaluateRenderedSyncEvidence(validEvidence({ outcome: "failed" }), { deliveryMode: "preview" });
  assert.equal(failed.status, "failed");
  assert.ok(failed.errors.length > 0);
  const none = evaluateRenderedSyncEvidence(null, { deliveryMode: "preview" });
  assert.equal(none.status, "manual-required");
  assert.equal(none.errors.length, 0);
  const noneFinal = evaluateRenderedSyncEvidence(null, { deliveryMode: "final", expectedRenderSha256: HASH_A });
  assert.equal(noneFinal.status, "manual-required");
  assert.ok(noneFinal.errors.length > 0);
});

test("renderedSync: invalid evidence shapes fail closed", () => {
  assert.equal(evaluateRenderedSyncEvidence(validEvidence({ outcome: "ok" }), { deliveryMode: "preview" }).status, "invalid-evidence");
  assert.equal(evaluateRenderedSyncEvidence(validEvidence({ inspectedAt: "2026-02-30T10:00:00Z" }), { deliveryMode: "preview" }).status, "invalid-evidence");
  assert.equal(evaluateRenderedSyncEvidence(validEvidence({ extra: 1 }), { deliveryMode: "preview" }).status, "invalid-evidence");
  const missing = validEvidence(); delete missing.inspector;
  assert.equal(evaluateRenderedSyncEvidence(missing, { deliveryMode: "preview" }).status, "invalid-evidence");
  assert.equal(evaluateRenderedSyncEvidence(validEvidence({ renderSha256: "xyz" }), { deliveryMode: "preview" }).status, "invalid-evidence");
});

test("validate-sync: final mode without sync evidence fails; with satisfying evidence passes", async () => {
  const testDir = await setupTestDir();
  const storyboard = makeStoryboard([makeScene("s1", 0, 100, [makeShot("shot-1", 0, 100)])]);
  await writeFile(join(testDir, "storyboard.json"), JSON.stringify(storyboard));
  await writeFile(join(testDir, "spec.json"), JSON.stringify(makeSpec()));
  const base = {
    storyboardPath: join(testDir, "storyboard.json"),
    productionSpecPath: join(testDir, "spec.json"),
    videoDurationSeconds: 30,
    deliveryMode: "final"
  };
  const noEv = await validateSync({ ...base, expectedRenderSha256: HASH_A });
  assert.equal(noEv.passed, false);
  assert.equal(noEv.checks.renderedSync.details.status, "manual-required");
  assert.equal(noEv.checks.renderedSync.details.attestationOnly, true);
  const withEv = await validateSync({ ...base, expectedRenderSha256: HASH_A, renderedSyncEvidence: validEvidence() });
  assert.equal(withEv.checks.renderedSync.details.status, "satisfied");
  assert.equal(withEv.passed, true);
  const preview = await validateSync({ ...base, deliveryMode: "preview" });
  assert.equal(preview.passed, true);
  assert.equal(preview.checks.renderedSync.details.status, "manual-required");
});

// --- CLI usage regression test ---

test("validate-sync CLI: no-argument usage lists all supported flags and exits 1", async () => {
  const scriptPath = join(__dirname, "../../scripts/qa/validate-sync.mjs");
  let caught = null;
  try {
    await execFileAsync(process.execPath, [scriptPath]);
  } catch (e) {
    caught = e;
  }
  assert.ok(caught, "CLI must fail with no arguments");
  assert.equal(caught.code, 1);
  const stderr = caught.stderr || "";
  assert.ok(
    stderr.startsWith("Usage: node validate-sync.mjs <storyboard> <productionSpec> <videoDurationSeconds>"),
    `unexpected usage line: ${stderr}`
  );
  for (const flag of ["--audio-catalogue=", "--visual-provenance=", "--delivery-mode=", "--rendered-sync-evidence=", "--expected-render-sha256="]) {
    assert.ok(stderr.includes(flag), `usage must list ${flag}; got: ${stderr}`);
  }
});