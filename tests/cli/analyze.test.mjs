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
  testDir = await mkdtemp(join(tmpdir(), "visualskills-cli-analyze-test-"));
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

// analyze probe help
test("CLI analyze probe --help exits 0 and prints help", async () => {
  const { stdout } = await captureOutput(async () => {
    const code = await runCLI(["analyze", "probe", "--help"]);
    assert.equal(code, 0);
  });
  assert.ok(stdout.includes("visualskills analyze probe"));
  assert.ok(stdout.includes("--input"));
  assert.ok(stdout.includes("--output"));
});

// analyze scenes help
test("CLI analyze scenes --help exits 0 and prints help", async () => {
  const { stdout } = await captureOutput(async () => {
    const code = await runCLI(["analyze", "scenes", "--help"]);
    assert.equal(code, 0);
  });
  assert.ok(stdout.includes("visualskills analyze scenes"));
  assert.ok(stdout.includes("--media-index"));
  assert.ok(stdout.includes("--output"));
  assert.ok(stdout.includes("--threshold"));
  assert.ok(stdout.includes("--min-scene-length"));
});

// analyze probe without required flags
test("CLI analyze probe without --input exits 1 with MISSING_REQUIRED", async () => {
  const { stderr } = await captureOutput(async () => {
    const code = await runCLI(["--project-root", projectRoot, "analyze", "probe", "--output", "media-index.json"]);
    assert.equal(code, 1);
  });
  const error = JSON.parse(stderr.trim());
  assert.equal(error.code, ERROR_CODES.MISSING_REQUIRED);
  assert.ok(error.message.includes("--input"));
});

test("CLI analyze probe without --output exits 1 with MISSING_REQUIRED", async () => {
  const { stderr } = await captureOutput(async () => {
    const code = await runCLI(["--project-root", projectRoot, "analyze", "probe", "--input", "inputs.json"]);
    assert.equal(code, 1);
  });
  const error = JSON.parse(stderr.trim());
  assert.equal(error.code, ERROR_CODES.MISSING_REQUIRED);
  assert.ok(error.message.includes("--output"));
});

// analyze scenes without required flags
test("CLI analyze scenes without --media-index exits 1 with MISSING_REQUIRED", async () => {
  const { stderr } = await captureOutput(async () => {
    const code = await runCLI(["--project-root", projectRoot, "analyze", "scenes", "--output", "media-index.json"]);
    assert.equal(code, 1);
  });
  const error = JSON.parse(stderr.trim());
  assert.equal(error.code, ERROR_CODES.MISSING_REQUIRED);
  assert.ok(error.message.includes("--media-index"));
});

test("CLI analyze scenes without --output exits 1 with MISSING_REQUIRED", async () => {
  const { stderr } = await captureOutput(async () => {
    const code = await runCLI(["--project-root", projectRoot, "analyze", "scenes", "--media-index", "media-index.json"]);
    assert.equal(code, 1);
  });
  const error = JSON.parse(stderr.trim());
  assert.equal(error.code, ERROR_CODES.MISSING_REQUIRED);
  assert.ok(error.message.includes("--output"));
});

// analyze probe with invalid threshold
test("CLI analyze scenes with invalid --threshold exits 1 with INVALID_ARGUMENT", async () => {
  const { stderr } = await captureOutput(async () => {
    const code = await runCLI(["--project-root", projectRoot, "analyze", "scenes", "--media-index", "mi.json", "--output", "mo.json", "--threshold", "1.5"]);
    assert.equal(code, 1);
  });
  const error = JSON.parse(stderr.trim());
  assert.equal(error.code, ERROR_CODES.INVALID_ARGUMENT);
  assert.ok(error.message.includes("threshold"));
});

// analyze probe with invalid min-scene-length
test("CLI analyze scenes with invalid --min-scene-length exits 1 with INVALID_ARGUMENT", async () => {
  const { stderr } = await captureOutput(async () => {
    const code = await runCLI(["--project-root", projectRoot, "analyze", "scenes", "--media-index", "mi.json", "--output", "mo.json", "--min-scene-length", "-1"]);
    assert.equal(code, 1);
  });
  const error = JSON.parse(stderr.trim());
  assert.equal(error.code, ERROR_CODES.INVALID_ARGUMENT);
  assert.ok(error.message.includes("min-scene-length"));
});

// analyze subcommand without action
test("CLI analyze without subcommand exits 1 with MISSING_REQUIRED", async () => {
  const { stderr } = await captureOutput(async () => {
    const code = await runCLI(["--project-root", projectRoot, "analyze"]);
    assert.equal(code, 1);
  });
  const error = JSON.parse(stderr.trim());
  assert.equal(error.code, ERROR_CODES.MISSING_REQUIRED);
  assert.ok(error.message.includes("analyze requires a subcommand"));
});

// analyze unknown subcommand
test("CLI analyze with unknown subcommand exits 1 with INVALID_SUBCOMMAND", async () => {
  const { stderr } = await captureOutput(async () => {
    const code = await runCLI(["--project-root", projectRoot, "analyze", "unknown"]);
    assert.equal(code, 1);
  });
  const error = JSON.parse(stderr.trim());
  assert.equal(error.code, ERROR_CODES.INVALID_SUBCOMMAND);
  assert.ok(error.message.includes("Unknown analyze subcommand"));
});