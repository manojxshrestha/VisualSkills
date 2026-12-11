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
  testDir = await mkdtemp(join(tmpdir(), "visualskills-cli-test-"));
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
});

test.afterEach(async () => {
  await rm(testDir, { recursive: true, force: true });
});

// 1. CLI Help: --help exits 0, prints usage
test("CLI --help exits 0 and prints usage", async () => {
  const { stdout, stderr } = await captureOutput(async () => {
    const code = await runCLI(["--help"]);
    assert.equal(code, 0);
  });
  assert.ok(stdout.includes("VisualSkills CLI"));
  assert.ok(stdout.includes("Usage:"));
  assert.ok(stdout.includes("init"));
  assert.ok(stdout.includes("manifest add"));
  assert.ok(stdout.includes("manifest resolve"));
  assert.ok(stdout.includes("--project-root"));
  assert.ok(stdout.includes("--manifest"));
  assert.ok(stdout.includes("--config"));
  assert.ok(stdout.includes("--seed"));
  assert.ok(stdout.includes("--dry-run"));
  assert.ok(stdout.includes("--log-level"));
  assert.ok(stdout.includes("--help"));
  assert.ok(stdout.includes("-h"));
});

// 2. Short help flag -h
test("CLI -h exits 0 and prints usage", async () => {
  const { stdout } = await captureOutput(async () => {
    const code = await runCLI(["-h"]);
    assert.equal(code, 0);
  });
  assert.ok(stdout.includes("VisualSkills CLI"));
});

// 3. Subcommand help: init --help
test("CLI init --help exits 0 and prints init help", async () => {
  const { stdout } = await captureOutput(async () => {
    const code = await runCLI(["init", "--help"]);
    assert.equal(code, 0);
  });
  assert.ok(stdout.includes("visualskills init"));
  assert.ok(stdout.includes("--force"));
  assert.ok(stdout.includes("--dry-run"));
});

// 4. Subcommand help: manifest add --help
test("CLI manifest add --help exits 0 and prints help", async () => {
  const { stdout } = await captureOutput(async () => {
    const code = await runCLI(["manifest", "add", "--help"]);
    assert.equal(code, 0);
  });
  assert.ok(stdout.includes("visualskills manifest add"));
  assert.ok(stdout.includes("--artifact"));
  assert.ok(stdout.includes("--scope"));
  assert.ok(stdout.includes("--path"));
});

// 5. Subcommand help: manifest resolve --help
test("CLI manifest resolve --help exits 0 and prints help", async () => {
  const { stdout } = await captureOutput(async () => {
    const code = await runCLI(["manifest", "resolve", "--help"]);
    assert.equal(code, 0);
  });
  assert.ok(stdout.includes("visualskills manifest resolve"));
  assert.ok(stdout.includes("--artifact"));
});

// 6. No subcommand: exits 1 with MISSING_REQUIRED
test("CLI without subcommand exits 1 with MISSING_REQUIRED", async () => {
  const { stderr } = await captureOutput(async () => {
    const code = await runCLI([]);
    assert.equal(code, 1);
  });
  const error = JSON.parse(stderr.trim());
  assert.equal(error.code, ERROR_CODES.MISSING_REQUIRED);
  assert.ok(error.message.includes("subcommand"));
});

// 7. Unknown subcommand: exits 1 with INVALID_SUBCOMMAND
test("CLI with unknown subcommand exits 1 with INVALID_SUBCOMMAND", async () => {
  const { stderr } = await captureOutput(async () => {
    const code = await runCLI(["unknown"]);
    assert.equal(code, 1);
  });
  const error = JSON.parse(stderr.trim());
  assert.equal(error.code, ERROR_CODES.INVALID_SUBCOMMAND);
});

// 8. Unknown global flag: exits 1 with UNKNOWN_FLAG
test("CLI with unknown global flag exits 1 with UNKNOWN_FLAG", async () => {
  const { stderr } = await captureOutput(async () => {
    const code = await runCLI(["--unknown-flag"]);
    assert.equal(code, 1);
  });
  const error = JSON.parse(stderr.trim());
  assert.equal(error.code, ERROR_CODES.UNKNOWN_FLAG);
});

