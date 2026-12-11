import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { inspectRender } from "../../scripts/inspect/inspect.mjs";
import { validateRenderInspection } from "../../scripts/qa/validate-inspection.mjs";
import {
  createRevisionPlan, validateRevisionRequest, applyFeedbackEvent, checkRevisionCompletion
} from "../../scripts/inspect/revision.mjs";
import { checkFFmpegAvailability } from "../../scripts/qa/utils/ffmpeg.mjs";

const execFileP = promisify(execFile);
const avail = await checkFFmpegAvailability();
const hasFfmpeg = avail.ffmpeg && avail.ffprobe;

let testDir;
let projectRoot;

test.beforeEach(async (t) => {
  if (!hasFfmpeg) { t.skip("ffmpeg/ffprobe not available"); return; }
  testDir = await mkdtemp(join(tmpdir(), "visualskills-inspect-"));
  projectRoot = testDir;
});

test.afterEach(async () => {
  if (testDir) await rm(testDir, { recursive: true, force: true });
});

async function genMedia(file, lavfiArgs) {
  const out = join(projectRoot, file);
  await execFileP("ffmpeg", ["-y", "-hide_banner", "-loglevel", "error", ...lavfiArgs, "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest", out]);
  return out;
}

function cleanArgs() {
  return ["-f", "lavfi", "-i", "testsrc=duration=2:size=320x240:rate=30",
          "-f", "lavfi", "-i", "sine=frequency=440:duration=2"];
}
function blackArgs() {
  return ["-f", "lavfi", "-i", "color=black:s=320x240:r=30:d=2",
          "-f", "lavfi", "-i", "sine=frequency=440:duration=2"];
}
function freezeArgs() {
  return ["-f", "lavfi", "-i", "testsrc=duration=2:size=320x240:rate=30,tpad=stop_mode=clone:stop_duration=2",
          "-f", "lavfi", "-i", "sine=frequency=440:duration=4"];
}
function silentArgs() {
  return ["-f", "lavfi", "-i", "testsrc=duration=2:size=320x240:rate=30",
          "-f", "lavfi", "-i", "anullsrc=channel_layout=mono:sample_rate=44100"];
}

function minimalPlan() {
  return {
    editorialPlanSchemaVersion: "1.0",
    editorialPlanId: "ep-inspect-test",
    status: "ready",
    projectReference: {
      projectId: "test-project", creativeDirectionSchemaVersion: "1.0",
      mediaIndexId: "mi-x", audioAnalysisId: "an-x", transcriptId: null,
      genreProfileId: "commercial/app-saas"
    },
    genreApplication: {
      genreId: "commercial/app-saas", phase: 4, structureId: "problem-solution",
      beats: [{ id: "hook", purpose: "hook", targetShare: 0.5, targetSeconds: 1 },
              { id: "cta", purpose: "cta", targetShare: 0.5, targetSeconds: 1 }],
      transitionStyle: { primary: "cut", secondary: [], avoid: [] },
      motionIdentityRef: "ui-clean", maximumSceneSeconds: 15, averageSceneSeconds: 5,
      cutDensityRange: { minCutsPerMinute: 5, maxCutsPerMinute: 30 },
      ctaStyle: "trial", techniquesUsed: ["cold-open", "hook-payoff"],
      transitionsApplied: { types: ["fade", "cut"], substitutions: [] }
    },
    timeline: { frameRate: 30, frameRateSource: "explicit --frame-rate", totalFrames: 60, aspect: "4:3" },
    sources: [],
    shots: [
      {
        shotId: "sh-01", sourceShotId: "src-sh-01",
        sourceRange: { inSeconds: 0, outSeconds: 1 }, recordRange: { inFrame: 0, outFrame: 30 },
        durationFrames: 30, purpose: "hook", techniqueId: "cold-open", narrativeFunction: "tease",
        musicRelation: null, transitionIn: { type: "fade", durationFrames: 15 },
        soundCues: [], motionGraphics: [], effects: [], colorDirection: { intent: "brand-palette", lutCategory: "neutral" },
        dialogueRef: null, rationale: "hook", confidence: 0.9, unresolved: []
      },
      {
        shotId: "sh-02", sourceShotId: "src-sh-02",
        sourceRange: { inSeconds: 1, outSeconds: 2 }, recordRange: { inFrame: 30, outFrame: 60 },
        durationFrames: 30, purpose: "cta", techniqueId: "hook-payoff", narrativeFunction: "resolve",
        musicRelation: { analysisId: "an-x", sectionId: "section-0", anchor: { eventType: "downbeat", eventIndex: 1, resolvedFrame: 30, toleranceFrames: 3 } },
        transitionIn: { type: "cut", durationFrames: 0 },
        soundCues: [], motionGraphics: [], effects: [], colorDirection: { intent: "brand-palette", lutCategory: "neutral" },
        dialogueRef: null, rationale: "cta", confidence: 0.9, unresolved: []
      }
    ],
    rejections: [], continuity: [],
    coverageChecks: {
      recordRangesContiguous: true, recordCoversTotal: true, allSourceRangesInBounds: true,
      allAnchorsResolve: true, noIneligibleSource: true, rejectionsJustified: true
    },
    assumptions: [], openQuestions: [], blockingIssues: [], conflicts: []
  };
}

