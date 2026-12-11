/**
 * Render Inspection — Stage 08 three-level inspection of rendered outputs.
 *
 * Implements RenderInspection 1.0 (docs/ARCHITECTURE.md §9) with honest
 * detectors only:
 * - Technical (ffmpeg/ffprobe): duration, frame rate, resolution, aspect,
 *   codecs, loudness/true-peak (via validate-production when a delivery
 *   profile is supplied), black frames, frozen frames, audio silence gaps,
 *   near-clipping.
 * - Visual (ffmpeg filters): sampled luminance flicker heuristic.
 *   Safe-area/text/composition checks are recorded as unevaluated — the
 *   installed toolchain has no OCR or semantic vision, and this module
 *   never claims otherwise.
 * - Editorial (plan comparison): render cut detection (scdet) vs plan
 *   record boundaries, beat-anchor alignment vs AudioAnalysis, contact
 *   sheet shot identity when sheets actually exist, CTA integrity.
 *
 * Deterministic: no wall-clock timestamps, no duration measurements in
 * the report; IDs derive from input fingerprints. The rendered file is
 * only read, never modified.
 *
 * @module scripts/inspect/inspect
 */

import { readFile, access } from "node:fs/promises";
import { createHash } from "node:crypto";
import { join, relative, isAbsolute, resolve } from "node:path";
import { runCommand, checkFFmpegAvailability, getVideoStreamInfo, getAudioStreamInfo, getFormatInfo, fileSha256 } from "../qa/utils/ffmpeg.mjs";
import { detectScenes } from "../analyze/scenes.mjs";
import { validateProduction } from "../qa/validate-production.mjs";
import { streamSha256File, resolveContainedFile } from "../qa/production.mjs";

export const RENDER_INSPECTION_SCHEMA_VERSION = "1.0";

function stableStringify(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  const keys = Object.keys(value).sort((a, b) => a.localeCompare(b));
  return `{${keys.map(k => `${JSON.stringify(k)}:${stableStringify(value[k])}`).join(",")}}`;
}

function relTo(projectRoot, p) {
  if (!p) return null;
  return relative(projectRoot, isAbsolute(p) ? p : join(projectRoot, p));
}

async function fingerprintFile(projectRoot, absPath) {
  try {
    return { path: relTo(projectRoot, absPath), sha256: await streamSha256File(absPath) };
  } catch {
    return { path: relTo(projectRoot, absPath), sha256: null };
  }
}

function parseSegments(stderr, kind, endOfStreamSeconds = null) {
  // ffmpeg detectors emit start/end/duration either on one line
  // (blackdetect) or across separate log lines (silencedetect/freezedetect).
  // Zip the values in emission order. A trailing segment still open at EOF
  // (freezedetect may never emit its end line) is closed at stream duration.
  const grab = (suffix) => [...stderr.matchAll(new RegExp(`${kind}_${suffix}:\\s*([0-9.]+)`, "g"))].map(m => Number(m[1]));
  const starts = grab("start");
  const ends = grab("end");
  const durations = grab("duration");
  const out = [];
  for (let i = 0; i < Math.min(starts.length, ends.length, durations.length); i++) {
    out.push({ start: starts[i], end: ends[i], duration: durations[i] });
  }
  if (starts.length > ends.length && endOfStreamSeconds !== null) {
    const start = starts[starts.length - 1];
    if (endOfStreamSeconds > start) {
      out.push({ start, end: endOfStreamSeconds, duration: endOfStreamSeconds - start });
    }
  }
  return out;
}

async function runFilterDetect(renderAbs, ffmpegArgs) {
  const { stderr } = await runCommand("ffmpeg", ["-hide_banner", "-nostats", "-i", renderAbs, ...ffmpegArgs, "-f", "null", "-"], { timeout: 120000 });
  return stderr;
}

async function grayThumbnail(file, seekSeconds = null) {
  const args = ["-hide_banner", "-nostats"];
  if (seekSeconds !== null) args.push("-ss", String(seekSeconds));
  args.push("-i", file, "-frames:v", "1", "-vf", "scale=8:8,format=gray", "-f", "rawvideo", "-");
  const { stdout, exitCode } = await runCommand("ffmpeg", args, { timeout: 60000 });
  if (exitCode !== 0 || !stdout || stdout.length < 64) return null;
  return stdout.subarray(0, 64);
}