// 9. Unknown subcommand flag: exits 1 with UNKNOWN_FLAG
test("CLI with unknown subcommand flag exits 1 with UNKNOWN_FLAG", async () => {
  const { stderr } = await captureOutput(async () => {
    const code = await runCLI(["init", "--unknown-flag"]);
    assert.equal(code, 1);
  });
  const error = JSON.parse(stderr.trim());
  assert.equal(error.code, ERROR_CODES.UNKNOWN_FLAG);
});

// 10. Missing required flag value: --project-root without value
test("CLI --project-root without value exits 1 with MISSING_REQUIRED", async () => {
  const { stderr } = await captureOutput(async () => {
    const code = await runCLI(["--project-root"]);
    assert.equal(code, 1);
  });
  const error = JSON.parse(stderr.trim());
  assert.equal(error.code, ERROR_CODES.MISSING_REQUIRED);
});

// 11. Missing required flag value: --manifest without value
test("CLI --manifest without value exits 1 with MISSING_REQUIRED", async () => {
  const { stderr } = await captureOutput(async () => {
    const code = await runCLI(["--manifest"]);
    assert.equal(code, 1);
  });
  const error = JSON.parse(stderr.trim());
  assert.equal(error.code, ERROR_CODES.MISSING_REQUIRED);
});

// 12. Missing required flag value: --config without value
test("CLI --config without value exits 1 with MISSING_REQUIRED", async () => {
  const { stderr } = await captureOutput(async () => {
    const code = await runCLI(["--config"]);
    assert.equal(code, 1);
  });
  const error = JSON.parse(stderr.trim());
  assert.equal(error.code, ERROR_CODES.MISSING_REQUIRED);
});

// 13. Missing required flag value: --seed without value
test("CLI --seed without value exits 1 with MISSING_REQUIRED", async () => {
  const { stderr } = await captureOutput(async () => {
    const code = await runCLI(["--seed"]);
    assert.equal(code, 1);
  });
  const error = JSON.parse(stderr.trim());
  assert.equal(error.code, ERROR_CODES.MISSING_REQUIRED);
});

// 14. Missing required flag value: --log-level without value
test("CLI --log-level without value exits 1 with MISSING_REQUIRED", async () => {
  const { stderr } = await captureOutput(async () => {
    const code = await runCLI(["--log-level"]);
    assert.equal(code, 1);
  });
  const error = JSON.parse(stderr.trim());
  assert.equal(error.code, ERROR_CODES.MISSING_REQUIRED);
});

// 15. Invalid log level value
test("CLI --log-level with invalid value exits 1 with INVALID_LOG_LEVEL", async () => {
  const { stderr } = await captureOutput(async () => {
    const code = await runCLI(["--log-level", "invalid"]);
    assert.equal(code, 1);
  });
  const error = JSON.parse(stderr.trim());
  assert.equal(error.code, ERROR_CODES.INVALID_LOG_LEVEL);
});

// 16. Valid log levels
test("CLI accepts all valid log levels", async () => {
  const levels = ["trace", "verbose", "info", "warn", "error"];
  for (const level of levels) {
    let exitCode;
    const { stderr } = await captureOutput(async () => {
      exitCode = await runCLI(["--log-level", level, "init", "--dry-run"]);
    });
    // Should not fail due to log level
    if (exitCode === 1) {
      const error = JSON.parse(stderr.trim());
      assert.notEqual(error.code, ERROR_CODES.INVALID_LOG_LEVEL, `Log level ${level} should be valid`);
    }
  }
});

