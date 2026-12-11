/**
 * QA CLI — unified production QA (`qa run`).
 *
 * Loads the actual production artefacts (plan, MediaIndex, AudioAnalysis,
 * and when supplied IntakeBrief/ClaimsRegister), recomputes readiness from
 * evidence via scripts/qa/production.mjs, writes an optional deterministic
 * report file, and returns the report. Exit-code policy lives in the CLI
 * dispatcher: blocked readiness exits 1 (the evaluation completed; the
 * production did not pass), ready/ready-with-warnings exits 0.
 *
 * @module scripts/cli/qa
 */

import { resolve, join, isAbsolute } from "node:path";
import { readJSON, writeJSON, resolveProjectRoot, resolveConfigPath, resolveManifestPath } from "./utils/paths.mjs";
import { ERROR_CODES, createError } from "./utils/errors.mjs";
import { runProductionQA, verifyReportFreshness } from "../qa/production.mjs";

function parseQaRunFlags(args) {
  const flags = {};
  let i = 0;
  const takeValue = (flag) => {
    const arg = args[i];
    const value = arg.includes("=") ? arg.split("=")[1] : args[i + 1];
    if (!value || value.startsWith("-")) {
      throw createError(ERROR_CODES.MISSING_REQUIRED, `${flag} requires a value`);
    }
    return value;
  };
  while (i < args.length) {
    const arg = args[i];
    if (arg.startsWith("--plan-path")) {
      flags.planPath = takeValue("--plan-path");
      i += arg.includes("=") ? 1 : 2;
    } else if (arg.startsWith("--media-index")) {
      flags.mediaIndex = takeValue("--media-index");
      i += arg.includes("=") ? 1 : 2;
    } else if (arg.startsWith("--audio-analysis")) {
      flags.audioAnalysis = takeValue("--audio-analysis");
      i += arg.includes("=") ? 1 : 2;
    } else if (arg.startsWith("--brief")) {
      flags.brief = takeValue("--brief");
      i += arg.includes("=") ? 1 : 2;
    } else if (arg.startsWith("--claims")) {
      flags.claims = takeValue("--claims");
      i += arg.includes("=") ? 1 : 2;
    } else if (arg.startsWith("--output")) {
      flags.output = takeValue("--output");
      i += arg.includes("=") ? 1 : 2;
    } else if (arg === "--help" || arg === "-h") {
      flags.help = true;
      i++;
    } else if (arg.startsWith("--")) {
      throw createError(ERROR_CODES.UNKNOWN_FLAG, `Unknown flag: ${arg}`);
    } else {
      throw createError(ERROR_CODES.INVALID_ARGUMENT, `Unexpected positional argument: ${arg}`);
    }
  }
  return flags;
}

export async function handleQaRun(globalFlags, subcommandArgs) {
  const flags = parseQaRunFlags(subcommandArgs);

  if (flags.help) {
    return { help: "qa run" };
  }

  for (const [key, label] of [["planPath", "--plan-path"], ["mediaIndex", "--media-index"], ["audioAnalysis", "--audio-analysis"]]) {
    if (!flags[key]) {
      throw createError(ERROR_CODES.MISSING_REQUIRED, `${label} is required (see: qa run --help)`);
    }
  }

  const config = await readJSON(resolveConfigPath(globalFlags.config, resolveProjectRoot(globalFlags.projectRoot, {})));
  const projectRoot = resolveProjectRoot(globalFlags.projectRoot, config);
  const toAbs = (p) => isAbsolute(p) ? resolve(p) : join(projectRoot, p);

  const planPath = toAbs(flags.planPath);
  const mediaIndexPath = toAbs(flags.mediaIndex);
  const audioAnalysisPath = toAbs(flags.audioAnalysis);
  const briefPath = flags.brief ? toAbs(flags.brief) : undefined;
  const claimsPath = flags.claims ? toAbs(flags.claims) : undefined;
  const manifestPath = resolveManifestPath(globalFlags.manifest, projectRoot);

  const { validateContainment } = await import("./utils/paths.mjs");
  validateContainment(projectRoot, planPath);
  validateContainment(projectRoot, mediaIndexPath);
  validateContainment(projectRoot, audioAnalysisPath);
  if (briefPath) validateContainment(projectRoot, briefPath);
  if (claimsPath) validateContainment(projectRoot, claimsPath);

  const report = await runProductionQA({
    projectRoot,
    planPath,
    mediaIndexPath,
    audioAnalysisPath,
    briefPath,
    claimsPath,
    manifestPath
  });

  if (flags.output) {
    const outputPath = toAbs(flags.output);
    validateContainment(projectRoot, outputPath);
    await writeJSON(outputPath, report, { dryRun: globalFlags.dryRun === true });
  }

  return report;
}

