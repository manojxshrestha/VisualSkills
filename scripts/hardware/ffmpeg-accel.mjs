/**
 * Hardware-aware FFmpeg execution — Phase 7.
 *
 * Encodes through the backend selected by registry.selectBackend:
 * verified hardware encoders where the profile permits, CPU software
 * encoders otherwise (with recorded fallback when auto retries after a
 * hardware failure). Writes are atomic (temp sibling + rename); a failed
 * encode never leaves a partial/corrupt output at the destination.
 * Output digests are computed from actual output bytes.
 *
 * GPU/CPU outputs are NOT claimed bit-identical: different encoders and
 * drivers produce different bytes. Artifact IDs in VisualSkills derive
 * from content, so a GPU-produced file simply hashes to its own digest.
 *
 * @module scripts/hardware/ffmpeg-accel
 */

import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { stat, rm } from "node:fs/promises";
import { join, basename } from "node:path";
import { performance } from "node:perf_hooks";
import { runCommand, getFormatInfo } from "../qa/utils/ffmpeg.mjs";
import { HW_ENCODER_CATALOGUE, selectBackend } from "./registry.mjs";
import { streamSha256File, resolveContainedFile } from "../qa/production.mjs";

const execFileP = promisify(execFile);

function encoderArgs(selection) {
  const { encoder, backend } = selection;
  if (backend === "cpu") {
    if (encoder === "libx265") return ["-c:v", "libx265", "-preset", "veryfast", "-pix_fmt", "yuv420p"];
    if (encoder === "libaom-av1") return ["-c:v", "libaom-av1", "-b:v", "0", "-crf", "30", "-pix_fmt", "yuv420p"];
    if (encoder === "libsvtav1") return ["-c:v", "libsvtav1", "-preset", "8", "-pix_fmt", "yuv420p"];
    return ["-c:v", "libx264", "-preset", "veryfast", "-pix_fmt", "yuv420p"];
  }
  const hw = HW_ENCODER_CATALOGUE.find(h => h.name === encoder);
  if (hw?.api === "vaapi") {
    return ["-vaapi_device", "/dev/dri/renderD128", "-vf", "format=nv12,hwupload", "-c:v", encoder];
  }
  if (hw?.api === "nvenc") {
    return ["-c:v", encoder, "-preset", "p4", "-pix_fmt", "yuv420p"];
  }
  return ["-c:v", encoder];
}

async function runEncodeOnce(inputAbs, outputAbs, selection) {
  const args = ["-y", "-hide_banner", "-loglevel", "error", "-i", inputAbs,
    ...encoderArgs(selection), "-c:a", "copy", outputAbs];
  const { exitCode, stderr } = await runCommand("ffmpeg", args, { timeout: 600000 });
  if (exitCode !== 0) {
    throw new Error(`ffmpeg encode failed (exit ${exitCode}): ${String(stderr).slice(-400)}`);
  }
  const st = await stat(outputAbs);
  if (!st.isFile() || st.size === 0) {
    throw new Error("ffmpeg encode produced no output file");
  }
  // Output must be a readable media file (independent probe).
  await getFormatInfo(outputAbs);
}

/**
 * Encodes with hardware-aware backend selection and atomic output.
 * @param {object} options
 * @param {string} options.projectRoot
 * @param {string} options.inputPath - Source media (contained in project root)
 * @param {string} options.outputPath - Destination (contained; written atomically)
 * @param {object} options.registry - Capability registry (buildCapabilityRegistry)
 * @param {string} [options.profile="auto"]
 * @param {string} [options.codec="h264"]
 * @param {string|null} [options.preferredEncoder]
 */