function meanAbsDiff(a, b) {
  if (!a || !b || a.length !== b.length) return null;
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += Math.abs(a[i] - b[i]);
  return sum / a.length;
}

/**
 * Inspects a rendered video.
 * @param {object} options
 * @param {string} options.projectRoot
 * @param {string} options.renderPath - Rendered file (project-relative or absolute; must be contained)
 * @param {string} [options.planPath]
 * @param {string} [options.mediaIndexPath]
 * @param {string} [options.audioAnalysisPath]
 * @param {string} [options.deliveryProfileId]
 * @param {number} [options.expectedDurationSeconds]
 * @returns {Promise<object>} RenderInspection report (deterministic)
 */
export async function inspectRender(options) {
  const { projectRoot, renderPath, planPath, mediaIndexPath, audioAnalysisPath, deliveryProfileId, expectedDurationSeconds } = options;
  if (!projectRoot || !renderPath) {
    const err = new Error("inspectRender requires projectRoot and renderPath");
    err.code = "INVALID_ARGUMENT";
    throw err;
  }
  const abs = (p) => isAbsolute(p) ? resolve(p) : join(projectRoot, p);
  const renderAbs = await resolveContainedFile(projectRoot, renderPath); // throws escape/missing coded errors
  const renderSha = await fileSha256(renderAbs).then(h => `sha256:${h}`).catch(() => null);

  const findings = { technical: [], visual: [], editorial: [] };
  const counters = { technical: 0, visual: 0, editorial: 0 };
  const addFinding = (level, fields) => {
    counters[level]++;
    const prefix = level === "technical" ? "tech" : level === "visual" ? "vis" : "ed";
    const finding = {
      findingId: `${prefix}-${String(counters[level]).padStart(3, "0")}`,
      level,
      check: fields.check,
      status: fields.status,
      severity: fields.severity,
      confidence: fields.confidence ?? null,
      detector: fields.detector,
      evidence: fields.evidence ?? {},
      expected: fields.expected ?? null,
      actual: fields.actual ?? null,
      tolerance: fields.tolerance ?? null,
      frame: fields.frame ?? null,
      timeSeconds: fields.timeSeconds ?? null,
      shotId: fields.shotId ?? null,
      notes: fields.notes ?? null,
      recommendation: fields.recommendation ?? null
    };
    findings[level].push(finding);
    return finding;
  };
  const unevaluated = [];
  const addUnevaluated = (level, check, detector, reason) => {
    unevaluated.push({ level, check, detector, reason });
  };

  // Load optional plan artefacts (errors become findings, inspection continues).
  let plan = null, mediaIndex = null, audioAnalysis = null;
  const loadOptional = async (p, artifact) => {
    if (!p) return null;
    try {
      return JSON.parse(await readFile(abs(p), "utf8"));
    } catch (e) {
      addFinding("technical", {
        check: "artifact-load", status: "fail", severity: "error", detector: "json",
        evidence: { path: relTo(projectRoot, p), error: e.message },
        notes: `${artifact} could not be loaded; dependent editorial checks are unevaluated`
      });
      return null;
    }
  };
  plan = await loadOptional(planPath, "EditorialPlan");
  mediaIndex = await loadOptional(mediaIndexPath, "MediaIndex");
  audioAnalysis = await loadOptional(audioAnalysisPath, "AudioAnalysis");

  const avail = await checkFFmpegAvailability();
  const execution = {
    ffmpegVersion: avail.ffmpegVersion,
    ffprobeVersion: avail.ffprobeVersion,
    detectors: ["ffprobe", "ffmpeg.blackdetect", "ffmpeg.freezedetect", "ffmpeg.silencedetect", "ffmpeg.signalstats", "ffmpeg.scdet", "ffmpeg.loudnorm (via validate-production)"]
  };

  let deliverable = { path: relTo(projectRoot, renderAbs), sha256: renderSha, durationSeconds: null, frameRate: null, width: null, height: null, aspect: null, videoCodec: null, audioCodec: null, hasAudio: false };
  let durationSeconds = null;
  let frameRate = null;
  let cuts = null; // detected cut times (seconds), excluding 0

  if (!avail.ffmpeg || !avail.ffprobe) {
    addFinding("technical", {
      check: "ffmpeg-availability", status: "fail", severity: "error", detector: "ffprobe",
      evidence: { ffmpeg: avail.ffmpeg, ffprobe: avail.ffprobe },
      notes: "ffmpeg/ffprobe unavailable; technical inspection cannot be performed"
    });
    addUnevaluated("technical", "all-media-checks", "ffmpeg", "ffmpeg/ffprobe not available in PATH");
  } else {
    // ---- Technical: probe facts ----
    let videoInfo = null, audioInfo = null, formatInfo = null;
    try { formatInfo = await getFormatInfo(renderAbs); } catch (e) {
      addFinding("technical", { check: "container-probe", status: "fail", severity: "error", detector: "ffprobe", evidence: { error: e.message } });
    }
    try { videoInfo = await getVideoStreamInfo(renderAbs); } catch (e) {
      addFinding("technical", { check: "video-stream", status: "fail", severity: "error", detector: "ffprobe", evidence: { error: e.message } });
    }
    try { audioInfo = await getAudioStreamInfo(renderAbs); } catch { audioInfo = null; }

    if (formatInfo) durationSeconds = formatInfo.duration;
    if (videoInfo) {
      frameRate = parseFloat(videoInfo.frameRate);
      deliverable = {
        ...deliverable,
        durationSeconds,
        frameRate,
        width: videoInfo.width,
        height: videoInfo.height,
        aspect: videoInfo.height ? `${videoInfo.width}:${videoInfo.height}` : null,
        videoCodec: videoInfo.codec,
        audioCodec: audioInfo?.codec ?? null,
        hasAudio: audioInfo !== null
      };
    }

    if (videoInfo) {
      addFinding("technical", {
        check: "video-stream-present", status: "pass", severity: "info", detector: "ffprobe",
        evidence: { codec: videoInfo.codec, width: videoInfo.width, height: videoInfo.height, frameRate }
      });
    }
    if (formatInfo && durationSeconds !== null) {
      addFinding("technical", {
        check: "container-duration", status: "pass", severity: "info", detector: "ffprobe",
        evidence: { durationSeconds, format: formatInfo.formatName }
      });
    }

    const planFps = plan?.timeline?.frameRate ?? null;
    const planAspect = plan?.timeline?.aspect ?? null;
    const expectedDuration = expectedDurationSeconds ?? (plan && planFps ? (plan.timeline.totalFrames / planFps) : null);

    if (expectedDuration !== null && durationSeconds !== null) {
      const diff = Math.abs(durationSeconds - expectedDuration);
      const pass = diff <= 0.5;
      addFinding("technical", {
        check: "duration", status: pass ? "pass" : "fail", severity: pass ? "info" : "error",
        detector: "ffprobe", expected: expectedDuration, actual: Number(durationSeconds.toFixed(3)), tolerance: 0.5,
        evidence: { durationSeconds, expectedDurationSeconds: expectedDuration },
        recommendation: pass ? null : "Re-render with the planned timeline duration; check for truncated/extended sequences"
      });
    }

    if (planFps && frameRate !== null) {
      const pass = Math.abs(frameRate - planFps) < 0.01;
      addFinding("technical", {
        check: "frame-rate", status: pass ? "pass" : "fail", severity: pass ? "info" : "error",
        detector: "ffprobe", expected: planFps, actual: frameRate, tolerance: 0.01,
        evidence: { frameRate, planFrameRate: planFps },
        recommendation: pass ? null : "Re-render at the EditorialPlan timeline frame rate"
      });
    }

    if (planAspect && videoInfo?.height) {
      const [aw, ah] = String(planAspect).split(":").map(Number);
      const expectedRatio = aw && ah ? aw / ah : null;
      const actualRatio = videoInfo.width / videoInfo.height;
      if (expectedRatio) {
        const pass = Math.abs(actualRatio - expectedRatio) < 0.02;
        addFinding("technical", {
          check: "aspect-ratio", status: pass ? "pass" : "fail", severity: pass ? "info" : "error",
          detector: "ffprobe", expected: planAspect, actual: `${videoInfo.width}:${videoInfo.height}`, tolerance: 0.02,
          evidence: { actualRatio: Number(actualRatio.toFixed(4)), expectedRatio: Number(expectedRatio.toFixed(4)) },
          recommendation: pass ? null : "Re-render at the planned aspect ratio/composition size"
        });
      }
    }

    // Audio presence: required when the plan carries sound cues or audio analysis exists.
    const planExpectsAudio = Boolean(audioAnalysis) || (plan?.shots || []).some(s => (s.soundCues || []).length > 0 || s.musicRelation);
    if (planExpectsAudio && !audioInfo) {
      addFinding("technical", {
        check: "audio-presence", status: "fail", severity: "error", detector: "ffprobe",
        expected: "audio stream present", actual: "no audio stream",
        recommendation: "Re-render with the planned audio mix; check encoder audio mapping"
      });
    } else if (audioInfo) {
      addFinding("technical", {
        check: "audio-presence", status: "pass", severity: "info", detector: "ffprobe",
        evidence: { codec: audioInfo.codec, channels: audioInfo.channels, sampleRate: audioInfo.sampleRate }
      });
    }

    // ---- Delivery-profile compliance via existing validate-production ----
    if (deliveryProfileId) {
      try {
        const vp = await validateProduction({ videoPath: renderAbs, deliveryProfileId, expectedDurationSeconds: expectedDuration ?? durationSeconds ?? 0 });
        const checkMap = [
          ["resolution", "resolution"], ["frameRate", "frame-rate"], ["videoCodec", "video-codec"],
          ["audioCodec", "audio-codec"], ["duration", "duration-profile"], ["loudness", "integrated-loudness"],
          ["truePeak", "true-peak"], ["loudnessRange", "loudness-range"]
        ];
        for (const [vpKey, checkName] of checkMap) {
          const c = vp.checks?.[vpKey];
          if (!c) continue;
          addFinding("technical", {
            check: checkName,
            status: c.passed ? "pass" : "fail",
            severity: c.passed ? "info" : "error",
            detector: "ffmpeg (validate-production)",
            expected: c.expected ?? null, actual: c.measured ?? null,
            evidence: { profile: deliveryProfileId, reason: c.reason || null },
            recommendation: c.passed ? null : `Fix ${checkName} to meet delivery profile ${deliveryProfileId} and re-render`
          });
        }
      } catch (e) {
        addFinding("technical", {
          check: "delivery-profile", status: "fail", severity: "error", detector: "ffmpeg (validate-production)",
          evidence: { error: e.message }, notes: `Delivery profile evaluation failed: ${e.message}`
        });
      }
    } else {
      addUnevaluated("technical", "integrated-loudness", "ffmpeg.ebur128", "No delivery profile supplied (--delivery-profile); loudness/true-peak targets unevaluated");
      addUnevaluated("technical", "codec-compliance", "ffprobe", "No delivery profile supplied; codec/container compliance unevaluated");
    }

    // ---- Black / freeze / silence detectors ----
    try {
      const blackStderr = await runFilterDetect(renderAbs, ["-an", "-vf", "blackdetect=d=0.5:pic_th=0.98:pix_th=0.10"]);
      for (const seg of parseSegments(blackStderr, "black", durationSeconds)) {
        addFinding("technical", {
          check: "black-frames", status: "fail", severity: "error", confidence: 0.95, detector: "ffmpeg.blackdetect",
          timeSeconds: seg.start, frame: frameRate ? Math.round(seg.start * frameRate) : null,
          evidence: { startSeconds: seg.start, endSeconds: seg.end, durationSeconds: seg.duration },
          recommendation: "Remove/replace the black segment; check for missing media or failed transitions"
        });
      }
      if (!parseSegments(blackStderr, "black", durationSeconds).length) {
        addFinding("technical", { check: "black-frames", status: "pass", severity: "info", confidence: 0.95, detector: "ffmpeg.blackdetect", evidence: { segments: 0 } });
      }
    } catch (e) {
      addUnevaluated("technical", "black-frames", "ffmpeg.blackdetect", `Detector failed: ${e.message}`);
    }

    try {
      const freezeStderr = await runFilterDetect(renderAbs, ["-an", "-vf", "freezedetect=n=-60dB:d=1"]);
      const segs = parseSegments(freezeStderr, "freeze", durationSeconds);
      for (const seg of segs) {
        addFinding("technical", {
          check: "frozen-frames", status: "fail", severity: "error", confidence: 0.9, detector: "ffmpeg.freezedetect",
          timeSeconds: seg.start, frame: frameRate ? Math.round(seg.start * frameRate) : null,
          evidence: { startSeconds: seg.start, endSeconds: seg.end, durationSeconds: seg.duration },
          recommendation: "Restore motion in the frozen range or confirm an intentional still frame with the reviewer"
        });
      }
      if (!segs.length) {
        addFinding("technical", { check: "frozen-frames", status: "pass", severity: "info", confidence: 0.9, detector: "ffmpeg.freezedetect", evidence: { segments: 0 } });
      }
    } catch (e) {
      addUnevaluated("technical", "frozen-frames", "ffmpeg.freezedetect", `Detector failed: ${e.message}`);
    }

    if (audioInfo) {
      try {
        const silStderr = await runFilterDetect(renderAbs, ["-vn", "-af", "silencedetect=noise=-50dB:d=1"]);
        const segs = parseSegments(silStderr, "silence", durationSeconds);
        for (const seg of segs) {
          addFinding("technical", {
            check: "audio-silence-gap", status: "warning", severity: "warning", confidence: 0.9, detector: "ffmpeg.silencedetect",
            timeSeconds: seg.start, frame: frameRate ? Math.round(seg.start * frameRate) : null,
            evidence: { startSeconds: seg.start, endSeconds: seg.end, durationSeconds: seg.duration },
            notes: "Silence ≥1s detected; may be intentional (strategic silence) — human review required",
            recommendation: "Confirm the gap is intentional or restore the planned audio bed"
          });
        }
      } catch (e) {
        addUnevaluated("technical", "audio-silence-gap", "ffmpeg.silencedetect", `Detector failed: ${e.message}`);
      }
      try {
        const volStderr = await runFilterDetect(renderAbs, ["-vn", "-af", "volumedetect"]);
        const m = volStderr.match(/max_volume:\s*(-?[\d.]+) dB/);
        if (m) {
          const maxDb = Number(m[1]);
          const clipped = maxDb >= -0.1;
          const near = maxDb >= -1.0;
          if (clipped || near) {
            addFinding("technical", {
              check: "audio-clipping", status: clipped ? "fail" : "warning", severity: clipped ? "error" : "warning", confidence: 0.95, detector: "ffmpeg.volumedetect",
              evidence: { maxVolumeDb: maxDb },
              recommendation: "Reduce gain / re-master to restore true-peak headroom"
            });
          } else {
            addFinding("technical", { check: "audio-clipping", status: "pass", severity: "info", confidence: 0.95, detector: "ffmpeg.volumedetect", evidence: { maxVolumeDb: maxDb } });
          }
        } else {
          addUnevaluated("technical", "audio-clipping", "ffmpeg.volumedetect", "volumedetect output unparseable");
        }
      } catch (e) {
        addUnevaluated("technical", "audio-clipping", "ffmpeg.volumedetect", `Detector failed: ${e.message}`);
      }
    }

    // ---- Visual: sampled flicker heuristic (honest confidence) ----
    try {
      const { stdout, stderr } = await runCommand("ffmpeg", ["-hide_banner", "-nostats", "-i", renderAbs, "-vf", "fps=2,signalstats,metadata=print:key=lavfi.signalstats.YAVG", "-f", "null", "-"], { timeout: 120000 });
      const text = `${stdout}\n${stderr}`;
      const yavgs = [...text.matchAll(/lavfi\.signalstats\.YAVG=([0-9.]+)/g)].map(m => Number(m[1]));
      let spikes = 0;
      for (let i = 1; i < yavgs.length; i++) {
        if (Math.abs(yavgs[i] - yavgs[i - 1]) > 25) spikes++;
      }
      if (spikes > 0) {
        addFinding("visual", {
          check: "luminance-flicker", status: "warning", severity: "warning", confidence: 0.4, detector: "ffmpeg.signalstats",
          evidence: { sampledFrames: yavgs.length, spikes },
          notes: "Heuristic only (2fps sampling); verify visually before acting",
          recommendation: "Review sampled timestamps for unintended flicker/exposure jumps"
        });
      } else {
        addFinding("visual", { check: "luminance-flicker", status: "pass", severity: "info", confidence: 0.4, detector: "ffmpeg.signalstats", evidence: { sampledFrames: yavgs.length, spikes: 0 } });
      }
    } catch (e) {
      addUnevaluated("visual", "luminance-flicker", "ffmpeg.signalstats", `Detector failed: ${e.message}`);
    }
    addUnevaluated("visual", "safe-area-text", "none", "No OCR/text-bbox detector in the installed toolchain; text safe-area compliance cannot be evaluated automatically");
    addUnevaluated("visual", "text-readability", "none", "No OCR/readability measurement available; requires human review");
    addUnevaluated("visual", "composition-quality", "model", "Model-assisted composition assessment not configured; requires human/agent review");

    // ---- Editorial: plan vs render ----
    if (plan) {
      if (durationSeconds !== null && frameRate) {
        try {
          const detected = await detectScenes(renderAbs, { assetId: "render", durationSeconds, frameRate }, {});
          cuts = detected.slice(1).map(s => s.startSeconds);
        } catch (e) {
          addUnevaluated("editorial", "shot-boundaries", "ffmpeg.scdet", `Cut detection failed: ${e.message}`);
        }
      }
      const planShots = plan.shots || [];
      const renderFrames = durationSeconds !== null && frameRate ? Math.floor(durationSeconds * frameRate) : null;

      if (cuts) {
        const expectedBoundaries = planShots
          .map(s => ({ shotId: s.shotId, frame: s.recordRange?.inFrame ?? 0 }))
          .filter(b => b.frame > 0)
          .sort((a, b) => a.frame - b.frame);
        for (const boundary of expectedBoundaries) {
          const expectedSec = boundary.frame / frameRate;
          const nearest = cuts.reduce((best, t) => (Math.abs(t - expectedSec) < Math.abs(best - expectedSec) ? t : best), cuts[0] ?? -999);
          const offsetSec = Math.abs(nearest - expectedSec);
          const pass = offsetSec <= 0.5;
          addFinding("editorial", {
            check: "shot-boundary", status: pass ? "pass" : "fail", severity: pass ? "info" : "error", confidence: 0.85,
            detector: "ffmpeg.scdet+recordRange", shotId: boundary.shotId,
            timeSeconds: Number(expectedSec.toFixed(3)), frame: boundary.frame,
            expected: Number(expectedSec.toFixed(3)), actual: nearest === -999 ? null : Number(nearest.toFixed(3)), tolerance: 0.5,
            evidence: { expectedFrame: boundary.frame, nearestCutSeconds: nearest === -999 ? null : Number(nearest.toFixed(3)), offsetSeconds: Number(offsetSec.toFixed(3)) },
            recommendation: pass ? null : "Re-align the render cut to the planned record boundary (sequence/timing)"
          });
        }
        const expectedSecs = expectedBoundaries.map(b => b.frame / frameRate);
        let extraCuts = 0;
        for (const t of cuts) {
          if (!expectedSecs.some(e => Math.abs(e - t) <= 0.5)) extraCuts++;
        }
        if (extraCuts > 0) {
          addFinding("editorial", {
            check: "unexpected-cuts", status: "warning", severity: "warning", confidence: 0.7, detector: "ffmpeg.scdet",
            evidence: { extraCuts, detectedCuts: cuts.length, plannedBoundaries: expectedBoundaries.length },
            notes: "Detected cuts not matching planned boundaries; may be intentional fast cutting — human review",
            recommendation: "Confirm unplanned cuts against the EditorialPlan or remove them in re-render"
          });
        }
      } else {
        addUnevaluated("editorial", "shot-boundaries", "ffmpeg.scdet", "Cut detection unavailable (no duration/frame-rate facts)");
      }

      // Beat alignment vs AudioAnalysis anchors.
      if (audioAnalysis && cuts && frameRate) {
        for (const shot of planShots) {
          const mr = shot.musicRelation;
          if (!mr?.anchor) continue;
          const expectedFrame = mr.anchor.resolvedFrame;
          const expectedSec = expectedFrame / frameRate;
          const nearest = cuts.length ? cuts.reduce((best, t) => (Math.abs(t - expectedSec) < Math.abs(best - expectedSec) ? t : best), cuts[0]) : null;
          const actualFrame = nearest !== null ? Math.round(nearest * frameRate) : null;
          const offset = actualFrame !== null ? Math.abs(actualFrame - expectedFrame) : null;
          const pass = offset !== null && offset <= (mr.anchor.toleranceFrames ?? 3);
          addFinding("editorial", {
            check: "beat-alignment", status: pass ? "pass" : "fail", severity: pass ? "info" : "error", confidence: 0.85,
            detector: "AudioAnalysis+ffmpeg.scdet", shotId: shot.shotId, frame: expectedFrame,
            expected: expectedFrame, actual: actualFrame, tolerance: mr.anchor.toleranceFrames ?? 3,
            evidence: { analysisId: mr.analysisId, eventType: mr.anchor.eventType, eventIndex: mr.anchor.eventIndex, offsetFrames: offset },
            recommendation: pass ? null : "Re-align the cut to the AudioAnalysis anchor frame"
          });
        }
      } else if (planShots.some(s => s.musicRelation)) {
        addUnevaluated("editorial", "beat-alignment", "AudioAnalysis+ffmpeg.scdet", "Requires AudioAnalysis and detected cuts; not supplied/available");
      }

      // Shot identity via contact sheets when they actually exist on disk.
      if (mediaIndex) {
        const mediaShotById = new Map((mediaIndex.shots || []).map(s => [s.shotId, s]));
        let compared = 0;
        let sheetsMissing = 0;
        for (const shot of planShots) {
          const ms = mediaShotById.get(shot.sourceShotId);
          if (!ms?.contactSheet) { sheetsMissing++; continue; }
          const sheetAbs = isAbsolute(ms.contactSheet) ? ms.contactSheet : join(projectRoot, ms.contactSheet);
          let sheetThumb = null;
          try { await access(sheetAbs); sheetThumb = await grayThumbnail(sheetAbs); } catch { sheetThumb = null; }
          if (!sheetThumb) { sheetsMissing++; continue; }
          const midFrame = Math.round(((shot.recordRange?.inFrame ?? 0) + (shot.recordRange?.outFrame ?? 0)) / 2);
          const midSec = frameRate ? midFrame / frameRate : null;
          const renderThumb = midSec !== null ? await grayThumbnail(renderAbs, midSec) : null;
          const diff = meanAbsDiff(sheetThumb, renderThumb);
          if (diff === null) { sheetsMissing++; continue; }
          compared++;
          const pass = diff <= 12;
          addFinding("editorial", {
            check: "shot-identity", status: pass ? "pass" : "fail", severity: pass ? "info" : "error", confidence: 0.7,
            detector: "ffmpeg.frame-hash", shotId: shot.shotId, frame: midFrame,
            expected: "render frame matches MediaIndex contact sheet", actual: `meanAbsDiff=${diff.toFixed(2)}`, tolerance: 12,
            evidence: { contactSheet: relTo(projectRoot, sheetAbs), meanAbsDiff: Number(diff.toFixed(2)) },
            recommendation: pass ? null : "Render frame does not match the planned source shot; check shot order/source ranges"
          });
        }
        if (compared === 0) {
          addUnevaluated("editorial", "shot-identity", "ffmpeg.frame-hash", `No usable MediaIndex contact sheets on disk (${sheetsMissing} of ${planShots.length} shots); shot identity cannot be verified`);
        }
      }

      // CTA integrity.
      const ctaShots = planShots.filter(s => s.purpose === "cta");
      for (const shot of ctaShots) {
        if (renderFrames !== null && shot.recordRange?.outFrame > renderFrames) {
          addFinding("editorial", {
            check: "cta-integrity", status: "fail", severity: "error", detector: "ffmpeg+recordRange", shotId: shot.shotId,
            frame: shot.recordRange.inFrame,
            evidence: { ctaOutFrame: shot.recordRange.outFrame, renderFrames },
            recommendation: "CTA segment is truncated by the render end; extend render or move CTA earlier"
          });
        }
      }
      if (ctaShots.length === 0 && (plan.genreApplication?.beats || []).some(b => b.purpose === "cta")) {
        addFinding("editorial", {
          check: "cta-integrity", status: "fail", severity: "error", detector: "plan",
          evidence: { structureId: plan.genreApplication.structureId },
          recommendation: "Genre structure requires a CTA beat but the plan has no cta shot"
        });
      }

      // Ending integrity: black in final 0.5s window is a warning (could be fade-out).
      if (durationSeconds !== null && durationSeconds > 1) {
        try {
          const endStderr = await runFilterDetect(renderAbs, ["-ss", String(Math.max(0, durationSeconds - 0.5)), "-an", "-vf", "blackdetect=d=0.4:pic_th=0.98:pix_th=0.10"]);
          if (parseSegments(endStderr, "black").length) {
            addFinding("editorial", {
              check: "ending-integrity", status: "warning", severity: "warning", confidence: 0.7, detector: "ffmpeg.blackdetect",
              timeSeconds: Number(Math.max(0, durationSeconds - 0.5).toFixed(3)),
              notes: "Black frames in final 0.5s; confirm intentional fade-out vs truncated ending",
              recommendation: "Verify the ending is intentional"
            });
          }
        } catch { /* ending check is advisory; failure to run is recorded via absence */ }
      }
    } else {
      addUnevaluated("editorial", "plan-vs-render-comparison", "ffmpeg.scdet+recordRange", "No EditorialPlan supplied (--plan-path); editorial comparison not evaluated");
    }
  }

  const allFindings = [...findings.technical, ...findings.visual, ...findings.editorial];
  const blocking = allFindings.filter(f => f.status === "fail").map(f => f.findingId);
  const advisory = allFindings.filter(f => f.status === "warning").map(f => f.findingId);
  const ffmpegMissing = !avail.ffmpeg || !avail.ffprobe;
  const overallStatus = ffmpegMissing ? "blocked" : blocking.length ? "fail" : advisory.length ? "pass-with-warnings" : "pass";

  const inputs = {
    render: { path: relTo(projectRoot, renderAbs), sha256: renderSha },
    plan: planPath ? await fingerprintFile(projectRoot, abs(planPath)) : null,
    mediaIndex: mediaIndexPath ? await fingerprintFile(projectRoot, abs(mediaIndexPath)) : null,
    audioAnalysis: audioAnalysisPath ? await fingerprintFile(projectRoot, abs(audioAnalysisPath)) : null
  };
  const idPayload = stableStringify({
    renderSha,
    planId: plan?.editorialPlanId ?? null,
    deliveryProfileId: deliveryProfileId ?? null,
    expectedDurationSeconds: expectedDurationSeconds ?? null
  });
  const renderInspectionId = `ri-${createHash("sha256").update(idPayload).digest("hex").slice(0, 16)}`;

  return {
    renderInspectionSchemaVersion: RENDER_INSPECTION_SCHEMA_VERSION,
    renderInspectionId,
    renderRef: { path: relTo(projectRoot, renderAbs), sha256: renderSha },
    inputs,
    deliverable,
    technicalFindings: findings.technical,
    visualFindings: findings.visual,
    editorialFindings: findings.editorial,
    modelObservations: [],
    humanApprovals: [],
    unevaluatedChecks: unevaluated,
    overallStatus,
    blockingFindings: blocking,
    advisoryFindings: advisory,
    execution,
    limitations: [
      "Frame-hash/signalstats checks are technical measurements, not visual understanding or composition judgement.",
      "Safe-area, text readability, typography and narrative-coherence checks are unevaluated (no OCR/model detector configured).",
      "Shot identity is verified only where MediaIndex contact sheets exist on disk; otherwise recorded as unevaluated.",
      "Hash integrity is verified at inspection time only; bytes consumed by later rendering are not guaranteed immutable (TOCTOU)."
    ]
  };
}