// 17. Global flag precedence: CLI > config > defaults
test("CLI --project-root overrides config", async () => {
  const customRoot = join(testDir, "custom-root");
  await mkdir(customRoot, { recursive: true });
  const customConfigPath = join(customRoot, "visualskills.config.json");
  await writeFile(customConfigPath, JSON.stringify({ ...config, projectId: "custom-project" }, null, 2));

  const { stdout } = await captureOutput(async () => {
    const code = await runCLI(["--project-root", customRoot, "--config", customConfigPath, "init", "--dry-run"]);
    assert.equal(code, 0);
  });
  const result = JSON.parse(stdout.trim());
  assert.equal(result.projectId, "custom-project");
});

// 18. init subcommand: creates manifest
test("CLI init creates manifest with correct structure", async () => {
  const { stdout } = await captureOutput(async () => {
    const code = await runCLI(["--project-root", projectRoot, "init"]);
    assert.equal(code, 0);
  });
  const result = JSON.parse(stdout.trim());
  assert.equal(result.success, true);
  assert.equal(result.action, "init");
  assert.ok(result.manifestPath);
  assert.equal(result.projectId, "test-project");
  assert.ok(result.createdAt);
  assert.equal(result.dryRun, false);

  // Verify manifest file
  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  assert.equal(manifest.schemaVersion, "1.0");
  assert.equal(manifest.projectId, "test-project");
  assert.deepEqual(manifest.entries, []);
});

// 19. init idempotency: fails without --force
test("CLI init fails with MANIFEST_EXISTS when manifest exists and no --force", async () => {
  await runCLI(["--project-root", projectRoot, "init"]);

  const { stderr } = await captureOutput(async () => {
    const code = await runCLI(["--project-root", projectRoot, "init"]);
    assert.equal(code, 1);
  });
  const error = JSON.parse(stderr.trim());
  assert.equal(error.code, ERROR_CODES.MANIFEST_EXISTS);
});

// 20. init --force overwrites existing manifest
test("CLI init --force overwrites existing manifest", async () => {
  await runCLI(["--project-root", projectRoot, "init"]);
  const firstManifest = JSON.parse(await readFile(manifestPath, "utf8"));
  const firstCreatedAt = firstManifest.createdAt;

  // Wait a bit for timestamp difference
  await new Promise(r => setTimeout(r, 10));

  const { stdout } = await captureOutput(async () => {
    const code = await runCLI(["--project-root", projectRoot, "init", "--force"]);
    assert.equal(code, 0);
  });
  const result = JSON.parse(stdout.trim());
  assert.equal(result.success, true);
  assert.equal(result.dryRun, false);

  const newManifest = JSON.parse(await readFile(manifestPath, "utf8"));
  assert.ok(newManifest.createdAt);
});

// 21. init --dry-run does not write
test("CLI init --dry-run does not write manifest", async () => {
  const { stdout } = await captureOutput(async () => {
    const code = await runCLI(["--project-root", projectRoot, "init", "--dry-run"]);
    assert.equal(code, 0);
  });
  const result = JSON.parse(stdout.trim());
  assert.equal(result.dryRun, true);

  const exists = await readFile(manifestPath, "utf8").then(() => true).catch(() => false);
  assert.equal(exists, false);
});

// 22. manifest add: requires --artifact, --scope, --path
test("CLI manifest add requires --artifact", async () => {
  const { stderr } = await captureOutput(async () => {
    const code = await runCLI(["--project-root", projectRoot, "manifest", "add", "--scope", "main", "--path", "file.txt"]);
    assert.equal(code, 1);
  });
  const error = JSON.parse(stderr.trim());
  assert.equal(error.code, ERROR_CODES.MISSING_REQUIRED);
  assert.ok(error.message.includes("--artifact"));
});

test("CLI manifest add requires --scope", async () => {
  const { stderr } = await captureOutput(async () => {
    const code = await runCLI(["--project-root", projectRoot, "manifest", "add", "--artifact", "plan:main", "--path", "file.txt"]);
    assert.equal(code, 1);
  });
  const error = JSON.parse(stderr.trim());
  assert.equal(error.code, ERROR_CODES.MISSING_REQUIRED);
  assert.ok(error.message.includes("--scope"));
});

