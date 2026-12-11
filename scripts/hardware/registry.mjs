/**
 * Hardware Capability Registry & Execution Selection — Phase 7.
 *
 * Builds a structured capability registry from detection snapshots
 * (detect.mjs) with explicit availability vs verification states:
 *   unavailable -> detected (listed/seen) -> supported (device present)
 *   -> verified (actual execution test passed)
 * A name appearing in `ffmpeg -encoders` output is never, by itself,
 * treated as a usable backend.
 *
 * Execution profiles (auto/cpu/gpu) select backends per operation:
 * - cpu:  always software; fully functional without any GPU tooling.
 * - gpu:  requires a *verified* backend for the requested operation;
 *         fails clearly (GPU_UNAVAILABLE) otherwise — never pretends.
 * - auto: verified hardware backend where present, else CPU fallback,
 *         with the choice and reason recorded.
 *
 * Remotion/Chromium rendering is a separate capability and is never
 * reported as GPU-accelerated by this layer.
 *
 * @module scripts/hardware/registry
 */

import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { stat } from "node:fs/promises";
import { detectHardware } from "./detect.mjs";

const execFileP = promisify(execFile);

export const CAPABILITY_REGISTRY_SCHEMA_VERSION = "1.0";
export const VALID_EXECUTION_PROFILES = ["auto", "cpu", "gpu"];

/** Hardware encoder catalogue: name -> {api, vendor, codec}. */
export const HW_ENCODER_CATALOGUE = [
  { name: "h264_nvenc", api: "nvenc", vendor: "nvidia", codec: "h264" },
  { name: "hevc_nvenc", api: "nvenc", vendor: "nvidia", codec: "hevc" },
  { name: "av1_nvenc", api: "nvenc", vendor: "nvidia", codec: "av1" },
  { name: "h264_vaapi", api: "vaapi", vendor: "multi", codec: "h264" },
  { name: "hevc_vaapi", api: "vaapi", vendor: "multi", codec: "hevc" },
  { name: "av1_vaapi", api: "vaapi", vendor: "multi", codec: "av1" },
  { name: "h264_qsv", api: "qsv", vendor: "intel", codec: "h264" },
  { name: "hevc_qsv", api: "qsv", vendor: "intel", codec: "hevc" },
  { name: "av1_qsv", api: "qsv", vendor: "intel", codec: "av1" },
  { name: "h264_videotoolbox", api: "videotoolbox", vendor: "apple", codec: "h264" },
  { name: "hevc_videotoolbox", api: "videotoolbox", vendor: "apple", codec: "hevc" },
  { name: "h264_amf", api: "amf", vendor: "amd", codec: "h264" },
  { name: "hevc_amf", api: "amf", vendor: "amd", codec: "hevc" }
];

const CPU_ENCODERS = {
  h264: ["libx264"],
  hevc: ["libx265"],
  av1: ["libsvtav1", "libaom-av1"]
};

function gpuUnavailable(message, details = {}) {
  const err = new Error(message);
  err.code = "GPU_UNAVAILABLE";
  err.details = details;
  return err;
}

function deviceMatchesVendor(gpu, vendor) {
  if (!gpu?.devices?.length) return false;
  if (vendor === "multi") return gpu.devices.length > 0;
  if (vendor === "intel") return gpu.devices.some(d => d.vendor === "intel" || d.vendor === "vaapi");
  return gpu.devices.some(d => d.vendor === vendor);
}

/**
 * Builds the capability registry from a detection snapshot.
 * @param {object} detection - detectHardware() output
 * @param {object} [verification] - {encoderName: {verified, detail}} + {decodeMethod: {...}}
 */
