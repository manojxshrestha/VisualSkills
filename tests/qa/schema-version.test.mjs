import test from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { mkdtemp, rm, writeFile, readFile } from "node:fs/promises";
import { validateClaims, CLAIM_REGISTRY_SCHEMA_VERSION } from "../../scripts/qa/validate-claims.mjs";
import { validateRights, RIGHTS_INPUT_SCHEMA_VERSION, AUDIO_CATALOGUE_INPUT_SCHEMA_VERSION } from "../../scripts/qa/validate-rights.mjs";
import { validateSync, SYNC_INPUT_SCHEMA_VERSION } from "../../scripts/qa/validate-sync.mjs";
import { loadVisualSkillsConfig, CONFIG_SCHEMA_VERSION } from "../../scripts/audio/config.mjs";
import { CATALOG_SCHEMA_VERSION } from "../../scripts/audio/catalog.mjs";
import { SUPPORTED_CATALOG_SCHEMA_VERSIONS, WRITE_CATALOG_SCHEMA_VERSION, readAudioCatalog } from "../../scripts/audio/write-catalog.mjs";
import { SUPPORTED_POLICY_SCHEMA_VERSION } from "../../scripts/audio/rights.mjs";
import { DELIVERY_PROFILE_SCHEMA_VERSION } from "../../scripts/delivery/profile.mjs";

const __dirname = fileURLToPath(new URL(".", import.meta.url));
const ROOT = join(__dirname, "../..");

async function tempDir() {
  return mkdtemp(join(__dirname, "../../.tmp/test-schema-version-"));
}

function claimsRegistry(overrides = {}) {
  return {
    schemaVersion: "1.0",
    projectId: "schema-version-test",
    claims: [{ claimId: "claim-001", wording: "Test claim", claimType: "feature", evidenceReferences: ["evidence-001"], verificationStatus: "verified", qualification: "Test", sample: false }],
    evidenceStore: [{
      evidenceId: "evidence-001", provenanceType: "product-documentation", location: "https://example.com/docs",
      description: "Test evidence", hash: "sha256:abc123", sample: false,
      review: { reviewedBy: "t@example.com", reviewedAt: "2026-12-10", organisation: "example.com", independenceAttestation: "independent", evidenceExaminedAttestation: "examined", findings: "ok" }
    }],
    ...overrides
  };
}

