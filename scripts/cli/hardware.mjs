/**
 * Hardware CLI — Phase 7.
 *
 * - hardware detect     Capability registry snapshot (no execution tests)
 * - hardware verify     Registry after execution-tested verification
 * - hardware profile    Resolve effective execution profile + backend
 *                       selection for an operation (gpu fails clearly
 *                       when no verified backend exists)
 * - hardware benchmark  Measure encode/decode on identical input
 *                       (cpu always; gpu only when verified)
 *
 * Detection/verification/profile are read-only queries (no manifest
 * registration). Benchmarks write only temporary files, removed after.
 *
 * @module scripts/cli/hardware
 */

import { basename } from "node:path";
import { readJSON, resolveProjectRoot, resolveConfigPath } from "./utils/paths.mjs";
import { ERROR_CODES, createError } from "./utils/errors.mjs";
import { loadVisualSkillsConfig } from "../audio/config.mjs";
import { detectHardware } from "../hardware/detect.mjs";
import { buildCapabilityRegistry, verifyCapabilities, selectBackend, resolveExecutionProfile } from "../hardware/registry.mjs";
import { benchmarkEncode } from "../hardware/ffmpeg-accel.mjs";

function parseFlags(args, definitions) {
  const flags = {};
  let i = 0;
  while (i < args.length) {
    const arg = args[i];
    if (arg === "--help" || arg === "-h") { flags.help = true; i++; continue; }
    const def = definitions.find(d => arg === d.flag || arg.startsWith(`${d.flag}=`));
    if (!def) {
      if (arg.startsWith("--") && def === undefined && !definitions.some(d => arg.startsWith(d.flag))) {
        throw createError(ERROR_CODES.UNKNOWN_FLAG, `Unknown flag: ${arg}`);
      }
      throw createError(ERROR_CODES.INVALID_ARGUMENT, `Unexpected positional argument: ${arg}`);
    }
    const value = arg.includes("=") ? arg.split("=")[1] : args[i + 1];
    if (!value || value.startsWith("-")) {
      throw createError(ERROR_CODES.MISSING_REQUIRED, `${def.flag} requires a value`);
    }
    flags[def.key] = value;
    i += arg.includes("=") ? 1 : 2;
  }
  return flags;
}

const V = (flag, key) => ({ flag, key });

async function loadConfigForHardware(globalFlags) {
  const projectRoot = resolveProjectRoot(globalFlags.projectRoot, {});
  try {
    return loadVisualSkillsConfig(projectRoot);
  } catch {
    // Hardware queries must work without a project config (CPU-only hosts
    // with no consumer project yet): fall back to a minimal shape.
    return { projectRoot, executionProfile: null };
  }
}

export async function handleHardwareDetect(globalFlags, subcommandArgs) {
  const flags = parseFlags(subcommandArgs, []);
  if (flags.help) return { help: "hardware detect" };
  const detection = await detectHardware();
  return { success: true, action: "hardware detect", ...buildCapabilityRegistry(detection) };
}

export async function handleHardwareVerify(globalFlags, subcommandArgs) {
  const flags = parseFlags(subcommandArgs, []);
  if (flags.help) return { help: "hardware verify" };
  const detection = await detectHardware();
  const verification = await verifyCapabilities(detection);
  return { success: true, action: "hardware verify", ...buildCapabilityRegistry(detection, verification) };
}

export async function handleHardwareProfile(globalFlags, subcommandArgs) {
  const flags = parseFlags(subcommandArgs, [
    V("--profile", "profile"), V("--operation", "operation"), V("--codec", "codec"), V("--encoder", "encoder")
  ]);
  if (flags.help) return { help: "hardware profile" };
  const config = await loadConfigForHardware(globalFlags);
  const { profile, source } = resolveExecutionProfile({ cliProfile: flags.profile ?? null, configProfile: config.executionProfile ?? null });
  const operation = flags.operation ?? "encode";
  const codec = flags.codec ?? "h264";
  const detection = await detectHardware();
  const verification = await verifyCapabilities(detection);
  const registry = buildCapabilityRegistry(detection, verification);
  let selection;
  try {
    selection = selectBackend({ profile, operation, codec, registry, preferredEncoder: flags.encoder ?? null });
  } catch (e) {
    if (e.code === "GPU_UNAVAILABLE") {
      throw createError(ERROR_CODES.INVALID_ARGUMENT, e.message, e.details);
    }
    throw e;
  }
  return {
    success: true,
    action: "hardware profile",
    profile,
    profileSource: source,
    operation,
    codec,
    selection
  };
}

export async function handleHardwareBenchmark(globalFlags, subcommandArgs) {
  const flags = parseFlags(subcommandArgs, [
    V("--input", "input"), V("--profile", "profile"), V("--codec", "codec")
  ]);
  if (flags.help) return { help: "hardware benchmark" };
  if (!flags.input) throw createError(ERROR_CODES.MISSING_REQUIRED, "--input is required");
  const config = await loadConfigForHardware(globalFlags);
  const projectRoot = config.projectRoot;
  const { profile, source } = resolveExecutionProfile({ cliProfile: flags.profile ?? null, configProfile: config.executionProfile ?? null });
  const detection = await detectHardware();
  const verification = await verifyCapabilities(detection);
  const registry = buildCapabilityRegistry(detection, verification);
  let result;
  try {
    result = await benchmarkEncode({ projectRoot, inputPath: flags.input, registry, profile, codec: flags.codec ?? "h264" });
  } catch (e) {
    if (e.code === "GPU_UNAVAILABLE") {
      throw createError(ERROR_CODES.INVALID_ARGUMENT, e.message, e.details);
    }
    if (e.kind === "missing" || e.code === "ENOENT") {
      throw createError(ERROR_CODES.ARTIFACT_NOT_FOUND, `Benchmark input not found: ${flags.input}`);
    }
    if (e.kind === "escape") {
      throw createError(ERROR_CODES.INVALID_ARGUMENT, `Benchmark input escapes the production root: ${flags.input}`);
    }
    throw e;
  }
  return {
    success: true,
    action: "hardware benchmark",
    profile,
    profileSource: source,
    encoderVerified: Object.entries(verification).filter(([, v]) => v.verified).map(([k]) => k),
    ...result,
    inputName: basename(flags.input)
  };
}
