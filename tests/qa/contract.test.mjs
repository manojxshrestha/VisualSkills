import test from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { mkdtemp, rm, writeFile, mkdir, readFile } from "node:fs/promises";
import { ALLOWED_PROVENANCE_TYPES, validateClaims } from "../../scripts/qa/validate-claims.mjs";
import { SUPPORTED_REQUEST_KEYS } from "../../scripts/audio/selection.mjs";
import { validateSync } from "../../scripts/qa/validate-sync.mjs";

const __dirname = fileURLToPath(new URL(".", import.meta.url));
const ROOT = join(__dirname, "../..");
const PROMPTS = [
  "01-intake.md", "02-research-and-claims.md", "03-creative-direction.md",
  "04-storyboard.md", "05-audio-direction.md", "06-asset-prompts.md",
  "07-remotion-handoff.md", "08-quality-assurance.md", "09-final-report.md"
];

async function promptText(name) {
  return readFile(join(ROOT, "prompts", name), "utf8");
}

/** Deterministic example extraction: fenced ```json blocks, else first column-0 { ... } accumulation. */
function extractJsonExamples(text) {
  const examples = [];
  const fenced = [...text.matchAll(/```json\n([\s\S]*?)```/g)].map(m => m[1]);
  for (const block of fenced) examples.push(JSON.parse(block));
  if (examples.length === 0) {
    const lines = text.split("\n");
    const start = lines.findIndex(l => l === "{");
    assert.notEqual(start, -1, "prompt shape example start not found");
    let end = -1;
    for (let i = start + 1; i < lines.length; i++) {
      if (lines[i] === "}") { end = i; break; }
    }
    assert.notEqual(end, -1, "prompt shape example end not found");
    examples.push(JSON.parse(lines.slice(start, end + 1).join("\n")));
  }
  return examples;
}

function backtickSet(segment) {
  return new Set([...segment.matchAll(/`([^`]+)`/g)].map(m => m[1]));
}

function segmentBetween(text, startAnchor, endAnchor) {
  const s = text.indexOf(startAnchor);
  assert.notEqual(s, -1, `anchor not found: ${startAnchor}`);
  const e = text.indexOf(endAnchor, s);
  assert.notEqual(e, -1, `anchor not found: ${endAnchor}`);
  return text.slice(s, e);
}

test("contract: every prompt JSON example parses deterministically", async () => {
  for (const name of PROMPTS) {
    const text = await promptText(name);
    const examples = extractJsonExamples(text);
    assert.ok(examples.length >= 1, `${name}: expected at least one JSON example`);
  }
});

test("contract: prompt 01 delivery profile table equals config/delivery-profiles.json", async () => {
  const text = await promptText("01-intake.md");
  const config = JSON.parse(await readFile(join(ROOT, "config/delivery-profiles.json"), "utf8"));
  const table = new Map();
  for (const line of text.split("\n")) {
    const m = line.match(/^\| `([^`]+)` \| ([^|]+) \| (final|preview) \|$/);
    if (m) table.set(m[1], m[3].trim());
  }
  const expected = new Map(config.profiles.map(p => [p.id, p.deliveryClass]));
  assert.deepEqual(table, expected);
});

test("contract: prompt 02 provenance types equal validator ALLOWED_PROVENANCE_TYPES", async () => {
  const text = await promptText("02-research-and-claims.md");
  const segment = segmentBetween(text, "must be one of the validator's allowed", "Map this stage's evidence types");
  const fromPrompt = backtickSet(segment);
  assert.deepEqual(fromPrompt, new Set(ALLOWED_PROVENANCE_TYPES));
});

test("contract: prompt 05 selector request keys equal SUPPORTED_REQUEST_KEYS", async () => {
  const text = await promptText("05-audio-direction.md");
  const segment = segmentBetween(text, "actually supports", "Any other key makes the selector throw");
  const fromPrompt = backtickSet(segment);
  // Documented negations/mentions in that sentence, not request keys:
  fromPrompt.delete("paletteId");
  fromPrompt.delete("blocked");
  fromPrompt.delete("approved");
  fromPrompt.delete('"blocked"');
  fromPrompt.delete('"music"');
  fromPrompt.delete('"sfx"');
  fromPrompt.delete('["approved"]');
  assert.deepEqual(fromPrompt, new Set(SUPPORTED_REQUEST_KEYS));
});