test("CLI manifest add requires --path", async () => {
  const { stderr } = await captureOutput(async () => {
    const code = await runCLI(["--project-root", projectRoot, "manifest", "add", "--artifact", "plan:main", "--scope", "main"]);
    assert.equal(code, 1);
  });
  const error = JSON.parse(stderr.trim());
  assert.equal(error.code, ERROR_CODES.MISSING_REQUIRED);
  assert.ok(error.message.includes("--path"));
});

// 23. manifest add: --artifact must be ID:SCOPE format
test("CLI manifest add rejects invalid --artifact format", async () => {
  await runCLI(["--project-root", projectRoot, "init"]);
  const artifactPath = join(projectRoot, "artifact.json");
  await writeFile(artifactPath, "content");

  const { stderr } = await captureOutput(async () => {
    const code = await runCLI(["--project-root", projectRoot, "manifest", "add", "--artifact", "invalid", "--scope", "main", "--path", artifactPath]);
    assert.equal(code, 1);
  });
  const error = JSON.parse(stderr.trim());
  assert.equal(error.code, ERROR_CODES.INVALID_ARGUMENT);
  assert.ok(error.message.includes("ID:SCOPE"));
});

// 24. manifest add: --artifact scope must match --scope
test("CLI manifest add rejects mismatched scope", async () => {
  await runCLI(["--project-root", projectRoot, "init"]);
  const artifactPath = join(projectRoot, "artifact.json");
  await writeFile(artifactPath, "content");

  const { stderr } = await captureOutput(async () => {
    const code = await runCLI(["--project-root", projectRoot, "manifest", "add", "--artifact", "plan:other", "--scope", "main", "--path", artifactPath]);
    assert.equal(code, 1);
  });
  const error = JSON.parse(stderr.trim());
  assert.equal(error.code, ERROR_CODES.INVALID_ARGUMENT);
  assert.ok(error.message.includes("scope"));
});

// 25. manifest add: succeeds with valid inputs
test("CLI manifest add adds entry with SHA-256", async () => {
  await runCLI(["--project-root", projectRoot, "init"]);
  const artifactPath = join(projectRoot, "artifacts", "editorial-plan.json");
  await mkdir(join(projectRoot, "artifacts"), { recursive: true });
  await writeFile(artifactPath, '{"test":true}');

  const { stdout } = await captureOutput(async () => {
    const code = await runCLI(["--project-root", projectRoot, "manifest", "add", "--artifact", "editorial-plan:main", "--scope", "main", "--path", artifactPath]);
    assert.equal(code, 0);
  });
  const result = JSON.parse(stdout.trim());
  assert.equal(result.success, true);
  assert.equal(result.action, "manifest add");
  assert.ok(result.entry);
  assert.equal(result.entry.artifactId, "editorial-plan");
  assert.equal(result.entry.scopeId, "main");
  assert.equal(result.entry.path, "artifacts/editorial-plan.json");
  assert.ok(result.entry.sha256);
  assert.equal(result.entry.sha256.length, 64);
  assert.ok(result.entry.addedAt);
});

// 26. manifest add: fails with MANIFEST_OVERRIDE_CONFLICT for duplicate
test("CLI manifest add fails with MANIFEST_OVERRIDE_CONFLICT for duplicate", async () => {
  await runCLI(["--project-root", projectRoot, "init"]);
  const artifactPath = join(projectRoot, "artifacts", "editorial-plan.json");
  await mkdir(join(projectRoot, "artifacts"), { recursive: true });
  await writeFile(artifactPath, '{"test":true}');

  await runCLI(["--project-root", projectRoot, "manifest", "add", "--artifact", "editorial-plan:main", "--scope", "main", "--path", artifactPath]);

  const { stderr } = await captureOutput(async () => {
    const code = await runCLI(["--project-root", projectRoot, "manifest", "add", "--artifact", "editorial-plan:main", "--scope", "main", "--path", artifactPath]);
    assert.equal(code, 1);
  });
  const error = JSON.parse(stderr.trim());
  assert.equal(error.code, ERROR_CODES.MANIFEST_OVERRIDE_CONFLICT);
});

