/**
 * Hardware Capability Detection — Phase 7.
 *
 * Detects CPU/memory, GPU devices and runtimes (NVIDIA/AMD/Intel/Apple
 * tooling where present), and FFmpeg encoder/decoder/hwaccel surface.
 * Detection is strictly observational: a listed encoder or a present
 * device does NOT imply a working backend. Verification (actual encode/
 * decode execution tests) lives in registry.mjs and is opt-in.
 *
 * Missing optional tools are reported as unavailable capabilities with
 * reasons — never as errors. All probe runners are injectable for tests.
 *
 * @module scripts/hardware/detect
 */

import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { cpus, totalmem, freemem, platform, arch } from "node:os";

const execFileP = promisify(execFile);

async function defaultRunner(cmd, args) {
  try {
    const { stdout, stderr } = await execFileP(cmd, args, { timeout: 15000 });
    return { available: true, stdout: stdout || "", stderr: stderr || "" };
  } catch (e) {
    return { available: false, stdout: e.stdout || "", stderr: e.stderr || "", error: e.message };
  }
}

/** Parses `ffmpeg -encoders` output into [{name, type, codec}]. */
export function parseFfmpegEncoders(text) {
  const out = [];
  for (const line of String(text || "").split("\n")) {
    const m = line.match(/^\s*([VASD][A-Za-z0-9_.]+)\s+(\S+)\s+(.*)$/);
    if (!m) continue;
    const flags = m[1];
    const name = m[2];
    const codecMatch = m[3].match(/\((?:codec\s+)?([a-z0-9_]+)\)\s*$/);
    out.push({
      name,
      type: flags[0] === "V" ? "video" : flags[0] === "A" ? "audio" : flags[0] === "S" ? "subtitle" : "other",
      codec: codecMatch ? codecMatch[1] : null,
      flags
    });
  }
  return out;
}

/** Parses `ffmpeg -decoders` output into [{name, codec}]. */
export function parseFfmpegDecoders(text) {
  const out = [];
  for (const line of String(text || "").split("\n")) {
    const m = line.match(/^\s*([VASD][A-Za-z0-9_.]+)\s+(\S+)\s+(.*)$/);
    if (!m) continue;
    const codecMatch = m[3].match(/\((?:codec\s+)?([a-z0-9_]+)\)\s*$/);
    out.push({ name: m[2], codec: codecMatch ? codecMatch[1] : null });
  }
  return out;
}

/** Parses `ffmpeg -hwaccels` output into a list of method names. */
export function parseFfmpegHwaccels(text) {
  const lines = String(text || "").split("\n").map(l => l.trim()).filter(Boolean);
  const start = lines.findIndex(l => /hardware acceleration methods/i.test(l));
  if (start === -1) return [];
  const rest = lines.slice(start + 1);
  // Methods are printed space-separated, possibly across lines.
  return rest.join(" ").split(/\s+/).map(s => s.trim()).filter(Boolean);
}

export function detectCpu() {
  const list = cpus();
  return {
    model: list[0]?.model ?? null,
    logicalCores: list.length,
    arch,
    platform: platform()
  };
}

export function detectMemory() {
  return { totalBytes: totalmem(), freeBytes: freemem() };
}

/**
 * Detects GPU devices/runtimes via vendor tools when present. Each probe
 * is independent; absence is reported, never thrown.
 */
export async function detectGpu(runner = defaultRunner) {
  const devices = [];
  const runtimes = { cuda: { available: false, version: null }, rocm: { available: false, version: null }, metal: { available: false, version: null } };

  const nvidia = await runner("nvidia-smi", ["--query-gpu=name,driver_version", "--format=csv,noheader"]);
  if (nvidia.available && nvidia.stdout.trim()) {
    runtimes.cuda.available = true;
    for (const line of nvidia.stdout.trim().split("\n")) {
      const [name, driver] = line.split(",").map(s => s.trim());
      if (name) devices.push({ vendor: "nvidia", model: name, driverVersion: driver || null, source: "nvidia-smi" });
    }
    const nvcc = await runner("nvcc", ["--version"]);
    if (nvcc.available) {
      const m = `${nvcc.stdout}\n${nvcc.stderr}`.match(/release\s+([\d.]+)/);
      runtimes.cuda.version = m ? m[1] : null;
    }
  }

  const rocm = await runner("rocm-smi", ["--showproductname"]);
  if (rocm.available && rocm.stdout.trim()) {
    runtimes.rocm.available = true;
    for (const line of rocm.stdout.trim().split("\n").slice(0, 8)) {
      const m = line.match(/Card Series:\s*(.+)/) || line.match(/GPU\[(\d+)\]\s*:\s*(.+)/);
      if (m) devices.push({ vendor: "amd", model: (m[2] || m[1]).trim(), driverVersion: null, source: "rocm-smi" });
    }
    if (devices.length === 0) devices.push({ vendor: "amd", model: "AMD GPU (rocm-smi present)", driverVersion: null, source: "rocm-smi" });
  }

  if (platform() === "darwin") {
    runtimes.metal.available = true;
    const prof = await runner("system_profiler", ["SPDisplaysDataType"]);
    if (prof.available) {
      const text = prof.stdout;
      const chip = text.match(/Chipset Model:\s*(.+)/)?.[1]?.trim();
      if (chip) devices.push({ vendor: "apple", model: chip, driverVersion: null, source: "system_profiler" });
    }
  }

  const vainfo = await runner("vainfo");
  if (vainfo.available) {
    // VA-API presence is a runtime signal; device identity comes from the
    // render node / driver banner when parseable.
    const driver = `${vainfo.stdout}\n${vainfo.stderr}`.match(/VA-API version:[^\n]*\(([^)]+)\)/)?.[1]?.trim() ?? null;
    if (!devices.some(d => d.vendor === "intel" || d.vendor === "amd")) {
      devices.push({ vendor: "vaapi", model: "VA-API device", driverVersion: driver, source: "vainfo" });
    }
  }

  return { devices, present: devices.length > 0, runtimes };
}

export async function detectFfmpeg(runner = defaultRunner) {
  const versionRun = await runner("ffmpeg", ["-version"]);
  if (!versionRun.available) {
    return { available: false, version: null, encoders: [], decoders: [], hwaccels: [] };
  }
  const version = `${versionRun.stdout}`.match(/ffmpeg version\s+([\d.]+)/)?.[1] ?? null;
  const [enc, dec, hw] = await Promise.all([
    runner("ffmpeg", ["-hide_banner", "-encoders"]),
    runner("ffmpeg", ["-hide_banner", "-decoders"]),
    runner("ffmpeg", ["-hide_banner", "-hwaccels"])
  ]);
  return {
    available: true,
    version,
    encoders: parseFfmpegEncoders(enc.stdout || enc.stderr || ""),
    decoders: parseFfmpegDecoders(dec.stdout || dec.stderr || ""),
    hwaccels: parseFfmpegHwaccels(hw.stdout || hw.stderr || "")
  };
}

/**
 * Full hardware detection snapshot. Purely observational — call
 * verifyCapabilities (registry.mjs) for execution-tested status.
 */
export async function detectHardware(options = {}) {
  const runner = options.runner || defaultRunner;
  const [gpu, ffmpeg] = await Promise.all([detectGpu(runner), detectFfmpeg(runner)]);
  return {
    platform: platform(),
    arch,
    cpu: detectCpu(),
    memory: detectMemory(),
    gpu,
    ffmpeg
  };
}

export { defaultRunner as _defaultRunnerForTests };
