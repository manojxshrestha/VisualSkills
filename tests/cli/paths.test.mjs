import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile, mkdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import {
  resolveProjectRoot,
  resolveManifestPath,
  resolveConfigPath,
  validateContainment,
  computeSHA256,
  readJSON,
  writeJSON,
  fileExists,
  normalizePath,
  getRelativePath,
  validateNotSelfReference,
} from "../../scripts/cli/utils/paths.mjs";
import { ERROR_CODES } from "../../scripts/cli/utils/errors.mjs";

let testDir;

test.beforeEach(async () => {
  testDir = await mkdtemp(join(tmpdir(), "visualskills-paths-test-"));
});

test.afterEach(async () => {
  await rm(testDir, { recursive: true, force: true });
});

test("resolveProjectRoot uses flag when provided", () => {
  const result = resolveProjectRoot("/custom/path", {});
  assert.equal(result, "/custom/path");
});

test("resolveProjectRoot defaults to cwd when no flag or config", () => {
  const result = resolveProjectRoot(undefined, {});
  assert.equal(result, process.cwd());
});

test("resolveManifestPath uses flag when provided and validates containment", () => {
  assert.throws(
    () => resolveManifestPath("/custom/manifest.json", "/project/root"),
    { code: ERROR_CODES.MANIFEST_OUTSIDE_PROJECT_ROOT }
  );
});

test("resolveManifestPath defaults to project-root/production-manifest.json", () => {
  const result = resolveManifestPath(undefined, "/project/root");
  assert.equal(result, "/project/root/production-manifest.json");
});

test("resolveManifestPath validates containment", () => {
  assert.throws(
    () => resolveManifestPath("/outside/manifest.json", "/project/root"),
    { code: ERROR_CODES.MANIFEST_OUTSIDE_PROJECT_ROOT }
  );
});

test("resolveConfigPath uses flag when provided and validates containment", () => {
  assert.throws(
    () => resolveConfigPath("/custom/config.json", "/project/root"),
    { code: ERROR_CODES.MANIFEST_OUTSIDE_PROJECT_ROOT }
  );
});

test("resolveConfigPath defaults to project-root/visualskills.config.json", () => {
  const result = resolveConfigPath(undefined, "/project/root");
  assert.equal(result, "/project/root/visualskills.config.json");
});

test("validateContainment allows paths inside project root", () => {
  assert.doesNotThrow(() => validateContainment("/project/root", "/project/root/subdir/file.txt"));
  assert.doesNotThrow(() => validateContainment("/project/root", "/project/root"));
});

test("validateContainment rejects paths outside project root", () => {
  assert.throws(
    () => validateContainment("/project/root", "/outside/file.txt"),
    { code: ERROR_CODES.MANIFEST_OUTSIDE_PROJECT_ROOT }
  );
  assert.throws(
    () => validateContainment("/project/root", "/project/root/../../outside"),
    { code: ERROR_CODES.MANIFEST_OUTSIDE_PROJECT_ROOT }
  );
});

test("validateContainment rejects paths with custom error code", () => {
  assert.throws(
    () => validateContainment("/project/root", "/outside/file.txt", "PATH_TRAVERSAL"),
    { code: "PATH_TRAVERSAL" }
  );
});

test("computeSHA256 produces deterministic hash", async () => {
  const filePath = join(testDir, "test.txt");
  await writeFile(filePath, "hello world");

  const hash1 = await computeSHA256(filePath);
  const hash2 = await computeSHA256(filePath);

  assert.equal(hash1, hash2);
  assert.equal(hash1.length, 64);
  assert.ok(/^[a-f0-9]{64}$/.test(hash1));
});

test("computeSHA256 differs for different content", async () => {
  const file1 = join(testDir, "test1.txt");
  const file2 = join(testDir, "test2.txt");
  await writeFile(file1, "hello");
  await writeFile(file2, "world");

  const hash1 = await computeSHA256(file1);
  const hash2 = await computeSHA256(file2);

  assert.notEqual(hash1, hash2);
});

test("readJSON reads and parses valid JSON", async () => {
  const filePath = join(testDir, "config.json");
  await writeFile(filePath, '{"key":"value","num":42}');

  const result = await readJSON(filePath);
  assert.deepEqual(result, { key: "value", num: 42 });
});

test("readJSON throws INVALID_JSON for malformed JSON", async () => {
  const filePath = join(testDir, "bad.json");
  await writeFile(filePath, "{invalid}");

  try {
    await readJSON(filePath);
    assert.fail("Should have thrown");
  } catch (e) {
    assert.equal(e.code, ERROR_CODES.INVALID_JSON);
  }
});

test("readJSON throws IO_ERROR for missing file", async () => {
  try {
    await readJSON(join(testDir, "missing.json"));
    assert.fail("Should have thrown");
  } catch (e) {
    assert.equal(e.code, ERROR_CODES.IO_ERROR);
  }
});

test("writeJSON writes JSON atomically", async () => {
  const filePath = join(testDir, "output.json");
  const data = { key: "value", arr: [1, 2, 3] };

  await writeJSON(filePath, data);
  const content = await readFile(filePath, "utf8");
  assert.equal(content, JSON.stringify(data, null, 2));
});

test("writeJSON creates parent directories", async () => {
  const filePath = join(testDir, "nested", "deep", "output.json");
  await writeJSON(filePath, { test: true });

  const content = await readFile(filePath, "utf8");
  assert.ok(content.includes("test"));
});

test("writeJSON respects dryRun option", async () => {
  const filePath = join(testDir, "dryrun.json");
  await writeJSON(filePath, { test: true }, { dryRun: true });

  const exists = await fileExists(filePath);
  assert.equal(exists, false);
});

test("fileExists returns true for existing files", async () => {
  const filePath = join(testDir, "exists.txt");
  await writeFile(filePath, "content");

  assert.ok(await fileExists(filePath));
  assert.ok(!await fileExists(join(testDir, "missing.txt")));
});

test("normalizePath converts separators to POSIX", () => {
  assert.equal(normalizePath("a/b/c"), "a/b/c");
  assert.equal(normalizePath("a\\b\\c"), "a/b/c");
});

test("getRelativePath returns POSIX relative path", () => {
  const result = getRelativePath("/project/root", "/project/root/subdir/file.txt");
  assert.equal(result, "subdir/file.txt");
});

test("validateNotSelfReference throws for same path", () => {
  assert.throws(
    () => validateNotSelfReference("/project/root/manifest.json", "/project/root/manifest.json"),
    { code: ERROR_CODES.MANIFEST_SELF_REFERENCE }
  );
});

test("validateNotSelfReference allows different paths", () => {
  assert.doesNotThrow(() => validateNotSelfReference("/project/root/manifest.json", "/project/root/artifacts/file.json"));
});