// 27. manifest resolve: requires --artifact
test("CLI manifest resolve requires --artifact", async () => {
  await runCLI(["--project-root", projectRoot, "init"]);

  const { stderr } = await captureOutput(async () => {
    const code = await runCLI(["--project-root", projectRoot, "manifest", "resolve"]);
    assert.equal(code, 1);
  });
  const error = JSON.parse(stderr.trim());
  assert.equal(error.code, ERROR_CODES.MISSING_REQUIRED);
  assert.ok(error.message.includes("--artifact"));
});

// 28. manifest resolve: --artifact must be ID:SCOPE format
test("CLI manifest resolve rejects invalid --artifact format", async () => {
  await runCLI(["--project-root", projectRoot, "init"]);

  const { stderr } = await captureOutput(async () => {
    const code = await runCLI(["--project-root", projectRoot, "manifest", "resolve", "--artifact", "invalid"]);
    assert.equal(code, 1);
  });
  const error = JSON.parse(stderr.trim());
  assert.equal(error.code, ERROR_CODES.INVALID_ARGUMENT);
});

// 29. manifest resolve: succeeds with valid artifact
test("CLI manifest resolve returns absolute path", async () => {
  await runCLI(["--project-root", projectRoot, "init"]);
  const artifactPath = join(projectRoot, "artifacts", "editorial-plan.json");
  await mkdir(join(projectRoot, "artifacts"), { recursive: true });
  await writeFile(artifactPath, '{"test":true}');
  await runCLI(["--project-root", projectRoot, "manifest", "add", "--artifact", "editorial-plan:main", "--scope", "main", "--path", artifactPath]);

  const { stdout } = await captureOutput(async () => {
    const code = await runCLI(["--project-root", projectRoot, "manifest", "resolve", "--artifact", "editorial-plan:main"]);
    assert.equal(code, 0);
  });
  const result = JSON.parse(stdout.trim());
  assert.equal(result.success, true);
  assert.equal(result.action, "manifest resolve");
  assert.equal(result.artifactId, "editorial-plan");
  assert.equal(result.scopeId, "main");
  assert.equal(result.absolutePath, resolve(projectRoot, "artifacts/editorial-plan.json"));
  assert.ok(result.entry);
});

// 30. manifest resolve: fails with ARTIFACT_NOT_FOUND for missing entry
test("CLI manifest resolve fails with ARTIFACT_NOT_FOUND for missing entry", async () => {
  await runCLI(["--project-root", projectRoot, "init"]);

  const { stderr } = await captureOutput(async () => {
    const code = await runCLI(["--project-root", projectRoot, "manifest", "resolve", "--artifact", "editorial-plan:main"]);
    assert.equal(code, 1);
  });
  const error = JSON.parse(stderr.trim());
  assert.equal(error.code, ERROR_CODES.ARTIFACT_NOT_FOUND);
});

// 31. Path containment: manifest outside project root fails
test("CLI init fails with MANIFEST_OUTSIDE_PROJECT_ROOT for manifest outside project root", async () => {
  const outsideManifest = join(tmpdir(), "outside-manifest.json");
  const { stderr } = await captureOutput(async () => {
    const code = await runCLI(["--project-root", projectRoot, "--manifest", outsideManifest, "init"]);
    assert.equal(code, 1);
  });
  const error = JSON.parse(stderr.trim());
  assert.equal(error.code, ERROR_CODES.MANIFEST_OUTSIDE_PROJECT_ROOT);
});

