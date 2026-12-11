/**
 * Inspection & Revision CLI — Stage 08 handlers (Phase 6).
 *
 * Commands:
 * - inspect run        Inspect a rendered output -> RenderInspection
 * - inspect validate   Validate a RenderInspection report (+optional
 *                      render-hash freshness)
 * - inspect resolve    Validate + register a RenderInspection in the
 *                      manifest (existence only; never implies readiness)
 * - revision plan      Build a RevisionRequest from an inspection report
 *                      plus optional human feedback
 * - revision validate  Validate a RevisionRequest (+finding cross-checks)
 * - revision feedback  Append a history event to one revision item
 * - revision check     Completion verdict (exit 1 unless complete)
 *
 * Registration records artifact existence only. Production readiness
 * remains `qa run`'s exclusive authority; inspection overallStatus is a
 * render-quality verdict, not production readiness.
 *
 * @module scripts/cli/inspect
 */

import { readFile } from "node:fs/promises";
import { resolve, join, isAbsolute, basename } from "node:path";
import { readJSON, writeJSON, resolveProjectRoot, resolveConfigPath, resolveManifestPath, fileExists } from "./utils/paths.mjs";
import { ERROR_CODES, createError } from "./utils/errors.mjs";
import { inspectRender } from "../inspect/inspect.mjs";
import { validateRenderInspection } from "../qa/validate-inspection.mjs";
import { createRevisionPlan, validateRevisionRequest, applyFeedbackEvent, checkRevisionCompletion } from "../inspect/revision.mjs";
import { streamSha256File, resolveContainedFile } from "../qa/production.mjs";

function generateDeterministicTimestamp(seed) {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = ((hash << 5) - hash) + seed.charCodeAt(i);
    hash |= 0;
  }
  const baseTime = 1700000000000;
  const offset = Math.abs(hash) % 86400000;
  return new Date(baseTime + offset).toISOString();
}

async function registerArtifact(globalFlags, projectRoot, config, artifactId, scopeId, filePath) {
  if (globalFlags.dryRun) return;
  const manifestPath = resolveManifestPath(globalFlags.manifest, projectRoot);
  const { addEntry, resolveEntry } = await import("./manifest.mjs");
  if (await fileExists(manifestPath)) {
    try {
      const existing = await resolveEntry(manifestPath, artifactId, scopeId, projectRoot, config?.projectId);
      if (existing.absolutePath === resolve(filePath)) return;
    } catch (e) {
      if (!e.code || e.code !== ERROR_CODES.ARTIFACT_NOT_FOUND) throw e;
    }
  }
  const seed = globalFlags.seed || config?.seed || "default-seed";
  const timestamp = generateDeterministicTimestamp(seed);
  await addEntry(manifestPath, artifactId, scopeId, filePath, projectRoot, config, false, timestamp);
}

function parseFlags(args, definitions) {
  const flags = {};
  let i = 0;
  while (i < args.length) {
    const arg = args[i];
    if (arg === "--help" || arg === "-h") { flags.help = true; i++; continue; }
    const def = definitions.find(d => arg.startsWith(d.flag));
    if (!def) {
      if (arg.startsWith("--")) throw createError(ERROR_CODES.UNKNOWN_FLAG, `Unknown flag: ${arg}`);
      throw createError(ERROR_CODES.INVALID_ARGUMENT, `Unexpected positional argument: ${arg}`);
    }
    if (def.takesValue) {
      const value = arg.includes("=") ? arg.split("=")[1] : args[i + 1];
      if (!value || value.startsWith("-")) {
        throw createError(ERROR_CODES.MISSING_REQUIRED, `${def.flag} requires a value`);
      }
      flags[def.key] = def.parse ? def.parse(value) : value;
      i += arg.includes("=") ? 1 : 2;
    } else {
      flags[def.key] = true;
      i++;
    }
  }
  return flags;
}

const V = (flag, key) => ({ flag, key, takesValue: true });
const N = (flag, key) => ({
  flag, key, takesValue: true,
  parse: (v) => {
    const n = Number(v);
    if (!Number.isFinite(n)) throw createError(ERROR_CODES.INVALID_ARGUMENT, `${flag} must be a number, got: ${v}`);
    return n;
  }
});

async function projectContext(globalFlags) {
  const config = await readJSON(resolveConfigPath(globalFlags.config, resolveProjectRoot(globalFlags.projectRoot, {})));
  const projectRoot = resolveProjectRoot(globalFlags.projectRoot, config);
  return { config, projectRoot };
}