function parseQaFreshnessFlags(args) {
  const flags = {};
  let i = 0;
  while (i < args.length) {
    const arg = args[i];
    const take = (flag) => {
      const value = arg.includes("=") ? arg.split("=")[1] : args[i + 1];
      if (!value || value.startsWith("-")) {
        throw createError(ERROR_CODES.MISSING_REQUIRED, `${flag} requires a value`);
      }
      return value;
    };
    if (arg.startsWith("--report")) { flags.report = take("--report"); i += arg.includes("=") ? 1 : 2; }
    else if (arg.startsWith("--plan-path")) { flags.planPath = take("--plan-path"); i += arg.includes("=") ? 1 : 2; }
    else if (arg.startsWith("--media-index")) { flags.mediaIndex = take("--media-index"); i += arg.includes("=") ? 1 : 2; }
    else if (arg.startsWith("--audio-analysis")) { flags.audioAnalysis = take("--audio-analysis"); i += arg.includes("=") ? 1 : 2; }
    else if (arg.startsWith("--brief")) { flags.brief = take("--brief"); i += arg.includes("=") ? 1 : 2; }
    else if (arg.startsWith("--claims")) { flags.claims = take("--claims"); i += arg.includes("=") ? 1 : 2; }
    else if (arg === "--help" || arg === "-h") { flags.help = true; i++; }
    else if (arg.startsWith("--")) { throw createError(ERROR_CODES.UNKNOWN_FLAG, `Unknown flag: ${arg}`); }
    else { throw createError(ERROR_CODES.INVALID_ARGUMENT, `Unexpected positional argument: ${arg}`); }
  }
  return flags;
}

/**
 * `qa freshness` — verifies a previously generated QA report against the
 * current input artefacts. Exit 1 when stale (see dispatcher). Paths not
 * overridden are taken from the report's own recorded relative paths.
 */
export async function handleQaFreshness(globalFlags, subcommandArgs) {
  const flags = parseQaFreshnessFlags(subcommandArgs);
  if (flags.help) {
    return { help: "qa freshness" };
  }
  if (!flags.report) {
    throw createError(ERROR_CODES.MISSING_REQUIRED, "--report is required (path to qa-report.json)");
  }
  const config = await readJSON(resolveConfigPath(globalFlags.config, resolveProjectRoot(globalFlags.projectRoot, {})));
  const projectRoot = resolveProjectRoot(globalFlags.projectRoot, config);
  const toAbs = (p) => isAbsolute(p) ? resolve(p) : join(projectRoot, p);
  const reportPath = toAbs(flags.report);
  const { validateContainment } = await import("./utils/paths.mjs");
  validateContainment(projectRoot, reportPath);
  const report = await readJSON(reportPath);
  const result = await verifyReportFreshness(report, {
    projectRoot,
    planPath: flags.planPath ? toAbs(flags.planPath) : undefined,
    mediaIndexPath: flags.mediaIndex ? toAbs(flags.mediaIndex) : undefined,
    audioAnalysisPath: flags.audioAnalysis ? toAbs(flags.audioAnalysis) : undefined,
    briefPath: flags.brief ? toAbs(flags.brief) : undefined,
    claimsPath: flags.claims ? toAbs(flags.claims) : undefined
  });
  return {
    success: true,
    action: "qa freshness",
    fresh: result.fresh,
    mismatches: result.mismatches,
    missing: result.missing,
    report: reportPath
  };
}
