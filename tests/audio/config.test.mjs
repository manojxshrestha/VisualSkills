import test from "node:test";
import assert from "node:assert/strict";
import { tmpdir } from "node:os";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import path from "node:path";

import {
  VisualSkillsConfigError,
  loadVisualSkillsConfig
} from "../../scripts/audio/config.mjs";

const CONFIG_FILENAME = "visualskills.config.json";

/**
 * Create a temporary project root with a minimal valid config.
 * @param {Object} overrides Optional config overrides.
 * @returns {Promise<{projectRoot: string, configPath: string, cleanup: () => Promise<void>}>}
 */
async function createTempProject(overrides = {}) {
  const projectRoot = await mkdtemp(path.join(tmpdir(), "vs-config-test-"));
  const configPath = path.join(projectRoot, CONFIG_FILENAME);

  const baseConfig = {
    schemaVersion: "1.0",
    visualskillsDir: "./VisualSkills",
    catalogDir: "./vs/catalog",
    publicAssetsDir: "./public/vs-assets",
    deliveryProfile: null,
    audioSources: [],
    ...overrides
  };

  await writeFile(configPath, JSON.stringify(baseConfig, null, 2), "utf8");

  const cleanup = async () => {
    await rm(projectRoot, { recursive: true, force: true });
  };

  return { projectRoot, configPath, cleanup };
}

/**
 * Write a config file at the given project root.
 */
async function writeConfig(projectRoot, config) {
  const configPath = path.join(projectRoot, CONFIG_FILENAME);
  await writeFile(configPath, JSON.stringify(config, null, 2), "utf8");
}

test("loadVisualSkillsConfig: minimal valid config with empty audioSources", async () => {
  const { projectRoot, cleanup } = await createTempProject();
  try {
    const result = loadVisualSkillsConfig(projectRoot);
    assert.equal(result.schemaVersion, "1.0");
    assert.equal(result.projectId, null);
    assert.equal(result.seed, null);
    assert.equal(result.deliveryProfile, null);
    assert.deepEqual(result.audioSources, []);
    assert.deepEqual(result.unavailableAudioSources, []);
    assert.ok(result.visualskillsDir.endsWith("VisualSkills"));
    assert.ok(result.catalogDir.endsWith("vs/catalog"));
    assert.ok(result.publicAssetsDir.endsWith("public/vs-assets"));
    assert.equal(result.raw.schemaVersion, "1.0");
  } finally {
    await cleanup();
  }
});

test("loadVisualSkillsConfig: optional projectId and seed are preserved", async () => {
  const { projectRoot, cleanup } = await createTempProject({
    projectId: "my-project",
    seed: "my-seed-123"
  });
  try {
    const result = loadVisualSkillsConfig(projectRoot);
    assert.equal(result.projectId, "my-project");
    assert.equal(result.seed, "my-seed-123");
  } finally {
    await cleanup();
  }
});

test("loadVisualSkillsConfig: audioSources with path resolves relative to project root", async () => {
  const { projectRoot, cleanup } = await createTempProject({
    audioSources: [{ id: "src1", path: "./my-audio" }]
  });
  try {
    const result = loadVisualSkillsConfig(projectRoot);
    assert.equal(result.audioSources.length, 1);
    assert.equal(result.audioSources[0].id, "src1");
    assert.ok(result.audioSources[0].resolvedPath.endsWith("my-audio"));
    assert.equal(result.audioSources[0].origin, "path");
  } finally {
    await cleanup();
  }
});

test("loadVisualSkillsConfig: audioSources with pathEnv reports unavailable when env not set", async () => {
  const { projectRoot, cleanup } = await createTempProject({
    audioSources: [{ id: "ext", pathEnv: "NONEXISTENT_VAR_FOR_TEST" }]
  });
  try {
    const result = loadVisualSkillsConfig(projectRoot);
    assert.equal(result.audioSources.length, 0);
    assert.equal(result.unavailableAudioSources.length, 1);
    assert.equal(result.unavailableAudioSources[0].id, "ext");
    assert.equal(result.unavailableAudioSources[0].pathEnv, "NONEXISTENT_VAR_FOR_TEST");
    assert.ok(result.unavailableAudioSources[0].reason.includes("not set or is empty"));
  } finally {
    await cleanup();
  }
});

