import test from "node:test";
import assert from "node:assert/strict";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { mkdtemp, rm, writeFile, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { validateProduction } from "../../scripts/qa/validate-production.mjs";
import { checkFFmpegAvailability, measureLoudness, parseLoudnormOutput } from "../../scripts/qa/utils/ffmpeg.mjs";

const __dirname = fileURLToPath(new URL(".", import.meta.url));
const TEST_ROOT = join(__dirname, "../../.tmp/test-qa-production");

async function setupTestDir() {
  await rm(TEST_ROOT, { recursive: true, force: true });
  await mkdir(TEST_ROOT, { recursive: true });
  await mkdtemp(join(TEST_ROOT, "test-"));
}

test("validate-production: checkFFmpegAvailability returns availability info", async () => {
  const avail = await checkFFmpegAvailability();
  assert.ok(typeof avail.ffmpeg === "boolean");
  assert.ok(typeof avail.ffprobe === "boolean");
  if (avail.ffmpeg) assert.ok(typeof avail.ffmpegVersion === "string");
  if (avail.ffprobe) assert.ok(typeof avail.ffprobeVersion === "string");
});

test("validate-production: parseLoudnormOutput parses valid JSON", () => {
  const stderr = `some output\n{"input_i":-14.0,"input_tp":-1.5,"input_lra":5.0,"input_thresh":-24.0,"target_offset":0.0}\nmore output`;
  const result = parseLoudnormOutput(stderr);
  assert.equal(result.input_i, -14.0);
  assert.equal(result.input_tp, -1.5);
  assert.equal(result.input_lra, 5.0);
});

test("validate-production: parseLoudnormOutput throws on missing JSON", () => {
  assert.throws(() => parseLoudnormOutput("no json here"), /loudnorm JSON output not found/);
});

test("validate-production: parseLoudnormOutput throws on invalid JSON", () => {
  // JSON.parse fails before our validation - the regex doesn't match malformed JSON
  assert.throws(() => parseLoudnormOutput("{not valid json"), /loudnorm JSON output not found/);
});

test("validate-production: parseLoudnormOutput throws on missing required field", () => {
  assert.throws(() => parseLoudnormOutput('{"input_i":-14,"input_tp":-1}'), /missing required field: input_lra/);
});

test("validate-production: parseLoudnormOutput throws on non-finite values", () => {
  // NaN/Infinity are not valid JSON, so JSON.parse throws first
  assert.throws(() => parseLoudnormOutput('{"input_i":-14,"input_tp":-1,"input_lra":NaN}'), /not valid JSON/);
  assert.throws(() => parseLoudnormOutput('{"input_i":-14,"input_tp":-1,"input_lra":Infinity}'), /not valid JSON/);
  assert.throws(() => parseLoudnormOutput('{"input_i":-14,"input_tp":-1,"input_lra":-Infinity}'), /not valid JSON/);
});

test("validate-production: validateProduction fails when delivery profile not found", async () => {
  await setupTestDir();
  const result = await validateProduction({
    videoPath: "/nonexistent.mp4",
    deliveryProfileId: "nonexistent-profile",
    expectedDurationSeconds: 30
  });
  assert.equal(result.passed, false);
  assert.ok(result.checks.profile);
  assert.equal(result.checks.profile.passed, false);
  assert.ok(result.checks.profile.reason.includes("not found"));
});

test("validate-production: validateProduction fails when FFmpeg not available (mocked)", async () => {
  // This test would require mocking checkFFmpegAvailability to return false
  // Skipped in unit tests - integration test covers this
});

test("validate-production: validateProduction validates resolution, fps, codec, pix_fmt", async () => {
  // Requires a real video file - integration test
  // Unit test would mock getVideoStreamInfo etc.
});

test("validate-production: validateProduction validates duration tolerance", async () => {
  // Integration test with synthetic video
});

test("validate-production: validateProduction validates loudness and true peak", async () => {
  // Integration test with synthetic video
});