import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile, readFile, access } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { main } from "../../scripts/cli/index.mjs";
import { detectHardware } from "../../scripts/hardware/detect.mjs";
import { buildCapabilityRegistry, verifyCapabilities } from "../../scripts/hardware/registry.mjs";
import { checkFFmpegAvailability } from "../../scripts/qa/utils/ffmpeg.mjs";

const execFileP = promisify(execFile);
const avail = await checkFFmpegAvailability();
const hasFfmpeg = avail.ffmpeg && avail.ffprobe;

let testDir;
let projectRoot;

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

async function hostHasVerifiedHwEncoder() {
  const detection = await detectHardware();
  const verification = await verifyCapabilities(detection);
  const registry = buildCapabilityRegistry(detection, verification);
  return registry.capabilities.some(c => c.status === "verified" && c.category === "video-encoding" && c.backend !== "cpu");
}

test.beforeEach(async (t) => {
  if (!hasFfmpeg) { t.skip("ffmpeg unavailable"); return; }
  testDir = await mkdtemp(join(tmpdir(), "visualskills-hw-cli-"));
  projectRoot = testDir;
  const config = {
    schemaVersion: "1.0", projectId: "test-project", seed: "test-seed",
    visualskillsDir: "./VisualSkills", catalogDir: "./vs/catalog",
    publicAssetsDir: "./public/vs-assets", deliveryProfile: null, audioSources: []
  };
  await writeFile(join(projectRoot, "visualskills.config.json"), JSON.stringify(config, null, 2));
});

test.afterEach(async () => {
  if (testDir) await rm(testDir, { recursive: true, force: true });
});

async function makeInput() {
  await execFileP("ffmpeg", ["-y", "-hide_banner", "-loglevel", "error",
    "-f", "lavfi", "-i", "testsrc=duration=1:size=320x240:rate=30",
    "-f", "lavfi", "-i", "sine=frequency=440:duration=1",
    "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest", join(projectRoot, "in.mp4")]);
}

test("CLI hardware detect: registry shape, honestly separates rendering from encoding", async (t) => {
  if (!hasFfmpeg) return t.skip("ffmpeg unavailable");
  let code;
  const { stdout, stderr } = await captureOutput(async () => {
    code = await runCLI(["--project-root", projectRoot, "hardware", "detect"]);
  });
  assert.equal(code, 0, stderr);
  const report = JSON.parse(stdout.trim());
  assert.equal(report.schemaVersion, "1.0");
  assert.ok(report.cpu.logicalCores >= 1);
  const libx264 = report.capabilities.find(c => c.id === "encoding:libx264");
  assert.equal(libx264.status, "supported");
  const remotion = report.capabilities.find(c => c.id === "rendering:remotion-browser");
  assert.match(remotion.limitations.join(" "), /does not GPU-accelerate/i);
});

test("CLI hardware verify: cpu encoder verified by execution; listed-but-dead hwaccel not verified", async (t) => {
  if (!hasFfmpeg) return t.skip("ffmpeg unavailable");
  let code;
  const { stdout } = await captureOutput(async () => {
    code = await runCLI(["--project-root", projectRoot, "hardware", "verify"]);
  });
  assert.equal(code, 0);
  const report = JSON.parse(stdout.trim());
  const libx264 = report.capabilities.find(c => c.id === "encoding:libx264");
  assert.equal(libx264.verificationStatus, "verified");
  for (const cap of report.capabilities.filter(c => c.category === "video-decoding")) {
    assert.notEqual(cap.status, "verified", `${cap.id} must not claim verified without a passing decode`);
  }
});

test("CLI hardware profile: cpu forces software, auto falls back honestly, gpu fails clearly on cpu-only hosts", async (t) => {
  if (!hasFfmpeg) return t.skip("ffmpeg unavailable");
  let code;
  const cpuOut = await captureOutput(async () => {
    code = await runCLI(["--project-root", projectRoot, "hardware", "profile", "--profile=cpu"]);
  });
  assert.equal(code, 0, cpuOut.stderr);
  assert.equal(JSON.parse(cpuOut.stdout.trim()).selection.backend, "cpu");

  const autoOut = await captureOutput(async () => {
    code = await runCLI(["--project-root", projectRoot, "hardware", "profile", "--profile=auto"]);
  });
  assert.equal(code, 0, autoOut.stderr);
  const autoSel = JSON.parse(autoOut.stdout.trim()).selection;
  assert.ok(autoSel.encoder);

  if (await hostHasVerifiedHwEncoder()) {
    t.skip("host has a verified hardware encoder; gpu-unavailable path not applicable");
    return;
  }
  const gpuRun = await captureOutput(async () => {
    code = await runCLI(["--project-root", projectRoot, "hardware", "profile", "--profile=gpu"]);
  });
  assert.equal(code, 1);
  assert.ok(gpuRun.stderr.includes("GPU") || gpuRun.stderr.includes("verified"), gpuRun.stderr);
});

test("CLI hardware profile: config executionProfile is honored with cli override precedence", async (t) => {
  if (!hasFfmpeg) return t.skip("ffmpeg unavailable");
  const withConfig = join(projectRoot, "visualskills.config.json");
  const raw = JSON.parse(await readFile(withConfig, "utf8"));
  raw.executionProfile = "cpu";
  await writeFile(withConfig, JSON.stringify(raw, null, 2));
  let code;
  const { stdout } = await captureOutput(async () => {
    code = await runCLI(["--project-root", projectRoot, "hardware", "profile"]);
  });
  assert.equal(code, 0);
  const out = JSON.parse(stdout.trim());
  assert.equal(out.profile, "cpu");
  assert.equal(out.profileSource, "config executionProfile");
});

test("CLI hardware benchmark: cpu measurement recorded, temp outputs cleaned, gpu request fails clearly", async (t) => {
  if (!hasFfmpeg) return t.skip("ffmpeg unavailable");
  await makeInput();
  let code;
  const { stdout, stderr } = await captureOutput(async () => {
    code = await runCLI(["--project-root", projectRoot, "hardware", "benchmark", "--input=in.mp4", "--profile=cpu"]);
  });
  assert.equal(code, 0, stderr);
  const report = JSON.parse(stdout.trim());
  assert.equal(report.benchmarks[0].ok, true);
  assert.ok(report.benchmarks[0].outputSha256.startsWith("sha256:"));
  assert.ok(report.benchmarks[0].elapsedMs > 0);
  await assert.rejects(access(join(projectRoot, ".bench-cpu.mp4")), /ENOENT/);

  if (await hostHasVerifiedHwEncoder()) { t.skip("host has verified hw encoder"); return; }
  const gpuRun = await captureOutput(async () => {
    code = await runCLI(["--project-root", projectRoot, "hardware", "benchmark", "--input=in.mp4", "--profile=gpu"]);
  });
  assert.equal(code, 1);
});