test("loadVisualSkillsConfig: audioSources with pathEnv resolves when env is set", async () => {
  const { projectRoot, cleanup } = await createTempProject({
    audioSources: [{ id: "ext", pathEnv: "TEST_VS_AUDIO_HOME" }]
  });
  try {
    process.env.TEST_VS_AUDIO_HOME = "/custom/audio/path";
    const result = loadVisualSkillsConfig(projectRoot);
    assert.equal(result.audioSources.length, 1);
    assert.equal(result.audioSources[0].id, "ext");
    assert.equal(result.audioSources[0].resolvedPath, "/custom/audio/path");
    assert.equal(result.audioSources[0].origin, "pathEnv");
    assert.equal(result.audioSources[0].pathEnv, "TEST_VS_AUDIO_HOME");
    assert.equal(result.unavailableAudioSources.length, 0);
  } finally {
    delete process.env.TEST_VS_AUDIO_HOME;
    await cleanup();
  }
});

test("loadVisualSkillsConfig: multiple audioSources mixed path and pathEnv", async () => {
  const { projectRoot, cleanup } = await createTempProject({
    audioSources: [
      { id: "local", path: "./audio" },
      { id: "external", pathEnv: "TEST_VS_AUDIO_HOME_2" }
    ]
  });
  try {
    process.env.TEST_VS_AUDIO_HOME_2 = "/external/lib";
    const result = loadVisualSkillsConfig(projectRoot);
    assert.equal(result.audioSources.length, 2);
    const byId = Object.fromEntries(result.audioSources.map(s => [s.id, s]));
    assert.equal(byId.local.origin, "path");
    assert.ok(byId.local.resolvedPath.endsWith("audio"));
    assert.equal(byId.external.origin, "pathEnv");
    assert.equal(byId.external.resolvedPath, "/external/lib");
  } finally {
    delete process.env.TEST_VS_AUDIO_HOME_2;
    await cleanup();
  }
});

test("loadVisualSkillsConfig: deliveryProfile null is preserved", async () => {
  const { projectRoot, cleanup } = await createTempProject({ deliveryProfile: null });
  try {
    const result = loadVisualSkillsConfig(projectRoot);
    assert.equal(result.deliveryProfile, null);
  } finally {
    await cleanup();
  }
});

test("loadVisualSkillsConfig: deliveryProfile string is preserved", async () => {
  const { projectRoot, cleanup } = await createTempProject({ deliveryProfile: "social-vertical-1080p" });
  try {
    const result = loadVisualSkillsConfig(projectRoot);
    assert.equal(result.deliveryProfile, "social-vertical-1080p");
  } finally {
    await cleanup();
  }
});

test("loadVisualSkillsConfig: missing config file throws CONFIG_NOT_FOUND", async () => {
  const projectRoot = await mkdtemp(path.join(tmpdir(), "vs-config-test-"));
  try {
    assert.throws(
      () => loadVisualSkillsConfig(projectRoot),
      (err) => err instanceof VisualSkillsConfigError && err.code === "CONFIG_NOT_FOUND"
    );
  } finally {
    await rm(projectRoot, { recursive: true, force: true });
  }
});

test("loadVisualSkillsConfig: invalid JSON throws CONFIG_INVALID_JSON", async () => {
  const { projectRoot, cleanup } = await createTempProject();
  try {
    await writeFile(path.join(projectRoot, CONFIG_FILENAME), "{ not json }", "utf8");
    assert.throws(
      () => loadVisualSkillsConfig(projectRoot),
      (err) => err instanceof VisualSkillsConfigError && err.code === "CONFIG_INVALID_JSON"
    );
  } finally {
    await cleanup();
  }
});

test("loadVisualSkillsConfig: root not an object throws CONFIG_INVALID_ROOT", async () => {
  const { projectRoot, cleanup } = await createTempProject();
  try {
    await writeFile(path.join(projectRoot, CONFIG_FILENAME), "[]", "utf8");
    assert.throws(
      () => loadVisualSkillsConfig(projectRoot),
      (err) => err instanceof VisualSkillsConfigError && err.code === "CONFIG_INVALID_ROOT"
    );
  } finally {
    await cleanup();
  }
});

test("loadVisualSkillsConfig: missing schemaVersion throws CONFIG_FIELD_INVALID", async () => {
  const { projectRoot, cleanup } = await createTempProject();
  try {
    await writeConfig(projectRoot, { visualskillsDir: ".", catalogDir: ".", publicAssetsDir: ".", audioSources: [] });
    assert.throws(
      () => loadVisualSkillsConfig(projectRoot),
      (err) => err instanceof VisualSkillsConfigError && err.code === "CONFIG_FIELD_INVALID"
    );
  } finally {
    await cleanup();
  }
});

