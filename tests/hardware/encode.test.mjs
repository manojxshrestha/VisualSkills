import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile, readFile, access } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { encodeVideo, benchmarkEncode } from "../../scripts/hardware/ffmpeg-accel.mjs";
import { detectHardware } from "../../scripts/hardware/detect.mjs";
import { buildCapabilityRegistry, verifyCapabilities } from "../../scripts/hardware/registry.mjs";
import { checkFFmpegAvailability } from "../../scripts/qa/utils/ffmpeg.mjs";

const execFileP = promisify(execFile);
const avail = await checkFFmpegAvailability();
const hasFfmpeg = avail.ffmpeg && avail.ffprobe;

let testDir;
let projectRoot;

test.beforeEach(async (t) => {
  if (!hasFfmpeg) { t.skip("ffmpeg unavailable"); return; }
  testDir = await mkdtemp(join(tmpdir(), "visualskills-hwenc-"));
  projectRoot = testDir;
});

test.afterEach(async () => {
  if (testDir) await rm(testDir, { recursive: true, force: true });
});

async function makeInput() {
  const input = join(projectRoot, "in.mp4");
  await execFileP("ffmpeg", ["-y", "-hide_banner", "-loglevel", "error",
    "-f", "lavfi", "-i", "testsrc=duration=1:size=320x240:rate=30",
    "-f", "lavfi", "-i", "sine=frequency=440:duration=1",
    "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest", input]);
  return "in.mp4";
}

async function liveRegistry() {
  const detection = await detectHardware();
  const verification = await verifyCapabilities(detection);
  return buildCapabilityRegistry(detection, verification);
}

test("cpu encode: output exists, digest computed from actual bytes, backend recorded", async (t) => {
  if (!hasFfmpeg) return t.skip("ffmpeg unavailable");
  await makeInput();
  const registry = await liveRegistry();
  const result = await encodeVideo({
    projectRoot, inputPath: "in.mp4", outputPath: "out-cpu.mp4",
    registry, profile: "cpu", codec: "h264"
  });
  assert.equal(result.backend, "cpu");
  assert.equal(result.encoder, "libx264");
  const bytes = await readFile(join(projectRoot, "out-cpu.mp4"));
  assert.ok(bytes.length > 0);
  const { createHash } = await import("node:crypto");
  assert.equal(result.outputSha256, `sha256:${createHash("sha256").update(bytes).digest("hex")}`);
});

test("gpu profile without verified backend throws and leaves no partial output", async (t) => {
  if (!hasFfmpeg) return t.skip("ffmpeg unavailable");
  await makeInput();
  const registry = await liveRegistry();
  const hasVerifiedHw = registry.capabilities.some(c => c.status === "verified" && c.category === "video-encoding" && c.backend !== "cpu");
  if (hasVerifiedHw) { t.skip("host has verified hardware encoder; unavailable-path not applicable"); return; }
  await assert.rejects(
    encodeVideo({ projectRoot, inputPath: "in.mp4", outputPath: "out-gpu.mp4", registry, profile: "gpu", codec: "h264" }),
    (e) => e.code === "GPU_UNAVAILABLE"
  );
  await assert.rejects(access(join(projectRoot, "out-gpu.mp4")), /ENOENT/, "no partial output may remain");
});

test("auto fallback: bogus 'verified' hardware encoder fails over to CPU with recorded fallback", async (t) => {
  if (!hasFfmpeg) return t.skip("ffmpeg unavailable");
  await makeInput();
  // Injected registry claiming nvenc verified (it is not compiled here) —
  // the encode must fail over to CPU and say so, never pretend GPU ran.
  const registry = {
    capabilities: [
      { id: "encoding:libx264", category: "video-encoding", backend: "cpu", encoder: "libx264", codec: "h264", status: "supported" },
      { id: "encoding:h264_nvenc", category: "video-encoding", backend: "nvenc", encoder: "h264_nvenc", codec: "h264", status: "verified" }
    ]
  };
  const result = await encodeVideo({
    projectRoot, inputPath: "in.mp4", outputPath: "out-fallback.mp4",
    registry, profile: "auto", codec: "h264"
  });
  assert.equal(result.backend, "cpu");
  assert.match(result.fallback, /hardware backend h264_nvenc failed/);
  assert.equal(result.attempts.filter(a => !a.ok).length, 1);
  assert.equal(result.attempts[0].encoder, "h264_nvenc");
  await access(join(projectRoot, "out-fallback.mp4"));
});

test("benchmark: cpu measurements recorded, temp outputs cleaned up", async (t) => {
  if (!hasFfmpeg) return t.skip("ffmpeg unavailable");
  await makeInput();
  const registry = await liveRegistry();
  const result = await benchmarkEncode({ projectRoot, inputPath: "in.mp4", registry, profile: "cpu", codec: "h264" });
  assert.ok(result.input.sha256.startsWith("sha256:"));
  assert.equal(result.benchmarks.length, 1);
  assert.equal(result.benchmarks[0].ok, true);
  assert.ok(result.benchmarks[0].elapsedMs > 0);
  assert.ok(result.benchmarks[0].outputSha256.startsWith("sha256:"));
  await assert.rejects(access(join(projectRoot, ".bench-cpu.mp4")), /ENOENT/);
});

test("encode integrity: pre-existing destination is untouched after a failed gpu encode", async (t) => {
  if (!hasFfmpeg) return t.skip("ffmpeg unavailable");
  await makeInput();
  await writeFile(join(projectRoot, "keep.mp4"), "original-bytes");
  const registry = await liveRegistry();
  const hasVerifiedHw = registry.capabilities.some(c => c.status === "verified" && c.category === "video-encoding" && c.backend !== "cpu");
  if (hasVerifiedHw) { t.skip("host has verified hardware encoder"); return; }
  await assert.rejects(
    encodeVideo({ projectRoot, inputPath: "in.mp4", outputPath: "keep.mp4", registry, profile: "gpu", codec: "h264" }),
    (e) => e.code === "GPU_UNAVAILABLE"
  );
  assert.equal(await readFile(join(projectRoot, "keep.mp4"), "utf8"), "original-bytes");
});