test("contract: prompt 04 timing field names are the ones timing.mjs reads, and sample storyboard validates", async () => {
  const timing = await readFile(join(ROOT, "scripts/qa/utils/timing.mjs"), "utf8");
  for (const field of ["startPercent", "endPercent", "startOffset", "endOffset", "anchorTime", "startTime", "endTime", "scope", "sceneId"]) {
    assert.ok(timing.includes(field), `timing.mjs does not read ${field}`);
  }
  const sampleDir = join(ROOT, "examples/sample-saas-ad");
  const result = await validateSync({
    storyboardPath: join(sampleDir, "src/storyboard.json"),
    productionSpecPath: join(sampleDir, "src/production-spec.json"),
    audioCataloguePath: join(sampleDir, "src/audio-catalog.json"),
    visualProvenancePath: join(sampleDir, "src/asset-provenance.json"),
    videoDurationSeconds: 30
  });
  assert.ok(result.checks.sceneCoverage.valid, JSON.stringify(result.checks.sceneCoverage.errors));
  assert.ok(result.checks.shotCoverage.valid, JSON.stringify(result.checks.shotCoverage.errors));
});

test("contract: prompt 06 names every visual manifest field validate-rights reads", async () => {
  const text = await promptText("06-asset-prompts.md");
  for (const field of ["assetId", "kind", "subKind", "filePath", "source", "sourceDetail", "creator", "licence", "licenceUrl", "permittedUses", "verificationEvidence", "hash", "restrictions", "sample"]) {
    assert.ok(text.includes(`\`${field}\``), `prompt 06 does not name manifest field ${field}`);
  }
});

test("contract: no prompt contains an absolute home path; prompt 08/09 disposition vocabularies align", async () => {
  for (const name of PROMPTS) {
    const text = await promptText(name);
    assert.ok(!/\/home\/[a-z][a-z0-9_-]*\//.test(text), `${name} contains an absolute home path`);
  }
  const p08 = await promptText("08-quality-assurance.md");
  const p09 = await promptText("09-final-report.md");
  for (const status of ["passed", "passed-with-minor-findings", "failed", "incomplete"]) {
    assert.ok(p08.includes(status), `prompt 08 missing status ${status}`);
    assert.ok(p09.includes(status), `prompt 09 missing status ${status}`);
  }
  assert.ok(/loudness range/i.test(p08), "prompt 08 must name the loudness range check");
  const prod = await readFile(join(ROOT, "scripts/qa/validate-production.mjs"), "utf8");
  assert.ok(prod.includes("loudnessRange"), "validate-production must emit loudnessRange check");
});

test("contract: behavioural drift — renamed storyboard timing field fails validateSync", async () => {
  const testDir = await mkdtemp(join(__dirname, "../../.tmp/test-contract-"));
  try {
    const sb = JSON.parse(await readFile(join(ROOT, "examples/sample-saas-ad/src/storyboard.json"), "utf8"));
    for (const scene of sb.scenes) { scene.startFrame = scene.startPercent; delete scene.startPercent; }
    await writeFile(join(testDir, "storyboard.json"), JSON.stringify(sb));
    await writeFile(join(testDir, "spec.json"), JSON.stringify({ schemaVersion: "1.0", audioAssets: [], visualAssets: [] }));
    const result = await validateSync({
      storyboardPath: join(testDir, "storyboard.json"),
      productionSpecPath: join(testDir, "spec.json"),
      videoDurationSeconds: 30
    });
    assert.equal(result.passed, false);
  } finally {
    await rm(testDir, { recursive: true, force: true });
  }
});

test("contract: behavioural drift — unmappable provenanceType fails validateClaims", async () => {
  const testDir = await mkdtemp(join(__dirname, "../../.tmp/test-contract-"));
  try {
    const registry = {
      schemaVersion: "1.0",
      projectId: "contract-test-project",
      claims: [{ claimId: "claim-001", wording: "Test", claimType: "feature", evidenceReferences: ["evidence-001"], verificationStatus: "verified", qualification: "Test", sample: false, evidenceReviewStatus: "reviewed" }],
      evidenceStore: [{ evidenceId: "evidence-001", provenanceType: "client-marketing", location: "https://example.com", description: "Test", hash: "sha256:abc", sample: false, review: { reviewedBy: "t@example.com", reviewedAt: "2026-12-10", organisation: "example.com", independenceAttestation: "x", evidenceExaminedAttestation: "x", findings: "x" } }]
    };
    await writeFile(join(testDir, "claims.json"), JSON.stringify(registry));
    const result = await validateClaims({ claimRegistryPath: join(testDir, "claims.json"), allowSampleClaims: false });
    assert.equal(result.passed, false);
  } finally {
    await rm(testDir, { recursive: true, force: true });
  }
});
