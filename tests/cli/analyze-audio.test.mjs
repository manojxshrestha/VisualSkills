import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile, mkdir, readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { main } from "../../scripts/cli/index.mjs";
import { ERROR_CODES } from "../../scripts/cli/utils/errors.mjs";

let testDir;
let projectRoot;
let manifestPath;
let configPath;
let config;

async function captureOutput(fn) {
  const originalLog = console.log;
  const originalError = console.error;
  let stdout = "";
  let stderr = "";
  console.log = (...args) => { stdout += args.join(" ") + "\n"; };
  console.error = (...args) => { stderr += args.join(" ") + "\n"; };
  try {
    await fn();
  } finally {
    console.log = originalLog;
    console.error = originalError;
  }
  return { stdout, stderr };
}

async function runCLI(argv) {
  const originalExit = process.exit;
  let exitCode = 0;
  process.exit = (code) => { exitCode = code; throw new Error(`EXIT_${code}`); };
  try {
    await main(argv);
  } catch (e) {
    if (!e.message.startsWith("EXIT_")) throw e;
  } finally {
    process.exit = originalExit;
  }
  return exitCode;
}

test.beforeEach(async () => {
  testDir = await mkdtemp(join(tmpdir(), "visualskills-cli-audio-test-"));
  projectRoot = testDir;
  manifestPath = join(projectRoot, "production-manifest.json");
  configPath = join(projectRoot, "visualskills.config.json");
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
  await writeFile(configPath, JSON.stringify(config, null, 2));

  // Initialize manifest
  await runCLI(["--project-root", projectRoot, "init"]);
});

test.afterEach(async () => {
  await rm(testDir, { recursive: true, force: true });
});

// analyze audio help
test("CLI analyze audio --help exits 0 and prints help", async () => {
  const { stdout } = await captureOutput(async () => {
    const code = await runCLI(["analyze", "audio", "--help"]);
    assert.equal(code, 0);
  });
  assert.ok(stdout.includes("visualskills analyze audio"));
  assert.ok(stdout.includes("--media-index"));
  assert.ok(stdout.includes("--asset-id"));
  assert.ok(stdout.includes("--output"));
});

// analyze audio without required flags
test("CLI analyze audio without --media-index exits 1 with MISSING_REQUIRED", async () => {
  const { stderr } = await captureOutput(async () => {
    const code = await runCLI(["--project-root", projectRoot, "analyze", "audio", "--asset-id", "src-01", "--output", "audio.json"]);
    assert.equal(code, 1);
  });
  const error = JSON.parse(stderr.trim());
  assert.equal(error.code, ERROR_CODES.MISSING_REQUIRED);
  assert.ok(error.message.includes("--media-index"));
});

test("CLI analyze audio without --asset-id exits 1 with MISSING_REQUIRED", async () => {
  const { stderr } = await captureOutput(async () => {
    const code = await runCLI(["--project-root", projectRoot, "analyze", "audio", "--media-index", "mi.json", "--output", "audio.json"]);
    assert.equal(code, 1);
  });
  const error = JSON.parse(stderr.trim());
  assert.equal(error.code, ERROR_CODES.MISSING_REQUIRED);
  assert.ok(error.message.includes("--asset-id"));
});

test("CLI analyze audio without --output exits 1 with MISSING_REQUIRED", async () => {
  const { stderr } = await captureOutput(async () => {
    const code = await runCLI(["--project-root", projectRoot, "analyze", "audio", "--media-index", "mi.json", "--asset-id", "src-01"]);
    assert.equal(code, 1);
  });
  const error = JSON.parse(stderr.trim());
  assert.equal(error.code, ERROR_CODES.MISSING_REQUIRED);
  assert.ok(error.message.includes("--output"));
});

// analyze audio with unknown flag
test("CLI analyze audio with unknown flag exits 1 with UNKNOWN_FLAG", async () => {
  const { stderr } = await captureOutput(async () => {
    const code = await runCLI(["--project-root", projectRoot, "analyze", "audio", "--media-index", "mi.json", "--asset-id", "src-01", "--output", "audio.json", "--unknown"]);
    assert.equal(code, 1);
  });
  const error = JSON.parse(stderr.trim());
  assert.equal(error.code, ERROR_CODES.UNKNOWN_FLAG);
  assert.ok(error.message.includes("--unknown"));
});