export function buildCapabilityRegistry(detection, verification = {}) {
  const encodersPresent = new Set((detection.ffmpeg?.encoders || []).map(e => e.name));
  const capabilities = [];

  for (const [codec, names] of Object.entries(CPU_ENCODERS)) {
    for (const name of names) {
      const listed = encodersPresent.has(name);
      const ver = verification[name];
      capabilities.push({
        id: `encoding:${name}`,
        category: "video-encoding",
        backend: "cpu",
        codec,
        hardwareRequirement: "none (software encoder)",
        detectionMethod: "ffmpeg -encoders",
        status: listed ? "supported" : "unavailable",
        verificationStatus: ver ? (ver.verified ? "verified" : "failed") : "not-run",
        supportedOperations: ["encode"],
        limitations: [],
        cpuFallback: true,
        versions: { ffmpeg: detection.ffmpeg?.version ?? null },
        detail: ver?.detail ?? (listed ? null : "encoder not listed by ffmpeg -encoders")
      });
    }
  }

  for (const hw of HW_ENCODER_CATALOGUE) {
    const listed = encodersPresent.has(hw.name);
    const deviceOk = deviceMatchesVendor(detection.gpu, hw.vendor);
    const ver = verification[hw.name];
    let status = "unavailable";
    let detail = "encoder not listed by ffmpeg -encoders";
    if (listed && deviceOk) {
      status = "supported";
      detail = "listed by ffmpeg and matching GPU device detected; execution not yet verified";
    } else if (listed) {
      status = "detected";
      detail = "listed by ffmpeg but no matching GPU device detected; treated as unavailable for execution";
    }
    if (ver) {
      status = ver.verified ? "verified" : "supported";
      detail = ver.detail;
    }
    capabilities.push({
      id: `encoding:${hw.name}`,
      category: "video-encoding",
      backend: hw.api,
      encoder: hw.name,
      codec: hw.codec,
      vendor: hw.vendor,
      hardwareRequirement: `${hw.vendor} GPU with ${hw.api} driver/runtime`,
      detectionMethod: "ffmpeg -encoders + GPU device detection",
      status,
      verificationStatus: ver ? (ver.verified ? "verified" : "failed") : "not-run",
      supportedOperations: ["encode"],
      limitations: ["Output bytes may differ from CPU encoding; hashes are computed from actual output, never assumed identical"],
      cpuFallback: true,
      versions: { ffmpeg: detection.ffmpeg?.version ?? null },
      detail
    });
  }

  for (const method of detection.ffmpeg?.hwaccels || []) {
    const ver = verification[`decode:${method}`];
    capabilities.push({
      id: `decoding:${method}`,
      category: "video-decoding",
      backend: method,
      hardwareRequirement: "GPU device usable through ffmpeg hwaccel",
      detectionMethod: "ffmpeg -hwaccels",
      status: ver?.verified ? "verified" : "detected",
      verificationStatus: ver ? (ver.verified ? "verified" : "failed") : "not-run",
      supportedOperations: ["decode"],
      limitations: ["An hwaccel method listed by ffmpeg may have no usable device (e.g. vdpau without /dev/dri)"],
      cpuFallback: true,
      versions: { ffmpeg: detection.ffmpeg?.version ?? null },
      detail: ver?.detail ?? "listed by ffmpeg -hwaccels; device usability not yet verified"
    });
  }

  for (const [runtime, label, requirement] of [
    ["cuda", "CUDA", "NVIDIA GPU + CUDA toolkit/driver"],
    ["rocm", "ROCm", "AMD GPU + ROCm runtime"],
    ["metal", "Metal", "Apple silicon via Metal/VideoToolbox"]
  ]) {
    const rt = detection.gpu?.runtimes?.[runtime] || { available: false, version: null };
    capabilities.push({
      id: `gpu-compute:${runtime}`,
      category: "gpu-compute",
      backend: runtime,
      hardwareRequirement: requirement,
      detectionMethod: runtime === "cuda" ? "nvidia-smi/nvcc" : runtime === "rocm" ? "rocm-smi" : "platform (darwin)",
      status: rt.available ? "detected" : "unavailable",
      verificationStatus: "not-run",
      supportedOperations: ["compute"],
      limitations: ["Runtime presence does not by itself provide an ffmpeg or Remotion backend; compute is not used by VisualSkills pipelines"],
      cpuFallback: true,
      versions: { [runtime]: rt.version ?? null },
      detail: rt.available ? `${label} runtime/tooling detected` : `${label} tooling not found`
    });
  }

  capabilities.push({
    id: "rendering:remotion-browser",
    category: "rendering",
    backend: "chromium",
    hardwareRequirement: "none (CPU/software rendering unless the host exposes a GPU to Chromium)",
    detectionMethod: "architecture statement (no execution test)",
    status: "supported",
    verificationStatus: "not-run",
    supportedOperations: ["render"],
    limitations: [
      "VisualSkills does not GPU-accelerate Remotion composition rendering; --gl/--webgpu require a host GPU exposed to Chromium and are not enabled by this layer",
      "FFmpeg encode acceleration (separate capability) must never be reported as Remotion render acceleration"
    ],
    cpuFallback: true,
    versions: {},
    detail: "Remotion compositions render via Chromium on CPU by default; hardware encoding is a separate downstream ffmpeg stage"
  });

  capabilities.push({
    id: "processing:ffmpeg-filters",
    category: "frame-processing",
    backend: "cpu",
    hardwareRequirement: "none",
    detectionMethod: "ffmpeg availability",
    status: detection.ffmpeg?.available ? "supported" : "unavailable",
    verificationStatus: "not-run",
    supportedOperations: ["filter", "frame-extract", "analyze"],
    limitations: [],
    cpuFallback: true,
    versions: { ffmpeg: detection.ffmpeg?.version ?? null },
    detail: detection.ffmpeg?.available ? "ffmpeg filters available on CPU" : "ffmpeg not found"
  });

  return {
    schemaVersion: CAPABILITY_REGISTRY_SCHEMA_VERSION,
    platform: detection.platform,
    arch: detection.arch,
    cpu: detection.cpu,
    memory: detection.memory,
    gpuDevices: detection.gpu?.devices || [],
    ffmpeg: {
      available: detection.ffmpeg?.available || false,
      version: detection.ffmpeg?.version ?? null,
      hwaccels: detection.ffmpeg?.hwaccels || []
    },
    capabilities
  };
}