function toAbs(projectRoot, p) {
  return isAbsolute(p) ? resolve(p) : join(projectRoot, p);
}

async function requireContained(projectRoot, p, label) {
  const absPath = toAbs(projectRoot, p);
  const { validateContainment } = await import("./utils/paths.mjs");
  validateContainment(projectRoot, absPath);
  return absPath;
}

export async function handleInspectRun(globalFlags, subcommandArgs) {
  const flags = parseFlags(subcommandArgs, [
    V("--render", "render"), V("--plan-path", "planPath"), V("--media-index", "mediaIndex"),
    V("--audio-analysis", "audioAnalysis"), V("--delivery-profile", "deliveryProfile"),
    N("--expected-duration", "expectedDuration"), V("--output", "output")
  ]);
  if (flags.help) return { help: "inspect run" };
  if (!flags.render) throw createError(ERROR_CODES.MISSING_REQUIRED, "--render is required");

  const { config, projectRoot } = await projectContext(globalFlags);
  const renderAbs = await requireContained(projectRoot, flags.render, "--render");
  const planPath = flags.planPath ? await requireContained(projectRoot, flags.planPath, "--plan-path") : undefined;
  const mediaIndexPath = flags.mediaIndex ? await requireContained(projectRoot, flags.mediaIndex, "--media-index") : undefined;
  const audioAnalysisPath = flags.audioAnalysis ? await requireContained(projectRoot, flags.audioAnalysis, "--audio-analysis") : undefined;
  const outputPath = flags.output ? await requireContained(projectRoot, flags.output, "--output") : join(projectRoot, "render-inspection.json");

  let report;
  try {
    report = await inspectRender({
      projectRoot,
      renderPath: renderAbs,
      planPath,
      mediaIndexPath,
      audioAnalysisPath,
      deliveryProfileId: flags.deliveryProfile,
      expectedDurationSeconds: flags.expectedDuration
    });
  } catch (e) {
    if (e.kind === "escape") {
      throw createError(ERROR_CODES.INVALID_ARGUMENT, `Render path escapes the production root: ${flags.render}`);
    }
    if (e.code === "ENOENT" || e.kind === "missing") {
      throw createError(ERROR_CODES.ARTIFACT_NOT_FOUND, `Rendered file not found: ${flags.render}`);
    }
    throw e;
  }

  await writeJSON(outputPath, report, { dryRun: globalFlags.dryRun === true });
  if (!globalFlags.dryRun) {
    await registerArtifact(globalFlags, projectRoot, config, "render-inspection", "main", outputPath);
  }
  report.reportPath = basename(outputPath);
  return report;
}

async function loadReportForValidation(projectRoot, reportArg, renderArg) {
  const reportPath = await requireContained(projectRoot, reportArg, "--report");
  let report;
  try {
    report = JSON.parse(await readFile(reportPath, "utf8"));
  } catch (e) {
    throw createError(ERROR_CODES.ARTIFACT_NOT_FOUND, `Cannot read inspection report: ${e.message}`);
  }
  const errors = [...validateRenderInspection(report).errors];
  if (renderArg) {
    const renderAbs = toAbs(projectRoot, renderArg);
    try {
      const real = await resolveContainedFile(projectRoot, renderAbs);
      const current = await streamSha256File(real);
      if (report.renderRef?.sha256 && current !== report.renderRef.sha256) {
        errors.push(`Stale inspection report: render file digest is now ${current} but report binds ${report.renderRef.sha256}`);
      }
    } catch (e) {
      errors.push(`Render freshness cannot be verified: ${e.message}`);
    }
  }
  return { report, reportPath, errors };
}

export async function handleInspectValidate(globalFlags, subcommandArgs) {
  const flags = parseFlags(subcommandArgs, [V("--report", "report"), V("--render", "render")]);
  if (flags.help) return { help: "inspect validate" };
  if (!flags.report) throw createError(ERROR_CODES.MISSING_REQUIRED, "--report is required");
  const { projectRoot } = await projectContext(globalFlags);
  const { report, errors } = await loadReportForValidation(projectRoot, flags.report, flags.render);
  if (errors.length > 0) {
    throw createError(ERROR_CODES.INVALID_ARGUMENT, `RenderInspection invalid: ${errors.join("; ")}`, { errors });
  }
  return {
    success: true,
    action: "inspect validate",
    renderInspectionId: report.renderInspectionId,
    overallStatus: report.overallStatus,
    valid: true
  };
}