test("clean render: technical pass findings, honest unevaluated checks, valid report", async (t) => {
  if (!hasFfmpeg) return t.skip("ffmpeg unavailable");
  const render = await genMedia("clean.mp4", cleanArgs());
  const report = await inspectRender({ projectRoot, renderPath: render });
  assert.equal(report.renderInspectionSchemaVersion, "1.0");
  assert.match(report.renderInspectionId, /^ri-[a-f0-9]{16}$/);
  assert.equal(report.deliverable.width, 320);
  assert.equal(report.deliverable.frameRate, 30);
  assert.ok(report.technicalFindings.some(f => f.check === "video-stream-present" && f.status === "pass"));
  assert.ok(report.unevaluatedChecks.some(u => u.check === "safe-area-text"));
  assert.ok(report.unevaluatedChecks.some(u => u.check === "integrated-loudness"));
  assert.equal(report.overallStatus, "pass");
  const validation = validateRenderInspection(report);
  assert.ok(validation.valid, validation.errors.join("; "));
});

test("seeded defects: black frames fail, silence warns, freeze fails", async (t) => {
  if (!hasFfmpeg) return t.skip("ffmpeg unavailable");
  const dark = await genMedia("dark.mp4", blackArgs());
  const darkReport = await inspectRender({ projectRoot, renderPath: dark });
  assert.equal(darkReport.overallStatus, "fail");
  assert.ok(darkReport.technicalFindings.some(f => f.check === "black-frames" && f.status === "fail"));
  assert.deepEqual(darkReport.blockingFindings, darkReport.technicalFindings.filter(f => f.status === "fail").map(f => f.findingId));

  const silent = await genMedia("silent.mp4", silentArgs());
  const silentReport = await inspectRender({ projectRoot, renderPath: silent });
  assert.ok(silentReport.technicalFindings.some(f => f.check === "audio-silence-gap" && f.status === "warning"),
    JSON.stringify(silentReport.technicalFindings.map(f => f.check)));

  const frozen = await genMedia("frozen.mp4", freezeArgs());
  const frozenReport = await inspectRender({ projectRoot, renderPath: frozen });
  assert.ok(frozenReport.technicalFindings.some(f => f.check === "frozen-frames" && f.status === "fail"),
    JSON.stringify(frozenReport.technicalFindings.map(f => [f.check, f.status])));
});

test("editorial seeded defect: plan boundaries/beat anchors mismatch a cut-free render", async (t) => {
  if (!hasFfmpeg) return t.skip("ffmpeg unavailable");
  const render = await genMedia("clean.mp4", cleanArgs());
  const planPath = join(projectRoot, "editorial-plan.json");
  await writeFile(planPath, JSON.stringify(minimalPlan(), null, 2));
  const audioPath = join(projectRoot, "audio-analysis.json");
  await writeFile(audioPath, JSON.stringify({
    analysisId: "an-x",
    payload: {
      downbeats: [{ t: 0, confidence: 0.9 }, { t: 1.0, confidence: 0.9 }],
      beats: [], sections: [{ id: "section-0", start: 0, end: 2 }], onsets: [], events: []
    }
  }, null, 2));
  const report = await inspectRender({ projectRoot, renderPath: render, planPath, audioAnalysisPath: audioPath });
  const boundary = report.editorialFindings.find(f => f.check === "shot-boundary");
  assert.ok(boundary, JSON.stringify(report.editorialFindings.map(f => f.check)));
  assert.equal(boundary.status, "fail");
  const beat = report.editorialFindings.find(f => f.check === "beat-alignment");
  assert.ok(beat && beat.status === "fail", JSON.stringify(report.editorialFindings));
  assert.equal(report.overallStatus, "fail");
  assert.ok(validateRenderInspection(report).valid);
});