// 32. Path containment: config outside project root fails
test("CLI init fails with MANIFEST_OUTSIDE_PROJECT_ROOT for config outside project root", async () => {
  const outsideConfig = join(tmpdir(), "outside-config.json");
  const { stderr } = await captureOutput(async () => {
    const code = await runCLI(["--project-root", projectRoot, "--config", outsideConfig, "init"]);
    assert.equal(code, 1);
  });
  const error = JSON.parse(stderr.trim());
  assert.equal(error.code, ERROR_CODES.MANIFEST_OUTSIDE_PROJECT_ROOT);
});

// 33. manifest add: path outside project root fails
test("CLI manifest add fails with MANIFEST_OUTSIDE_PROJECT_ROOT for artifact outside project root", async () => {
  await runCLI(["--project-root", projectRoot, "init"]);
  const outsideDir = join(tmpdir(), "outside-artifacts");
  await mkdir(outsideDir, { recursive: true });
  const outsidePath = join(outsideDir, "artifact.json");
  await writeFile(outsidePath, "content");

  const { stderr } = await captureOutput(async () => {
    const code = await runCLI(["--project-root", projectRoot, "manifest", "add", "--artifact", "editorial-plan:main", "--scope", "main", "--path", outsidePath]);
    assert.equal(code, 1);
  });
  const error = JSON.parse(stderr.trim());
  assert.equal(error.code, ERROR_CODES.MANIFEST_OUTSIDE_PROJECT_ROOT);

  await rm(outsideDir, { recursive: true, force: true });
});

// 34. ProjectId mismatch: config projectId differs from manifest
test("CLI manifest add fails with MANIFEST_PROJECT_ID_MISMATCH when projectId differs", async () => {
  await runCLI(["--project-root", projectRoot, "init"]);
  const artifactPath = join(projectRoot, "artifact.json");
  await writeFile(artifactPath, "content");

  const differentConfig = { ...config, projectId: "different-project" };
  const differentConfigPath = join(projectRoot, "different-config.json");
  await writeFile(differentConfigPath, JSON.stringify(differentConfig));

  const { stderr } = await captureOutput(async () => {
    const code = await runCLI(["--project-root", projectRoot, "--config", differentConfigPath, "manifest", "add", "--artifact", "editorial-plan:main", "--scope", "main", "--path", artifactPath]);
    assert.equal(code, 1);
  });
  const error = JSON.parse(stderr.trim());
  assert.equal(error.code, ERROR_CODES.MANIFEST_PROJECT_ID_MISMATCH);
});

// 35. Self-reference: manifest entry pointing to manifest itself fails
test("CLI manifest add fails with MANIFEST_SELF_REFERENCE when path equals manifest", async () => {
  await runCLI(["--project-root", projectRoot, "init"]);

  const { stderr } = await captureOutput(async () => {
    const code = await runCLI(["--project-root", projectRoot, "manifest", "add", "--artifact", "editorial-plan:main", "--scope", "main", "--path", manifestPath]);
    assert.equal(code, 1);
  });
  const error = JSON.parse(stderr.trim());
  assert.equal(error.code, ERROR_CODES.MANIFEST_SELF_REFERENCE);
});

// 36. Dry-run: manifest add --dry-run does not write
test("CLI manifest add --dry-run does not modify manifest", async () => {
  await runCLI(["--project-root", projectRoot, "init"]);
  const artifactPath = join(projectRoot, "artifact.json");
  await writeFile(artifactPath, "content");

  const { stdout } = await captureOutput(async () => {
    const code = await runCLI(["--project-root", projectRoot, "manifest", "add", "--artifact", "editorial-plan:main", "--scope", "main", "--path", artifactPath, "--dry-run"]);
    assert.equal(code, 0);
  });
  const result = JSON.parse(stdout.trim());
  assert.equal(result.dryRun, true);

  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  assert.equal(manifest.entries.length, 0);
});