/**
 * Runs actual execution tests for candidate hardware encoders/decoders.
 * Tiny lavfi encodes/decodes only. Returns a verification map consumed by
 * buildCapabilityRegistry. Never throws for missing hardware.
 */
export async function verifyCapabilities(detection, options = {}) {
  const results = {};
  if (!detection.ffmpeg?.available) return results;
  const listed = new Set((detection.ffmpeg.encoders || []).map(e => e.name));
  const { mkdtemp, rm, stat } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const dir = await mkdtemp(join(tmpdir(), "vs-hwverify-"));
  try {
    const candidates = HW_ENCODER_CATALOGUE.filter(h => listed.has(h.name) && deviceMatchesVendor(detection.gpu, h.vendor));
    for (const hw of candidates) {
      const out = join(dir, `${hw.name}.mp4`);
      const args = ["-y", "-hide_banner", "-loglevel", "error",
        "-f", "lavfi", "-i", "testsrc=duration=0.5:size=320x240:rate=15"];
      if (hw.api === "vaapi") args.push("-vaapi_device", "/dev/dri/renderD128", "-vf", "format=nv12,hwupload");
      args.push("-c:v", hw.name, "-frames:v", "8", out);
      try {
        await execFileP("ffmpeg", args, { timeout: 30000 });
        const st = await stat(out);
        results[hw.name] = st.size > 0
          ? { verified: true, detail: `tiny encode succeeded (${st.size} bytes)` }
          : { verified: false, detail: "encode produced empty output" };
      } catch (e) {
        results[hw.name] = { verified: false, detail: `encode failed: ${String(e.message).split("\n")[0]}` };
      }
    }
    // CPU control encode.
    if (listed.has("libx264")) {
      const out = join(dir, "libx264.mp4");
      try {
        await execFileP("ffmpeg", ["-y", "-hide_banner", "-loglevel", "error",
          "-f", "lavfi", "-i", "testsrc=duration=0.5:size=320x240:rate=15",
          "-c:v", "libx264", "-preset", "veryfast", "-pix_fmt", "yuv420p", "-frames:v", "8", out], { timeout: 30000 });
        const st = await stat(out);
        results.libx264 = st.size > 0 ? { verified: true, detail: `tiny encode succeeded (${st.size} bytes)` } : { verified: false, detail: "encode produced empty output" };
      } catch (e) {
        results.libx264 = { verified: false, detail: `encode failed: ${String(e.message).split("\n")[0]}` };
      }
    }
    // Decode verification for listed hwaccel methods using the CPU sample.
    const sample = join(dir, "libx264.mp4");
    for (const method of detection.ffmpeg.hwaccels || []) {
      try {
        await execFileP("ffmpeg", ["-y", "-hide_banner", "-loglevel", "error",
          "-hwaccel", method, "-i", sample, "-frames:v", "5", "-f", "null", "-"], { timeout: 30000 });
        results[`decode:${method}`] = { verified: true, detail: `decode with -hwaccel ${method} succeeded` };
      } catch (e) {
        results[`decode:${method}`] = { verified: false, detail: `decode failed: ${String(e.message).split("\n")[0]}` };
      }
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
  return results;
}

/** Resolves profile precedence: CLI flag > config value > auto. */
export function resolveExecutionProfile({ cliProfile = null, configProfile = null } = {}) {
  const chosen = cliProfile ?? configProfile ?? "auto";
  if (!VALID_EXECUTION_PROFILES.includes(chosen)) {
    throw gpuUnavailable(`Invalid execution profile "${chosen}". Valid: ${VALID_EXECUTION_PROFILES.join(", ")}`, { profile: chosen });
  }
  return {
    profile: chosen,
    source: cliProfile ? "cli flag" : configProfile ? "config executionProfile" : "default (auto)"
  };
}

/**
 * Selects a backend for an operation from a capability registry.
 * Deterministic given the same registry. Pure — unit-testable with
 * injected registries (no hardware required).
 */
export function selectBackend({ profile = "auto", operation = "encode", codec = "h264", registry, preferredEncoder = null }) {
  if (!VALID_EXECUTION_PROFILES.includes(profile)) {
    throw gpuUnavailable(`Invalid execution profile "${profile}". Valid: ${VALID_EXECUTION_PROFILES.join(", ")}`, { profile });
  }
  if (!registry || !Array.isArray(registry.capabilities)) {
    throw gpuUnavailable("Capability registry unavailable; cannot select a hardware-aware backend");
  }
  const caps = registry.capabilities;
  const cpuEncoderFor = (c) => (CPU_ENCODERS[c] || []).find(n => caps.some(cap => cap.id === `encoding:${n}` && cap.status !== "unavailable")) || null;

  if (operation === "encode") {
    const hwCaps = caps.filter(c => HW_ENCODER_CATALOGUE.some(h => h.name === c.backend || c.id === `encoding:${h.name}`) && c.codec === codec);
    const verifiedHw = hwCaps.filter(c => c.status === "verified");
    if (profile === "cpu") {
      const enc = cpuEncoderFor(codec);
      if (!enc) throw gpuUnavailable(`No CPU encoder available for codec ${codec}`, { codec });
      return { profile, operation, codec, backend: "cpu", encoder: enc, hwaccel: null, verified: true, fallback: null, reason: `profile=cpu forces software encoder ${enc}` };
    }
    if (preferredEncoder) {
      const pref = hwCaps.find(c => c.encoder === preferredEncoder || c.id === `encoding:${preferredEncoder}`);
      if (!pref || pref.status !== "verified") {
        throw gpuUnavailable(`Requested encoder "${preferredEncoder}" is not a verified hardware backend for ${codec}; refusing to pretend GPU execution`, { preferredEncoder, codec });
      }
      return { profile, operation, codec, backend: pref.backend, encoder: pref.encoder, hwaccel: null, verified: true, fallback: null, reason: `preferred verified hardware encoder ${preferredEncoder}` };
    }
    if (verifiedHw.length) {
      const chosen = verifiedHw[0];
      return { profile, operation, codec, backend: chosen.backend, encoder: chosen.encoder, hwaccel: null, verified: true, fallback: null, reason: `auto selected verified hardware encoder ${chosen.encoder}` };
    }
    if (profile === "gpu") {
      throw gpuUnavailable(`No verified hardware encoder for codec ${codec} on this host; GPU profile cannot be satisfied`, { codec, operation });
    }
    const enc = cpuEncoderFor(codec);
    if (!enc) throw gpuUnavailable(`No encoder available for codec ${codec}`, { codec });
    return { profile, operation, codec, backend: "cpu", encoder: enc, hwaccel: null, verified: true, fallback: `cpu (${enc}): no verified hardware encoder for ${codec}`, reason: "auto fallback — no verified GPU backend" };
  }

  if (operation === "decode") {
    const decodeCaps = caps.filter(c => c.category === "video-decoding");
    const verified = decodeCaps.find(c => c.status === "verified");
    if (profile === "cpu") {
      return { profile, operation, codec, backend: "cpu", encoder: null, hwaccel: null, verified: true, fallback: null, reason: "profile=cpu forces software decoding" };
    }
    if (verified) {
      return { profile, operation, codec, backend: verified.backend, encoder: null, hwaccel: verified.backend, verified: true, fallback: null, reason: `auto selected verified hwaccel ${verified.backend}` };
    }
    if (profile === "gpu") {
      throw gpuUnavailable("No verified hardware decoder (hwaccel) on this host; GPU profile cannot be satisfied", { operation });
    }
    return { profile, operation, codec, backend: "cpu", encoder: null, hwaccel: null, verified: true, fallback: "cpu (software decoding): no verified hwaccel", reason: "auto fallback — no verified hardware decoder" };
  }

  throw gpuUnavailable(`Unsupported operation for backend selection: ${operation}`, { operation });
}

export async function detectAndBuildRegistry(options = {}) {
  const detection = await detectHardware(options);
  const verification = options.verify ? await verifyCapabilities(detection, options) : {};
  return buildCapabilityRegistry(detection, verification);
}
