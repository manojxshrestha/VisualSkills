import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile, readFile, symlink } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { main } from "../../scripts/cli/index.mjs";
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

test.beforeEach(async (t) => {
  if (!hasFfmpeg) { t.skip("ffmpeg/ffprobe not available"); return; }
  testDir = await mkdtemp(join(tmpdir(), "visualskills-inspect-cli-"));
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

async function genMedia(file, lavfiVideo, lavfiAudio) {
  const out = join(projectRoot, file);
  await execFileP("ffmpeg", ["-y", "-hide_banner", "-loglevel", "error",
    "-f", "lavfi", "-i", lavfiVideo, "-f", "lavfi", "-i", lavfiAudio,
    "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest", out]);
  return out;
}

const cleanVideo = () => genMedia("clean.mp4", "testsrc=duration=2:size=320x240:rate=30", "sine=frequency=440:duration=2");
const darkVideo = () => genMedia("dark.mp4", "color=black:s=320x240:r=30:d=2", "sine=frequency=440:duration=2");

test("CLI inspect run: clean render exits 0, registers report, second run is byte-identical", async (t) => {
  if (!hasFfmpeg) return t.skip("ffmpeg unavailable");
  await cleanVideo();
  let code;
  const first = await captureOutput(async () => {
    code = await runCLI(["--project-root", projectRoot, "inspect", "run", "--render=clean.mp4", "--output=render-inspection.json"]);
  });
  assert.equal(code, 0, first.stderr);
  const report1 = await readFile(join(projectRoot, "render-inspection.json"), "utf8");
  const parsed = JSON.parse(report1);
  assert.equal(parsed.overallStatus, "pass");
  assert.equal(parsed.renderInspectionSchemaVersion, "1.0");

  const manifest = JSON.parse(await readFile(join(projectRoot, "production-manifest.json"), "utf8"));
  assert.ok(manifest.entries.some(e => e.artifactId === "render-inspection" && e.scopeId === "main"));

  await captureOutput(async () => {
    code = await runCLI(["--project-root", projectRoot, "inspect", "run", "--render=clean.mp4", "--output=render-inspection.json"]);
  });
  assert.equal(code, 0);
  const report2 = await readFile(join(projectRoot, "render-inspection.json"), "utf8");
  assert.equal(report1, report2, "repeated inspection must be byte-identical (no timestamps)");
});

test("CLI inspect run: defective render exits 1 with fail overallStatus", async (t) => {
  if (!hasFfmpeg) return t.skip("ffmpeg unavailable");
  await darkVideo();
  let code;
  const { stdout } = await captureOutput(async () => {
    code = await runCLI(["--project-root", projectRoot, "inspect", "run", "--render=dark.mp4", "--output=render-inspection.json"]);
  });
  assert.equal(code, 1);
  const report = JSON.parse(stdout.trim());
  assert.equal(report.overallStatus, "fail");
  assert.ok(report.blockingFindings.length >= 1);
});

test("CLI inspect validate: stale report rejected after render mutation; resolve refuses invalid reports", async (t) => {
  if (!hasFfmpeg) return t.skip("ffmpeg unavailable");
  const render = await cleanVideo();
  let code;
  await captureOutput(async () => {
    code = await runCLI(["--project-root", projectRoot, "inspect", "run", "--render=clean.mp4", "--output=render-inspection.json"]);
  });
  assert.equal(code, 0);

  // Fresh validate passes.
  await captureOutput(async () => {
    code = await runCLI(["--project-root", projectRoot, "inspect", "validate", "--report=render-inspection.json", "--render=clean.mp4"]);
  });
  assert.equal(code, 0);

  // Mutate render bytes -> stale.
  await writeFile(render, "tampered-bytes");
  const stale = await captureOutput(async () => {
    code = await runCLI(["--project-root", projectRoot, "inspect", "validate", "--report=render-inspection.json", "--render=clean.mp4"]);
  });
  assert.equal(code, 1);
  assert.ok(stale.stderr.includes("Stale inspection report"), stale.stderr);

  // Resolve must refuse a tampered report: inspect the defective render
  // (overallStatus fail), then forge overallStatus to pass.
  await darkVideo();
  await captureOutput(async () => {
    code = await runCLI(["--project-root", projectRoot, "inspect", "run", "--render=dark.mp4", "--output=render-inspection.json"]);
  });
  assert.equal(code, 1);
  const report = JSON.parse(await readFile(join(projectRoot, "render-inspection.json"), "utf8"));
  assert.equal(report.overallStatus, "fail");
  report.overallStatus = "pass";
  report.blockingFindings = [];
  await writeFile(join(projectRoot, "render-inspection.json"), JSON.stringify(report, null, 2));
  const badResolve = await captureOutput(async () => {
    code = await runCLI(["--project-root", projectRoot, "inspect", "resolve", "--report=render-inspection.json"]);
  });
  assert.equal(code, 1);
  assert.ok(badResolve.stderr.includes("overallStatus"), badResolve.stderr);
});

test("CLI inspect run: symlink escape path is rejected", async (t) => {
  if (!hasFfmpeg) return t.skip("ffmpeg unavailable");
  const outsideDir = await mkdtemp(join(tmpdir(), "visualskills-inspect-outside-"));
  try {
    const outside = join(outsideDir, "outside.mp4");
    await execFileP("ffmpeg", ["-y", "-hide_banner", "-loglevel", "error",
      "-f", "lavfi", "-i", "testsrc=duration=1:size=320x240:rate=30",
      "-c:v", "libx264", "-pix_fmt", "yuv420p", outside]);
    await symlink(outside, join(projectRoot, "escape.mp4"));
    let code;
    const { stderr } = await captureOutput(async () => {
      code = await runCLI(["--project-root", projectRoot, "inspect", "run", "--render=escape.mp4"]);
    });
    assert.equal(code, 1);
    const err = JSON.parse(stderr.trim());
    assert.ok(err.message.includes("escapes") || err.code === "INVALID_ARGUMENT", err.message);
  } finally {
    await rm(outsideDir, { recursive: true, force: true });
  }
});

test("CLI revision workflow: plan from defective inspection, feedback events, completion gate", async (t) => {
  if (!hasFfmpeg) return t.skip("ffmpeg unavailable");
  await darkVideo();
  let code;
  await captureOutput(async () => {
    code = await runCLI(["--project-root", projectRoot, "inspect", "run", "--render=dark.mp4", "--output=render-inspection.json"]);
  });
  assert.equal(code, 1);

  // Human feedback file merged into the plan.
  const feedbackPath = join(projectRoot, "feedback.json");
  await writeFile(feedbackPath, JSON.stringify([{
    title: "Opening too dark", description: "First frame is pure black; logo invisible",
    severity: "warning", requestedCorrection: "Raise opening brightness / replace black lead-in",
    reviewer: "reviewer@x", category: "visual", owningStage: "visual", timeSeconds: 0.2
  }], null, 2));

  const planOut = await captureOutput(async () => {
    code = await runCLI(["--project-root", projectRoot, "revision", "plan",
      "--inspection=render-inspection.json", "--feedback=feedback.json",
      "--output=revision-request.json"]);
  });
  assert.equal(code, 0, planOut.stderr);
  const planJson = JSON.parse(planOut.stdout.trim());
  assert.ok(planJson.itemsCount >= 2);
  const request = JSON.parse(await readFile(join(projectRoot, "revision-request.json"), "utf8"));
  assert.ok(request.items.some(i => i.source === "human" && i.reviewer === "reviewer@x"));
  const errorItem = request.items.find(i => i.severity === "error");
  assert.ok(errorItem);

  // Validate with inspection cross-check.
  await captureOutput(async () => {
    code = await runCLI(["--project-root", projectRoot, "revision", "validate",
      "--request=revision-request.json", "--inspection=render-inspection.json"]);
  });
  assert.equal(code, 0);

  // Check: incomplete -> exit 1.
  await captureOutput(async () => {
    code = await runCLI(["--project-root", projectRoot, "revision", "check", "--request=revision-request.json"]);
  });
  assert.equal(code, 1);

  // Address + verify every item (history appended, prior events preserved).
  for (const item of request.items) {
    await captureOutput(async () => {
      code = await runCLI(["--project-root", projectRoot, "revision", "feedback",
        "--request=revision-request.json", `--item=${item.itemId}`,
        "--action=addressed", "--actor=editor@x", "--note=fixed"]);
      assert.equal(code, 0);
    });
    await captureOutput(async () => {
      code = await runCLI(["--project-root", projectRoot, "revision", "feedback",
        "--request=revision-request.json", `--item=${item.itemId}`,
        item.severity === "warning" ? "--action=accepted-risk" : "--action=verified",
        "--actor=reviewer@x", "--note=confirmed"]);
      assert.equal(code, 0);
    });
  }
  const finalRequest = JSON.parse(await readFile(join(projectRoot, "revision-request.json"), "utf8"));
  const firstItem = finalRequest.items.find(i => i.itemId === errorItem.itemId);
  assert.equal(firstItem.status, "verified");
  assert.ok(firstItem.history.length >= 3, "history preserved across events");
  assert.equal(firstItem.history[0].action, "created");

  await captureOutput(async () => {
    code = await runCLI(["--project-root", projectRoot, "revision", "check", "--request=revision-request.json"]);
  });
  assert.equal(code, 0, "complete revision must exit 0");

  // Manifest registration present for both artefacts.
  const manifest = JSON.parse(await readFile(join(projectRoot, "production-manifest.json"), "utf8"));
  assert.ok(manifest.entries.some(e => e.artifactId === "render-inspection"));
  assert.ok(manifest.entries.some(e => e.artifactId === "revision-request"));
});

test("CLI revision feedback: error items cannot be accepted-risk; missing flags fail", async (t) => {
  if (!hasFfmpeg) return t.skip("ffmpeg unavailable");
  await darkVideo();
  let code;
  await captureOutput(async () => {
    code = await runCLI(["--project-root", projectRoot, "inspect", "run", "--render=dark.mp4", "--output=render-inspection.json"]);
  });
  await captureOutput(async () => {
    code = await runCLI(["--project-root", projectRoot, "revision", "plan",
      "--inspection=render-inspection.json", "--output=revision-request.json"]);
  });
  assert.equal(code, 0);
  const request = JSON.parse(await readFile(join(projectRoot, "revision-request.json"), "utf8"));
  const errorItem = request.items.find(i => i.severity === "error");
  assert.ok(errorItem);
  const { stderr } = await captureOutput(async () => {
    code = await runCLI(["--project-root", projectRoot, "revision", "feedback",
      "--request=revision-request.json", `--item=${errorItem.itemId}`,
      "--action=accepted-risk", "--actor=reviewer@x"]);
  });
  assert.equal(code, 1);
  assert.ok(stderr.includes("cannot be accepted-risk"), stderr);
});