test("determinism: identical inputs produce deep-equal reports", async (t) => {
  if (!hasFfmpeg) return t.skip("ffmpeg unavailable");
  const render = await genMedia("clean.mp4", cleanArgs());
  const r1 = await inspectRender({ projectRoot, renderPath: render });
  const r2 = await inspectRender({ projectRoot, renderPath: render });
  assert.deepEqual(r1, r2);
});

test("validator: tampered overallStatus and blocking lists are rejected", async (t) => {
  if (!hasFfmpeg) return t.skip("ffmpeg unavailable");
  const render = await genMedia("dark.mp4", blackArgs());
  const report = await inspectRender({ projectRoot, renderPath: render });
  report.overallStatus = "pass";
  const v = validateRenderInspection(report);
  assert.equal(v.valid, false);
  assert.ok(v.errors.some(e => e.includes("overallStatus")), v.errors.join("; "));
});

test("revision plan: blocking findings become actionable items; completion policy enforced", async (t) => {
  if (!hasFfmpeg) return t.skip("ffmpeg unavailable");
  const dark = await genMedia("dark.mp4", blackArgs());
  const inspection = await inspectRender({ projectRoot, renderPath: dark });
  const request = createRevisionPlan({ inspection, passLimit: 2 });
  assert.match(request.revisionRequestId, /^rev-[a-f0-9]{16}$/);
  assert.ok(request.items.length >= 1);
  const blackItem = request.items.find(i => i.findingId && inspection.technicalFindings.some(f => f.findingId === i.findingId && f.check === "black-frames"));
  assert.ok(blackItem, JSON.stringify(request.items.map(i => i.findingId)));
  assert.equal(blackItem.severity, "error");
  assert.equal(blackItem.category, "technical");
  assert.equal(blackItem.owningStage, "technical");
  assert.ok(validateRevisionRequest(request, { inspection }).valid);

  // Completion: error items must be verified (accepted-risk refused).
  assert.equal(checkRevisionCompletion(request).complete, false);
  assert.throws(() => applyFeedbackEvent(request, { itemId: blackItem.itemId, action: "accepted-risk", actor: "reviewer@x" }), /cannot be accepted-risk/);
  const addressed = applyFeedbackEvent(request, { itemId: blackItem.itemId, action: "addressed", actor: "editor@x", note: "re-render scheduled" });
  assert.equal(checkRevisionCompletion(addressed).complete, false, "addressed is not verified");
  const verified = applyFeedbackEvent(addressed, { itemId: blackItem.itemId, action: "verified", actor: "reviewer@x", note: "re-inspection clean" });
  // Original request unchanged (history preservation / immutability of input).
  assert.equal(request.items.find(i => i.itemId === blackItem.itemId).status, "open");
  assert.equal(verified.items.find(i => i.itemId === blackItem.itemId).history.length, 3);
  const completion = checkRevisionCompletion(verified);
  // Any remaining warning items may block completion until resolved.
  const remainingOpen = verified.items.filter(i => i.itemId !== blackItem.itemId && i.status === "open");
  assert.equal(completion.complete, remainingOpen.length === 0);
});

test("revision plan: human feedback validated; pass-limit blocks completion", async (t) => {
  if (!hasFfmpeg) return t.skip("ffmpeg unavailable");
  const render = await genMedia("clean.mp4", cleanArgs());
  const inspection = await inspectRender({ projectRoot, renderPath: render });
  const request = createRevisionPlan({
    inspection,
    passNumber: 3,
    passLimit: 2,
    feedbackItems: [{
      title: "Logo too small", description: "End logo illegible at mobile size",
      severity: "warning", requestedCorrection: "Increase logo scale at brand-close",
      reviewer: "reviewer@x", category: "visual", owningStage: "visual", timeSeconds: 1.8
    }]
  });
  const human = request.items.find(i => i.source === "human");
  assert.ok(human);
  assert.equal(human.reviewer, "reviewer@x");
  const completion = checkRevisionCompletion(request);
  assert.equal(completion.complete, false);
  assert.equal(completion.blockedPassLimit, true);
  assert.equal(request.overallStatus, "blocked-pass-limit");
  assert.ok(validateRevisionRequest(request, { inspection }).valid);
  assert.throws(
    () => createRevisionPlan({ inspection, feedbackItems: [{ title: "x" }] }),
    /missing required field/
  );
});