test("schema-version: supported 1.0 claim registry accepted; content-only change needs no increment", async () => {
  const dir = await tempDir();
  try {
    const p = join(dir, "claims.json");
    await writeFile(p, JSON.stringify(claimsRegistry()));
    const ok = await validateClaims({ claimRegistryPath: p, allowSampleClaims: false });
    assert.equal(ok.passed, true);
    // Content-only change (wording/qualification differ, contract unchanged) at same version still passes.
    const reg2 = claimsRegistry();
    reg2.claims[0].wording = "Different wording, same contract";
    reg2.claims[0].qualification = "Changed qualification text only";
    await writeFile(p, JSON.stringify(reg2));
    const ok2 = await validateClaims({ claimRegistryPath: p, allowSampleClaims: false });
    assert.equal(ok2.passed, true);
    assert.equal(CLAIM_REGISTRY_SCHEMA_VERSION, "1.0");
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test("schema-version: unsupported, missing, and malformed claim registry versions rejected", async () => {
  const dir = await tempDir();
  try {
    const p = join(dir, "claims.json");
    for (const bad of ["2.0", "999.0", 1.0, null]) {
      const reg = claimsRegistry({ schemaVersion: bad });
      await writeFile(p, JSON.stringify(reg));
      await assert.rejects(validateClaims({ claimRegistryPath: p }), /Unsupported claim registry schemaVersion/);
    }
    const missing = claimsRegistry();
    delete missing.schemaVersion;
    await writeFile(p, JSON.stringify(missing));
    await assert.rejects(validateClaims({ claimRegistryPath: p }), /Unsupported claim registry schemaVersion/);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test("schema-version: validateRights rejects unsupported spec/provenance/catalogue versions, accepts supported", async () => {
  const dir = await tempDir();
  try {
    const spec = { schemaVersion: "1.0", audioAssets: [], visualAssets: [], claimReferences: [] };
    const catalog = { catalogSchemaVersion: "1.0", assets: [] };
    const provenance = { schemaVersion: "1.0", assets: [] };
    const writeAll = async (s, c, pv) => {
      await writeFile(join(dir, "spec.json"), JSON.stringify(s));
      await writeFile(join(dir, "catalog.json"), JSON.stringify(c));
      await writeFile(join(dir, "provenance.json"), JSON.stringify(pv));
    };
    const run = () => validateRights({
      productionSpecPath: join(dir, "spec.json"), audioCataloguePath: join(dir, "catalog.json"),
      visualProvenancePath: join(dir, "provenance.json"), requiredPermittedUses: ["commercial-advertising"],
      deliveryMode: "preview", developmentOverride: false
    });
    await writeAll(spec, catalog, provenance);
    assert.equal((await run()).passed, true);
    await writeAll({ ...spec, schemaVersion: "9.9" }, catalog, provenance);
    await assert.rejects(run(), /Unsupported production-spec schemaVersion/);
    await writeAll(spec, { ...catalog, catalogSchemaVersion: "9.9" }, provenance);
    await assert.rejects(run(), /Unsupported audio catalogue catalogSchemaVersion/);
    await writeAll(spec, catalog, { assets: [] });
    await assert.rejects(run(), /Unsupported visual provenance schemaVersion/);
    assert.equal(RIGHTS_INPUT_SCHEMA_VERSION, "1.0");
    assert.equal(AUDIO_CATALOGUE_INPUT_SCHEMA_VERSION, "1.0");
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test("schema-version: validateSync rejects unsupported storyboard/spec versions, accepts supported", async () => {
  const dir = await tempDir();
  try {
    const sb = { schemaVersion: "1.0", scenes: [{ sceneId: "s1", startPercent: 0, endPercent: 100, shots: [{ shotId: "sh1", startPercent: 0, endPercent: 100, captions: [], audioCues: [] }] }] };
    const spec = { schemaVersion: "1.0", audioAssets: [], visualAssets: [] };
    const run = () => validateSync({
      storyboardPath: join(dir, "storyboard.json"), productionSpecPath: join(dir, "spec.json"), videoDurationSeconds: 30
    });
    await writeFile(join(dir, "storyboard.json"), JSON.stringify(sb));
    await writeFile(join(dir, "spec.json"), JSON.stringify(spec));
    assert.equal((await run()).passed, true);
    await writeFile(join(dir, "storyboard.json"), JSON.stringify({ ...sb, schemaVersion: "2.0" }));
    await assert.rejects(run(), /Unsupported storyboard schemaVersion/);
    await writeFile(join(dir, "storyboard.json"), JSON.stringify(sb));
    await writeFile(join(dir, "spec.json"), JSON.stringify({ audioAssets: [], visualAssets: [] }));
    await assert.rejects(run(), /Unsupported production-spec schemaVersion/);
    assert.equal(SYNC_INPUT_SCHEMA_VERSION, "1.0");
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test("schema-version: consumer config requires supported 1.0 (missing/empty/malformed/unsupported rejected)", async () => {
  const dir = await tempDir();
  try {
    const base = { visualskillsDir: ".", catalogDir: ".", publicAssetsDir: ".", audioSources: [] };
    const writeCfg = (obj) => writeFile(join(dir, "visualskills.config.json"), JSON.stringify(obj));
    await writeCfg({ schemaVersion: "1.0", ...base });
    const ok = loadVisualSkillsConfig(dir);
    assert.equal(ok.schemaVersion, "1.0");
    assert.equal(CONFIG_SCHEMA_VERSION, "1.0");
    await writeCfg({ schemaVersion: "2.0", ...base });
    assert.throws(() => loadVisualSkillsConfig(dir), /not supported/);
    await writeCfg({ schemaVersion: 1.0, ...base });
    assert.throws(() => loadVisualSkillsConfig(dir), /non-empty string/);
    await writeCfg({ ...base });
    assert.throws(() => loadVisualSkillsConfig(dir), /non-empty string/);
    await writeCfg({ schemaVersion: "", ...base });
    assert.throws(() => loadVisualSkillsConfig(dir), /non-empty string/);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test("schema-version: audio catalogue reader accepts supported version, rejects unsupported/missing", async () => {
  const dir = await tempDir();
  try {
    await writeFile(join(dir, "visualskills.config.json"), JSON.stringify({
      schemaVersion: "1.0", visualskillsDir: ".", catalogDir: ".", publicAssetsDir: ".", audioSources: []
    }));
    await writeFile(join(dir, "catalog.json"), JSON.stringify({ catalogSchemaVersion: CATALOG_SCHEMA_VERSION, assets: [] }));
    const ok = await readAudioCatalog({ projectRoot: dir });
    assert.equal(ok.catalog.catalogSchemaVersion, CATALOG_SCHEMA_VERSION);
    await writeFile(join(dir, "catalog.json"), JSON.stringify({ catalogSchemaVersion: "9.9", assets: [] }));
    await assert.rejects(readAudioCatalog({ projectRoot: dir }), /not supported/);
    await writeFile(join(dir, "catalog.json"), JSON.stringify({ assets: [] }));
    await assert.rejects(readAudioCatalog({ projectRoot: dir }), /not supported/);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test("schema-version: legitimate different versions across independent contracts coexist", async () => {
  // Audio policy is legitimately 1.9; catalogue/delivery/config contracts are 1.0. No global synchronisation.
  assert.equal(SUPPORTED_POLICY_SCHEMA_VERSION, "1.9");
  assert.equal(CATALOG_SCHEMA_VERSION, "1.0");
  assert.equal(WRITE_CATALOG_SCHEMA_VERSION, CATALOG_SCHEMA_VERSION);
  assert.deepEqual([...SUPPORTED_CATALOG_SCHEMA_VERSIONS], [CATALOG_SCHEMA_VERSION]);
  assert.equal(DELIVERY_PROFILE_SCHEMA_VERSION, "1.0");
  const policy = JSON.parse(await readFile(join(ROOT, "config/audio-policy.json"), "utf8"));
  assert.equal(policy.schemaVersion, SUPPORTED_POLICY_SCHEMA_VERSION);
  const delivery = JSON.parse(await readFile(join(ROOT, "config/delivery-profiles.json"), "utf8"));
  assert.equal(delivery.schemaVersion, DELIVERY_PROFILE_SCHEMA_VERSION);
});

test("schema-version: actual audio catalogue version in repo is preserved and supported (no downgrade/invented bump)", async () => {
  // Inspection finding: this repository contains no audio-catalog.schema.json and no 1.1 catalogue version;
  // the actual emitted/sampled catalogue version is CATALOG_SCHEMA_VERSION ("1.0"). It must remain supported unchanged.
  const sample = JSON.parse(await readFile(join(ROOT, "examples/sample-saas-ad/src/audio-catalog.json"), "utf8"));
  assert.equal(sample.catalogSchemaVersion, CATALOG_SCHEMA_VERSION);
  assert.ok(SUPPORTED_CATALOG_SCHEMA_VERSIONS.includes(sample.catalogSchemaVersion));
});

test("schema-version: new contracts default to 1.0 (all non-policy version constants)", async () => {
  const { PALETTE_SCHEMA_VERSION } = await import("../../scripts/audio/palette.mjs");
  const { SELECTION_SCHEMA_VERSION } = await import("../../scripts/audio/selection.mjs");
  const { CATALOG_SCHEMA_VERSION: catV } = await import("../../scripts/audio/catalog.mjs");
  for (const v of [CONFIG_SCHEMA_VERSION, catV, PALETTE_SCHEMA_VERSION, SELECTION_SCHEMA_VERSION, DELIVERY_PROFILE_SCHEMA_VERSION]) {
    assert.equal(v, "1.0");
  }
  const example = JSON.parse(await readFile(join(ROOT, "visualskills.config.example.json"), "utf8"));
  assert.equal(example.schemaVersion, "1.0");
});