test("loadVisualSkillsConfig: empty schemaVersion throws CONFIG_FIELD_INVALID", async () => {
  const { projectRoot, cleanup } = await createTempProject();
  try {
    await writeConfig(projectRoot, { schemaVersion: "", visualskillsDir: ".", catalogDir: ".", publicAssetsDir: ".", audioSources: [] });
    assert.throws(
      () => loadVisualSkillsConfig(projectRoot),
      (err) => err instanceof VisualSkillsConfigError && err.code === "CONFIG_FIELD_INVALID"
    );
  } finally {
    await cleanup();
  }
});

test("loadVisualSkillsConfig: missing audioSources throws CONFIG_FIELD_MISSING", async () => {
  const { projectRoot, cleanup } = await createTempProject();
  try {
    await writeConfig(projectRoot, { schemaVersion: "1.0", visualskillsDir: ".", catalogDir: ".", publicAssetsDir: "." });
    assert.throws(
      () => loadVisualSkillsConfig(projectRoot),
      (err) => err instanceof VisualSkillsConfigError && err.code === "CONFIG_FIELD_MISSING"
    );
  } finally {
    await cleanup();
  }
});

test("loadVisualSkillsConfig: audioSources not an array throws CONFIG_FIELD_INVALID", async () => {
  const { projectRoot, cleanup } = await createTempProject();
  try {
    await writeConfig(projectRoot, { schemaVersion: "1.0", visualskillsDir: ".", catalogDir: ".", publicAssetsDir: ".", audioSources: "not-array" });
    assert.throws(
      () => loadVisualSkillsConfig(projectRoot),
      (err) => err instanceof VisualSkillsConfigError && err.code === "CONFIG_FIELD_INVALID"
    );
  } finally {
    await cleanup();
  }
});

test("loadVisualSkillsConfig: audio source not an object throws CONFIG_SOURCE_INVALID", async () => {
  const { projectRoot, cleanup } = await createTempProject();
  try {
    await writeConfig(projectRoot, { schemaVersion: "1.0", visualskillsDir: ".", catalogDir: ".", publicAssetsDir: ".", audioSources: ["not-object"] });
    assert.throws(
      () => loadVisualSkillsConfig(projectRoot),
      (err) => err instanceof VisualSkillsConfigError && err.code === "CONFIG_SOURCE_INVALID"
    );
  } finally {
    await cleanup();
  }
});

test("loadVisualSkillsConfig: audio source unknown property throws CONFIG_SOURCE_UNKNOWN_PROPERTY", async () => {
  const { projectRoot, cleanup } = await createTempProject();
  try {
    await writeConfig(projectRoot, { schemaVersion: "1.0", visualskillsDir: ".", catalogDir: ".", publicAssetsDir: ".", audioSources: [{ id: "s1", path: ".", unknown: "field" }] });
    assert.throws(
      () => loadVisualSkillsConfig(projectRoot),
      (err) => err instanceof VisualSkillsConfigError && err.code === "CONFIG_SOURCE_UNKNOWN_PROPERTY"
    );
  } finally {
    await cleanup();
  }
});

test("loadVisualSkillsConfig: audio source missing id throws CONFIG_SOURCE_INVALID", async () => {
  const { projectRoot, cleanup } = await createTempProject();
  try {
    await writeConfig(projectRoot, { schemaVersion: "1.0", visualskillsDir: ".", catalogDir: ".", publicAssetsDir: ".", audioSources: [{ path: "." }] });
    assert.throws(
      () => loadVisualSkillsConfig(projectRoot),
      (err) => err instanceof VisualSkillsConfigError && err.code === "CONFIG_SOURCE_INVALID"
    );
  } finally {
    await cleanup();
  }
});

test("loadVisualSkillsConfig: audio source empty id throws CONFIG_SOURCE_INVALID", async () => {
  const { projectRoot, cleanup } = await createTempProject();
  try {
    await writeConfig(projectRoot, { schemaVersion: "1.0", visualskillsDir: ".", catalogDir: ".", publicAssetsDir: ".", audioSources: [{ id: "", path: "." }] });
    assert.throws(
      () => loadVisualSkillsConfig(projectRoot),
      (err) => err instanceof VisualSkillsConfigError && err.code === "CONFIG_SOURCE_INVALID"
    );
  } finally {
    await cleanup();
  }
});

test("loadVisualSkillsConfig: duplicate audio source ids throws CONFIG_DUPLICATE_SOURCE_ID", async () => {
  const { projectRoot, cleanup } = await createTempProject();
  try {
    await writeConfig(projectRoot, { schemaVersion: "1.0", visualskillsDir: ".", catalogDir: ".", publicAssetsDir: ".", audioSources: [{ id: "same", path: "./a" }, { id: "same", path: "./b" }] });
    assert.throws(
      () => loadVisualSkillsConfig(projectRoot),
      (err) => err instanceof VisualSkillsConfigError && err.code === "CONFIG_DUPLICATE_SOURCE_ID"
    );
  } finally {
    await cleanup();
  }
});