export async function handleInspectResolve(globalFlags, subcommandArgs) {
  const flags = parseFlags(subcommandArgs, [V("--report", "report"), V("--render", "render")]);
  if (flags.help) return { help: "inspect resolve" };
  if (!flags.report) throw createError(ERROR_CODES.MISSING_REQUIRED, "--report is required");
  const { config, projectRoot } = await projectContext(globalFlags);
  const { report, reportPath, errors } = await loadReportForValidation(projectRoot, flags.report, flags.render);
  if (errors.length > 0) {
    throw createError(ERROR_CODES.INVALID_ARGUMENT, `Cannot resolve invalid RenderInspection: ${errors.join("; ")}`, { errors });
  }
  await registerArtifact(globalFlags, projectRoot, config, "render-inspection", "main", reportPath);
  return {
    success: true,
    action: "inspect resolve",
    renderInspectionId: report.renderInspectionId,
    overallStatus: report.overallStatus,
    readiness: "not-evaluated",
    readinessNote: "Registration records artifact existence only; production readiness is `qa run`'s authority. Inspection overallStatus is a render-quality verdict, not production readiness.",
    registered: !globalFlags.dryRun,
    dryRun: globalFlags.dryRun === true
  };
}

export async function handleRevisionPlan(globalFlags, subcommandArgs) {
  const flags = parseFlags(subcommandArgs, [
    V("--inspection", "inspection"), V("--feedback", "feedback"), V("--previous", "previous"),
    { flag: "--pass-limit", key: "passLimit", takesValue: true, parse: (v) => {
        const n = Number(v);
        if (!Number.isInteger(n) || n < 1) throw createError(ERROR_CODES.INVALID_ARGUMENT, `--pass-limit must be a positive integer, got: ${v}`);
        return n;
      } },
    V("--output", "output")
  ]);
  if (flags.help) return { help: "revision plan" };
  if (!flags.inspection) throw createError(ERROR_CODES.MISSING_REQUIRED, "--inspection is required");
  const { config, projectRoot } = await projectContext(globalFlags);
  const inspectionPath = await requireContained(projectRoot, flags.inspection, "--inspection");
  let inspection;
  try { inspection = JSON.parse(await readFile(inspectionPath, "utf8")); }
  catch (e) { throw createError(ERROR_CODES.ARTIFACT_NOT_FOUND, `Cannot read inspection report: ${e.message}`); }

  let feedbackItems = [];
  if (flags.feedback) {
    const feedbackPath = await requireContained(projectRoot, flags.feedback, "--feedback");
    try {
      const doc = JSON.parse(await readFile(feedbackPath, "utf8"));
      feedbackItems = Array.isArray(doc) ? doc : doc.items;
      if (!Array.isArray(feedbackItems)) throw new Error("feedback file must be an array or {items:[...]}");
    } catch (e) {
      throw createError(ERROR_CODES.INVALID_ARGUMENT, `Invalid feedback file: ${e.message}`);
    }
  }

  let passNumber = 1;
  let previousRevisionRequestId = null;
  if (flags.previous) {
    const prevPath = await requireContained(projectRoot, flags.previous, "--previous");
    try {
      const prev = JSON.parse(await readFile(prevPath, "utf8"));
      previousRevisionRequestId = prev.revisionRequestId ?? null;
      passNumber = (prev.passNumber ?? 1) + 1;
    } catch (e) {
      throw createError(ERROR_CODES.ARTIFACT_NOT_FOUND, `Cannot read previous revision request: ${e.message}`);
    }
  }

  let request;
  try {
    request = createRevisionPlan({
      inspection,
      feedbackItems,
      passLimit: flags.passLimit ?? 2,
      passNumber,
      previousRevisionRequestId
    });
  } catch (e) {
    throw createError(ERROR_CODES.INVALID_ARGUMENT, e.message, e.details || {});
  }
  const validation = validateRevisionRequest(request, { inspection });
  if (!validation.valid) {
    throw createError(ERROR_CODES.INVALID_ARGUMENT, `Generated RevisionRequest invalid: ${validation.errors.join("; ")}`, { errors: validation.errors });
  }

  const outputPath = flags.output ? await requireContained(projectRoot, flags.output, "--output") : join(projectRoot, "revision-request.json");
  await writeJSON(outputPath, request, { dryRun: globalFlags.dryRun === true });
  if (!globalFlags.dryRun) {
    await registerArtifact(globalFlags, projectRoot, config, "revision-request", "main", outputPath);
  }
  return {
    success: true,
    action: "revision plan",
    revisionRequestId: request.revisionRequestId,
    overallStatus: request.overallStatus,
    passNumber: request.passNumber,
    passLimit: request.passLimit,
    itemsCount: request.items.length,
    outputPath: basename(outputPath),
    dryRun: globalFlags.dryRun === true
  };
}