// analyze audio dry-run
test("CLI analyze audio --dry-run validates without Python", async () => {
  // Create a minimal MediaIndex
  const mediaIndex = {
    mediaIndexSchemaVersion: "1.0",
    mediaIndexId: "mi-test",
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
  const mediaIndexPath = join(projectRoot, "media-index.json");
  await writeFile(mediaIndexPath, JSON.stringify(mediaIndex, null, 2));

  // Dry run should validate input without running Python
  const { stdout } = await captureOutput(async () => {
    const code = await runCLI([
      "--project-root", projectRoot,
      "--dry-run",
      "analyze", "audio",
      "--media-index", mediaIndexPath,
      "--asset-id", "src-01",
      "--output", "audio.json"
    ]);
    assert.equal(code, 0);
  });
  const result = JSON.parse(stdout.trim());
  assert.equal(result.success, true);
  assert.equal(result.dryRun, true);
  assert.equal(result.action, "analyze audio");
});

// analyze audio with non-existent asset
test("CLI analyze audio with non-existent asset fails", async () => {
  const mediaIndex = {
    mediaIndexSchemaVersion: "1.0",
    mediaIndexId: "mi-test",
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
  const mediaIndexPath = join(projectRoot, "media-index.json");
  await writeFile(mediaIndexPath, JSON.stringify(mediaIndex, null, 2));

  const { stderr } = await captureOutput(async () => {
    const code = await runCLI([
      "--project-root", projectRoot,
      "--dry-run",
      "analyze", "audio",
      "--media-index", mediaIndexPath,
      "--asset-id", "src-99",
      "--output", "audio.json"
    ]);
    assert.equal(code, 1);
  });
  const error = JSON.parse(stderr.trim());
  assert.equal(error.code, ERROR_CODES.INVALID_ARGUMENT);
  assert.ok(error.message.includes("not found"));
});

// analyze audio with asset without audio
test("CLI analyze audio with asset without audio fails", async () => {
  const mediaIndex = {
    mediaIndexSchemaVersion: "1.0",
    mediaIndexId: "mi-test",
    sources: [{
      assetId: "src-01",
      sha256: "sha256:" + "a".repeat(64),
      path: "footage/clip1.mp4",
      durationSeconds: 10.5,
      frameRate: 30,
      width: 1920,
      height: 1080,
      rotation: 0,
      hasAudio: false,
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
  const mediaIndexPath = join(projectRoot, "media-index.json");
  await writeFile(mediaIndexPath, JSON.stringify(mediaIndex, null, 2));

  const { stderr } = await captureOutput(async () => {
    const code = await runCLI([
      "--project-root", projectRoot,
      "--dry-run",
      "analyze", "audio",
      "--media-index", mediaIndexPath,
      "--asset-id", "src-01",
      "--output", "audio.json"
    ]);
    assert.equal(code, 1);
  });
  const error = JSON.parse(stderr.trim());
  assert.equal(error.code, ERROR_CODES.INVALID_ARGUMENT);
  assert.ok(error.message.includes("no audio"));
});

// analyze audio with non-readable asset
test("CLI analyze audio with non-readable asset fails", async () => {
  const mediaIndex = {
    mediaIndexSchemaVersion: "1.0",
    mediaIndexId: "mi-test",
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
      readable: false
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
  const mediaIndexPath = join(projectRoot, "media-index.json");
  await writeFile(mediaIndexPath, JSON.stringify(mediaIndex, null, 2));

  const { stderr } = await captureOutput(async () => {
    const code = await runCLI([
      "--project-root", projectRoot,
      "--dry-run",
      "analyze", "audio",
      "--media-index", mediaIndexPath,
      "--asset-id", "src-01",
      "--output", "audio.json"
    ]);
    assert.equal(code, 1);
  });
  const error = JSON.parse(stderr.trim());
  assert.equal(error.code, ERROR_CODES.INVALID_ARGUMENT);
  assert.ok(error.message.includes("not readable"));
});