test("loadVisualSkillsConfig: audio source missing both path and pathEnv throws CONFIG_SOURCE_INVALID", async () => {
  const { projectRoot, cleanup } = await createTempProject();
  try {
    await writeConfig(projectRoot, { schemaVersion: "1.0", visualskillsDir: ".", catalogDir: ".", publicAssetsDir: ".", audioSources: [{ id: "s1" }] });
    assert.throws(
      () => loadVisualSkillsConfig(projectRoot),
      (err) => err instanceof VisualSkillsConfigError && err.code === "CONFIG_SOURCE_INVALID"
    );
  } finally {
    await cleanup();
  }
});

test("loadVisualSkillsConfig: audio source with both path and pathEnv throws CONFIG_SOURCE_INVALID", async () => {
  const { projectRoot, cleanup } = await createTempProject();
  try {
    await writeConfig(projectRoot, { schemaVersion: "1.0", visualskillsDir: ".", catalogDir: ".", publicAssetsDir: ".", audioSources: [{ id: "s1", path: "./a", pathEnv: "VAR" }] });
    assert.throws(
      () => loadVisualSkillsConfig(projectRoot),
      (err) => err instanceof VisualSkillsConfigError && err.code === "CONFIG_SOURCE_INVALID"
    );
  } finally {
    await cleanup();
  }
});

test("loadVisualSkillsConfig: audio source empty path throws CONFIG_SOURCE_INVALID", async () => {
  const { projectRoot, cleanup } = await createTempProject();
  try {
    await writeConfig(projectRoot, { schemaVersion: "1.0", visualskillsDir: ".", catalogDir: ".", publicAssetsDir: ".", audioSources: [{ id: "s1", path: "" }] });
    assert.throws(
      () => loadVisualSkillsConfig(projectRoot),
      (err) => err instanceof VisualSkillsConfigError && err.code === "CONFIG_SOURCE_INVALID"
    );
  } finally {
    await cleanup();
  }
});

test("loadVisualSkillsConfig: audio source empty pathEnv throws CONFIG_SOURCE_INVALID", async () => {
  const { projectRoot, cleanup } = await createTempProject();
  try {
    await writeConfig(projectRoot, { schemaVersion: "1.0", visualskillsDir: ".", catalogDir: ".", publicAssetsDir: ".", audioSources: [{ id: "s1", pathEnv: "" }] });
    assert.throws(
      () => loadVisualSkillsConfig(projectRoot),
      (err) => err instanceof VisualSkillsConfigError && err.code === "CONFIG_SOURCE_INVALID"
    );
  } finally {
    await cleanup();
  }
});

test("loadVisualSkillsConfig: missing required directory field throws CONFIG_FIELD_INVALID", async () => {
  const { projectRoot, cleanup } = await createTempProject();
  try {
    await writeConfig(projectRoot, { schemaVersion: "1.0", visualskillsDir: ".", catalogDir: ".", audioSources: [] });
    assert.throws(
      () => loadVisualSkillsConfig(projectRoot),
      (err) => err instanceof VisualSkillsConfigError && err.code === "CONFIG_FIELD_INVALID"
    );
  } finally {
    await cleanup();
  }
});

test("loadVisualSkillsConfig: empty required directory field throws CONFIG_FIELD_INVALID", async () => {
  const { projectRoot, cleanup } = await createTempProject();
  try {
    await writeConfig(projectRoot, { schemaVersion: "1.0", visualskillsDir: ".", catalogDir: ".", publicAssetsDir: "", audioSources: [] });
    assert.throws(
      () => loadVisualSkillsConfig(projectRoot),
      (err) => err instanceof VisualSkillsConfigError && err.code === "CONFIG_FIELD_INVALID"
    );
  } finally {
    await cleanup();
  }
});

test("loadVisualSkillsConfig: projectId empty string throws CONFIG_FIELD_INVALID", async () => {
  const { projectRoot, cleanup } = await createTempProject();
  try {
    await writeConfig(projectRoot, { schemaVersion: "1.0", projectId: "", seed: "x", visualskillsDir: ".", catalogDir: ".", publicAssetsDir: ".", audioSources: [] });
    assert.throws(
      () => loadVisualSkillsConfig(projectRoot),
      (err) => err instanceof VisualSkillsConfigError && err.code === "CONFIG_FIELD_INVALID"
    );
  } finally {
    await cleanup();
  }
});