export async function handleRevisionValidate(globalFlags, subcommandArgs) {
  const flags = parseFlags(subcommandArgs, [V("--request", "request"), V("--inspection", "inspection")]);
  if (flags.help) return { help: "revision validate" };
  if (!flags.request) throw createError(ERROR_CODES.MISSING_REQUIRED, "--request is required");
  const { projectRoot } = await projectContext(globalFlags);
  const requestPath = await requireContained(projectRoot, flags.request, "--request");
  let request;
  try { request = JSON.parse(await readFile(requestPath, "utf8")); }
  catch (e) { throw createError(ERROR_CODES.ARTIFACT_NOT_FOUND, `Cannot read revision request: ${e.message}`); }
  let inspection = null;
  if (flags.inspection) {
    const inspectionPath = await requireContained(projectRoot, flags.inspection, "--inspection");
    try { inspection = JSON.parse(await readFile(inspectionPath, "utf8")); }
    catch (e) { throw createError(ERROR_CODES.ARTIFACT_NOT_FOUND, `Cannot read inspection report: ${e.message}`); }
  }
  const validation = validateRevisionRequest(request, { inspection: inspection || undefined });
  if (!validation.valid) {
    throw createError(ERROR_CODES.INVALID_ARGUMENT, `RevisionRequest invalid: ${validation.errors.join("; ")}`, { errors: validation.errors });
  }
  return { success: true, action: "revision validate", revisionRequestId: request.revisionRequestId, valid: true };
}

export async function handleRevisionFeedback(globalFlags, subcommandArgs) {
  const flags = parseFlags(subcommandArgs, [
    V("--request", "request"), V("--item", "item"), V("--action", "action"), V("--actor", "actor"), V("--note", "note")
  ]);
  if (flags.help) return { help: "revision feedback" };
  for (const [key, label] of [["request", "--request"], ["item", "--item"], ["action", "--action"], ["actor", "--actor"]]) {
    if (!flags[key]) throw createError(ERROR_CODES.MISSING_REQUIRED, `${label} is required`);
  }
  const { projectRoot } = await projectContext(globalFlags);
  const requestPath = await requireContained(projectRoot, flags.request, "--request");
  let request;
  try { request = JSON.parse(await readFile(requestPath, "utf8")); }
  catch (e) { throw createError(ERROR_CODES.ARTIFACT_NOT_FOUND, `Cannot read revision request: ${e.message}`); }

  let updated;
  try {
    updated = applyFeedbackEvent(request, { itemId: flags.item, action: flags.action, actor: flags.actor, note: flags.note ?? "" });
  } catch (e) {
    throw createError(ERROR_CODES.INVALID_ARGUMENT, e.message, e.details || {});
  }
  await writeJSON(requestPath, updated, { dryRun: globalFlags.dryRun === true });
  const item = updated.items.find(i => i.itemId === flags.item);
  return {
    success: true,
    action: "revision feedback",
    revisionRequestId: updated.revisionRequestId,
    itemId: flags.item,
    status: item.status,
    overallStatus: updated.overallStatus,
    dryRun: globalFlags.dryRun === true
  };
}

export async function handleRevisionCheck(globalFlags, subcommandArgs) {
  const flags = parseFlags(subcommandArgs, [V("--request", "request")]);
  if (flags.help) return { help: "revision check" };
  if (!flags.request) throw createError(ERROR_CODES.MISSING_REQUIRED, "--request is required");
  const { projectRoot } = await projectContext(globalFlags);
  const requestPath = await requireContained(projectRoot, flags.request, "--request");
  let request;
  try { request = JSON.parse(await readFile(requestPath, "utf8")); }
  catch (e) { throw createError(ERROR_CODES.ARTIFACT_NOT_FOUND, `Cannot read revision request: ${e.message}`); }
  const check = checkRevisionCompletion(request);
  return {
    success: true,
    action: "revision check",
    revisionRequestId: request.revisionRequestId,
    complete: check.complete,
    blockedPassLimit: check.blockedPassLimit,
    openErrors: check.openErrors,
    openWarnings: check.openWarnings,
    passNumber: check.passNumber,
    passLimit: check.passLimit
  };
}