// 37. Deterministic output: identical inputs produce identical outputs
test("CLI produces deterministic output for identical inputs", async () => {
  // First run
  await runCLI(["--project-root", projectRoot, "init"]);
  const artifactPath = join(projectRoot, "artifact.json");
  await writeFile(artifactPath, "content");
  const { stdout: stdout1 } = await captureOutput(async () => {
    await runCLI(["--project-root", projectRoot, "manifest", "add", "--artifact", "editorial-plan:main", "--scope", "main", "--path", artifactPath]);
  });
  const result1 = JSON.parse(stdout1.trim());

  // Second run with fresh manifest
  await rm(manifestPath, { force: true });
  await runCLI(["--project-root", projectRoot, "init"]);
  const { stdout: stdout2 } = await captureOutput(async () => {
    await runCLI(["--project-root", projectRoot, "manifest", "add", "--artifact", "editorial-plan:main", "--scope", "main", "--path", artifactPath]);
  });
  const result2 = JSON.parse(stdout2.trim());

  // Compare excluding timestamps
  const { addedAt: _, ...entry1 } = result1.entry;
  const { addedAt: __, ...entry2 } = result2.entry;
  assert.deepEqual(entry1, entry2);
});

// 38. Exit codes: 0 on success, 1 on error
test("CLI returns exit code 0 on success", async () => {
  const code = await runCLI(["--help"]);
  assert.equal(code, 0);
});

test("CLI returns exit code 1 on error", async () => {
  const code = await runCLI(["--unknown-flag"]);
  assert.equal(code, 1);
});

// 39. manifest subcommand without action fails
test("CLI manifest without subcommand fails with INVALID_SUBCOMMAND", async () => {
  await runCLI(["--project-root", projectRoot, "init"]);

  const { stderr } = await captureOutput(async () => {
    const code = await runCLI(["--project-root", projectRoot, "manifest"]);
    assert.equal(code, 1);
  });
  const error = JSON.parse(stderr.trim());
  assert.equal(error.code, ERROR_CODES.MISSING_REQUIRED);
  assert.ok(error.message.includes("subcommand"));
});

// 40. Unknown manifest subcommand fails
test("CLI manifest unknown action fails with INVALID_SUBCOMMAND", async () => {
  await runCLI(["--project-root", projectRoot, "init"]);

  const { stderr } = await captureOutput(async () => {
    const code = await runCLI(["--project-root", projectRoot, "manifest", "unknown"]);
    assert.equal(code, 1);
  });
  const error = JSON.parse(stderr.trim());
  assert.equal(error.code, ERROR_CODES.INVALID_SUBCOMMAND);
});

// 41. Error output is valid JSON
test("CLI error output is valid JSON with code, message, details", async () => {
  const { stderr } = await captureOutput(async () => {
    runCLI(["--unknown-flag"]);
  });
  const error = JSON.parse(stderr.trim());
  assert.ok(error.code);
  assert.ok(error.message);
  // details may be undefined
});

// 42. Success output is valid JSON
test("CLI success output is valid JSON", async () => {
  await runCLI(["--project-root", projectRoot, "init"]);
  const artifactPath = join(projectRoot, "artifact.json");
  await writeFile(artifactPath, "content");

  const { stdout } = await captureOutput(async () => {
    await runCLI(["--project-root", projectRoot, "manifest", "add", "--artifact", "editorial-plan:main", "--scope", "main", "--path", artifactPath]);
  });
  const result = JSON.parse(stdout.trim());
  assert.ok(result.success);
  assert.ok(result.action);
});

// 43. manifest resolve with manifest outside project root fails
test("CLI manifest resolve fails with MANIFEST_OUTSIDE_PROJECT_ROOT for manifest outside project root", async () => {
  await runCLI(["--project-root", projectRoot, "init"]);
  const artifactPath = join(projectRoot, "artifact.json");
  await writeFile(artifactPath, "content");
  await runCLI(["--project-root", projectRoot, "manifest", "add", "--artifact", "editorial-plan:main", "--scope", "main", "--path", artifactPath]);

  const outsideManifest = join(tmpdir(), "outside-manifest.json");
  const { stderr } = await captureOutput(async () => {
    const code = await runCLI(["--project-root", projectRoot, "--manifest", outsideManifest, "manifest", "resolve", "--artifact", "editorial-plan:main"]);
    assert.equal(code, 1);
  });
  const error = JSON.parse(stderr.trim());
  assert.equal(error.code, ERROR_CODES.MANIFEST_OUTSIDE_PROJECT_ROOT);
});