test("loadVisualSkillsConfig: seed empty string throws CONFIG_FIELD_INVALID", async () => {
  const { projectRoot, cleanup } = await createTempProject();
  try {
    await writeConfig(projectRoot, { schemaVersion: "1.0", projectId: "x", seed: "", visualskillsDir: ".", catalogDir: ".", publicAssetsDir: ".", audioSources: [] });
    assert.throws(
      () => loadVisualSkillsConfig(projectRoot),
      (err) => err instanceof VisualSkillsConfigError && err.code === "CONFIG_FIELD_INVALID"
    );
  } finally {
    await cleanup();
  }
});

test("loadVisualSkillsConfig: deliveryProfile empty string throws CONFIG_FIELD_INVALID", async () => {
  const { projectRoot, cleanup } = await createTempProject();
  try {
    await writeConfig(projectRoot, { schemaVersion: "1.0", deliveryProfile: "", visualskillsDir: ".", catalogDir: ".", publicAssetsDir: ".", audioSources: [] });
    assert.throws(
      () => loadVisualSkillsConfig(projectRoot),
      (err) => err instanceof VisualSkillsConfigError && err.code === "CONFIG_FIELD_INVALID"
    );
  } finally {
    await cleanup();
  }
});

test("loadVisualSkillsConfig: pathEnv with whitespace-only value treated as unavailable", async () => {
  const { projectRoot, cleanup } = await createTempProject({
    audioSources: [{ id: "ext", pathEnv: "TEST_VS_AUDIO_WS" }]
  });
  try {
    process.env.TEST_VS_AUDIO_WS = "   ";
    const result = loadVisualSkillsConfig(projectRoot);
    assert.equal(result.audioSources.length, 0);
    assert.equal(result.unavailableAudioSources.length, 1);
  } finally {
    delete process.env.TEST_VS_AUDIO_WS;
    await cleanup();
  }
});

test("loadVisualSkillsConfig: projectRoot argument resolves relative paths", async () => {
  const { projectRoot, cleanup } = await createTempProject({
    visualskillsDir: "./VisualSkills",
    catalogDir: "./vs/catalog",
    publicAssetsDir: "./public/vs-assets",
    audioSources: [{ id: "src", path: "./audio" }]
  });
  try {
    // Call with a relative path that resolves to the same directory
    const relRoot = path.relative(process.cwd(), projectRoot);
    const result = loadVisualSkillsConfig(relRoot);
    assert.ok(result.projectRoot === path.resolve(projectRoot));
    assert.ok(result.visualskillsDir.endsWith("VisualSkills"));
  } finally {
    await cleanup();
  }
});

test("loadVisualSkillsConfig: invalid projectRoot throws INVALID_PROJECT_ROOT", () => {
  assert.throws(
    () => loadVisualSkillsConfig(""),
    (err) => err instanceof VisualSkillsConfigError && err.code === "INVALID_PROJECT_ROOT"
  );
  assert.throws(
    () => loadVisualSkillsConfig("   "),
    (err) => err instanceof VisualSkillsConfigError && err.code === "INVALID_PROJECT_ROOT"
  );
});

test("loadVisualSkillsConfig: absolute paths in config remain absolute", async () => {
  const { projectRoot, cleanup } = await createTempProject({
    visualskillsDir: "/absolute/visualskills",
    catalogDir: "/absolute/catalog",
    publicAssetsDir: "/absolute/public",
    audioSources: [{ id: "src", path: "/absolute/audio" }]
  });
  try {
    const result = loadVisualSkillsConfig(projectRoot);
    assert.equal(result.visualskillsDir, "/absolute/visualskills");
    assert.equal(result.catalogDir, "/absolute/catalog");
    assert.equal(result.publicAssetsDir, "/absolute/public");
    assert.equal(result.audioSources[0].resolvedPath, "/absolute/audio");
  } finally {
    await cleanup();
  }
});

test("loadVisualSkillsConfig: raw config returned unmodified", async () => {
  const { projectRoot, cleanup } = await createTempProject({
    customField: "should-be-preserved",
    audioSources: [{ id: "src", path: "./audio" }]
  });
  try {
    const result = loadVisualSkillsConfig(projectRoot);
    assert.equal(result.raw.customField, "should-be-preserved");
    assert.equal(result.raw.audioSources[0].id, "src");
  } finally {
    await cleanup();
  }
});

test("VisualSkillsConfigError: has code and message", () => {
  const err = new VisualSkillsConfigError("TEST_CODE", "Test message");
  assert.equal(err.name, "VisualSkillsConfigError");
  assert.equal(err.code, "TEST_CODE");
  assert.equal(err.message, "Test message");
  assert.ok(err instanceof Error);
});