export async function encodeVideo(options) {
  const { projectRoot, inputPath, outputPath, registry, profile = "auto", codec = "h264", preferredEncoder = null } = options;
  if (!projectRoot || !inputPath || !outputPath || !registry) {
    const err = new Error("encodeVideo requires projectRoot, inputPath, outputPath and registry");
    err.code = "INVALID_ARGUMENT";
    throw err;
  }
  const inputAbs = await resolveContainedFile(projectRoot, inputPath);
  const outputAbs = await resolveContainedFile(projectRoot, outputPath).catch(() => join(projectRoot, outputPath));
  // Output containment (lexical + parent realpath when parent exists).
  const { validateContainment } = await import("../cli/utils/paths.mjs");
  validateContainment(projectRoot, outputAbs);

  const selection = selectBackend({ profile, operation: "encode", codec, registry, preferredEncoder });
  // Temp sibling must keep the destination extension (ffmpeg infers the
  // muxer from it); pid disambiguates concurrent encodes.
  const tmpPath = (() => {
    const dir = join(outputAbs, "..");
    const name = basename(outputAbs);
    const dot = name.lastIndexOf(".");
    if (dot > 0) return join(dir, `${name.slice(0, dot)}.tmp-${process.pid}${name.slice(dot)}`);
    return join(dir, `.${name}.tmp-${process.pid}`);
  })();
  const attempts = [];
  const started = performance.now();

  const attempt = async (sel) => {
    try {
      await runEncodeOnce(inputAbs, tmpPath, sel);
      attempts.push({ backend: sel.backend, encoder: sel.encoder, ok: true });
      return true;
    } catch (e) {
      attempts.push({ backend: sel.backend, encoder: sel.encoder, ok: false, error: String(e.message).split("\n")[0] });
      await rm(tmpPath, { force: true });
      return false;
    }
  };

  let used = selection;
  let ok = await attempt(selection);
  if (!ok) {
    if (profile === "gpu") {
      const err = new Error(`GPU encode failed with backend ${selection.encoder}; refusing silent CPU substitution under profile=gpu`, { cause: attempts[attempts.length - 1]?.error });
      err.code = "GPU_ENCODE_FAILED";
      throw err;
    }
    if (selection.backend !== "cpu") {
      // Auto fallback: retry once on CPU, record the fallback explicitly.
      const cpuSel = selectBackend({ profile: "cpu", operation: "encode", codec, registry });
      ok = await attempt(cpuSel);
      if (ok) used = { ...cpuSel, fallback: `cpu (${cpuSel.encoder}): hardware backend ${selection.encoder} failed`, reason: cpuSel.reason };
    }
  }
  if (!ok) {
    const err = new Error(`Encode failed via ${attempts.map(a => `${a.encoder}:${a.ok ? "ok" : "failed"}`).join(", ")}`);
    err.code = "ENCODE_FAILED";
    err.attempts = attempts;
    throw err;
  }

  const { rename } = await import("node:fs/promises");
  await rename(tmpPath, outputAbs);
  const elapsedMs = Math.round(performance.now() - started);
  const outputSha256 = await streamSha256File(outputAbs);
  const st = await stat(outputAbs);
  return {
    backend: used.backend,
    encoder: used.encoder,
    profile,
    verified: used.verified,
    fallback: used.fallback ?? null,
    reason: used.reason,
    attempts,
    elapsedMs,
    outputSha256,
    outputBytes: st.size,
    bitIdenticalToCpu: used.backend === "cpu" ? null : false
  };
}

/**
 * Benchmarks encode (and optionally decode) of identical input across
 * backends. Measurements are wall-clock elapsed times — reported, never
 * used as deterministic artifact identity. Temp outputs are removed.
 */
export async function benchmarkEncode(options) {
  const { projectRoot, inputPath, registry, profile = "auto", codec = "h264" } = options;
  const inputAbs = await resolveContainedFile(projectRoot, inputPath);
  const info = await getFormatInfo(inputAbs);
  const inputDuration = info.duration;
  const benchmarks = [];

  const runOne = async (label, selection) => {
    const tmpOut = join(projectRoot, `.bench-${label}.mp4`);
    const started = performance.now();
    try {
      const args = ["-y", "-hide_banner", "-loglevel", "error", "-i", inputAbs, ...encoderArgs(selection), "-c:a", "copy", tmpOut];
      const { exitCode } = await runCommand("ffmpeg", args, { timeout: 600000 });
      const elapsedMs = performance.now() - started;
      if (exitCode !== 0) return { backend: label, encoder: selection.encoder, ok: false, error: "encode failed" };
      const st = await stat(tmpOut);
      const sha = await streamSha256File(tmpOut);
      return {
        backend: label,
        encoder: selection.encoder,
        ok: true,
        elapsedMs: Math.round(elapsedMs),
        throughputX: inputDuration && elapsedMs > 0 ? Number((inputDuration / (elapsedMs / 1000)).toFixed(3)) : null,
        outputBytes: st.size,
        outputSha256: sha
      };
    } catch (e) {
      return { backend: label, encoder: selection.encoder, ok: false, error: String(e.message).split("\n")[0] };
    } finally {
      await rm(tmpOut, { force: true });
    }
  };

  const cpuSel = selectBackend({ profile: "cpu", operation: "encode", codec, registry });
  benchmarks.push(await runOne("cpu", cpuSel));

  if (profile !== "cpu") {
    try {
      const gpuSel = selectBackend({ profile: "gpu", operation: "encode", codec, registry });
      benchmarks.push(await runOne("gpu", gpuSel));
    } catch (e) {
      if (profile === "gpu") throw e;
      benchmarks.push({ backend: "gpu", encoder: null, ok: false, error: e.message });
    }
  }

  const inputSha256 = await streamSha256File(inputAbs);
  return {
    input: { path: basename(inputPath), sha256: inputSha256, durationSeconds: inputDuration },
    codec,
    profile,
    benchmarks
  };
}