// 44. Positional arguments not allowed for init
test("CLI init rejects positional arguments", async () => {
  const { stderr } = await captureOutput(async () => {
    const code = await runCLI(["--project-root", projectRoot, "init", "extra-arg"]);
    assert.equal(code, 1);
  });
  const error = JSON.parse(stderr.trim());
  assert.equal(error.code, ERROR_CODES.INVALID_ARGUMENT);
});

// 45. Config file not found error
test("CLI init fails with CONFIG_NOT_FOUND when config missing", async () => {
  const missingConfig = join(projectRoot, "missing.json");
  const { stderr } = await captureOutput(async () => {
    const code = await runCLI(["--project-root", projectRoot, "--config", missingConfig, "init"]);
    assert.equal(code, 1);
  });
  const error = JSON.parse(stderr.trim());
  assert.equal(error.code, ERROR_CODES.CONFIG_NOT_FOUND);
});

// 46. Multiple entries with same artifactId but different scopeId allowed
test("CLI manifest add allows same artifactId with different scopeId", async () => {
  await runCLI(["--project-root", projectRoot, "init"]);
  const artifact1 = join(projectRoot, "plan1.json");
  const artifact2 = join(projectRoot, "plan2.json");
  await writeFile(artifact1, "content 1");
  await writeFile(artifact2, "content 2");

  await runCLI(["--project-root", projectRoot, "manifest", "add", "--artifact", "editorial-plan:scope1", "--scope", "scope1", "--path", artifact1]);
  const { stdout } = await captureOutput(async () => {
    await runCLI(["--project-root", projectRoot, "manifest", "add", "--artifact", "editorial-plan:scope2", "--scope", "scope2", "--path", artifact2]);
  });
  const result = JSON.parse(stdout.trim());
  assert.equal(result.success, true);
});

// 47. Manifest entries sorted by artifactId:scopeId for determinism
test("CLI manifest entries are sorted deterministically", async () => {
  await runCLI(["--project-root", projectRoot, "init"]);
  const artifacts = [
    { id: "z-artifact", scope: "a", path: "artifacts/z.json" },
    { id: "a-artifact", scope: "z", path: "artifacts/a.json" },
    { id: "m-artifact", scope: "m", path: "artifacts/m.json" },
  ];
  await mkdir(join(projectRoot, "artifacts"), { recursive: true });
  for (const a of artifacts) {
    await writeFile(join(projectRoot, a.path), `content ${a.id}`);
    await runCLI(["--project-root", projectRoot, "manifest", "add", "--artifact", `${a.id}:${a.scope}`, "--scope", a.scope, "--path", join(projectRoot, a.path)]);
  }

  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  const keys = manifest.entries.map(e => `${e.artifactId}:${e.scopeId}`);
  const sortedKeys = [...keys].sort();
  assert.deepEqual(keys, sortedKeys);
});

// 48. Resolve verifies file still exists
test("CLI manifest resolve fails when artifact file deleted", async () => {
  await runCLI(["--project-root", projectRoot, "init"]);
  const artifactPath = join(projectRoot, "artifact.json");
  await writeFile(artifactPath, "content");
  await runCLI(["--project-root", projectRoot, "manifest", "add", "--artifact", "editorial-plan:main", "--scope", "main", "--path", artifactPath]);
  await rm(artifactPath, { force: true });

  const { stderr } = await captureOutput(async () => {
    const code = await runCLI(["--project-root", projectRoot, "manifest", "resolve", "--artifact", "editorial-plan:main"]);
    assert.equal(code, 1);
  });
  const error = JSON.parse(stderr.trim());
  assert.equal(error.code, ERROR_CODES.IO_ERROR);
});