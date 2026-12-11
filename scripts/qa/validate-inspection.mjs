/**
 * RenderInspection validator — schema + blocking-logic verification.
 *
 * Reads a RenderInspection 1.0 report and verifies:
 * - schema version, IDs, deliverable/renderRef shapes
 * - finding shapes (id/level/check/status/detector present, enums valid)
 * - overallStatus recomputation from findings (fail iff any fail finding;
 *   pass-with-warnings iff warnings and no fails; pass otherwise;
 *   "blocked" is reserved for inspection-incompletion and is only
 *   consistent when a technical availability/error finding is present)
 * - blockingFindings/advisoryFindings lists match the findings exactly
 *
 * This is the Stage 08 validator named in docs/ARCHITECTURE.md §9.5.
 * It validates the report's internal consistency; freshness of the
 * underlying render is checked by comparing renderRef.sha256 (CLI
 * `inspect validate --render` recomputes it).
 *
 * @module scripts/qa/validate-inspection
 */

export const VALIDATE_INSPECTION_VERSION = "1.0";
export const RENDER_INSPECTION_SCHEMA_VERSION = "1.0";

const LEVELS = ["technical", "visual", "editorial"];
const STATUSES = ["pass", "fail", "warning", "unevaluated"];
const SEVERITIES = ["error", "warning", "info"];

export function computeOverallStatus(report) {
  const all = [...(report.technicalFindings || []), ...(report.visualFindings || []), ...(report.editorialFindings || [])];
  // "blocked" is legitimate only when inspection could not complete:
  // an availability/probe failure finding at technical level.
  const couldNotComplete = all.some(f =>
    f.status === "fail" && (f.check === "ffmpeg-availability" || f.check === "container-probe" || f.check === "video-stream"));
  if (report.overallStatus === "blocked" && couldNotComplete) return "blocked";
  if (all.some(f => f.status === "fail")) return "fail";
  if (all.some(f => f.status === "warning")) return "pass-with-warnings";
  return "pass";
}

/**
 * @param {object} report - Parsed RenderInspection
 * @returns {{valid: boolean, errors: string[], blockingFindings: string[], advisoryFindings: string[]}}
 */
export function validateRenderInspection(report) {
  const errors = [];
  if (!report || typeof report !== "object") {
    return { valid: false, errors: ["RenderInspection must be an object"], blockingFindings: [], advisoryFindings: [] };
  }
  if (report.renderInspectionSchemaVersion !== RENDER_INSPECTION_SCHEMA_VERSION) {
    errors.push(`Invalid renderInspectionSchemaVersion: expected "${RENDER_INSPECTION_SCHEMA_VERSION}", got "${report.renderInspectionSchemaVersion}"`);
  }
  if (!/^ri-[a-f0-9]{16}$/.test(report.renderInspectionId || "")) {
    errors.push(`Invalid renderInspectionId: "${report.renderInspectionId}" (expected ri-<16 hex>)`);
  }
  if (!report.renderRef || typeof report.renderRef !== "object") {
    errors.push("Missing or invalid renderRef");
  } else {
    if (typeof report.renderRef.path !== "string" || !report.renderRef.path) {
      errors.push("renderRef: missing path");
    }
    if (report.renderRef.sha256 !== null && report.renderRef.sha256 !== undefined &&
        !/^sha256:[a-f0-9]{64}$/.test(report.renderRef.sha256)) {
      errors.push(`renderRef: invalid sha256 "${report.renderRef.sha256}"`);
    }
  }
  if (!report.deliverable || typeof report.deliverable !== "object") {
    errors.push("Missing or invalid deliverable");
  }

  const seenIds = new Set();
  const allFindings = [];
  for (const [field, level] of [["technicalFindings", "technical"], ["visualFindings", "visual"], ["editorialFindings", "editorial"]]) {
    const list = report[field];
    if (!Array.isArray(list)) {
      errors.push(`${field} must be an array`);
      continue;
    }
    for (let i = 0; i < list.length; i++) {
      const f = list[i];
      const where = `${field}[${i}]`;
      if (!f || typeof f !== "object") { errors.push(`${where}: must be an object`); continue; }
      allFindings.push(f);
      if (!f.findingId || typeof f.findingId !== "string") errors.push(`${where}: missing findingId`);
      else if (seenIds.has(f.findingId)) errors.push(`${where}: duplicate findingId "${f.findingId}"`);
      else seenIds.add(f.findingId);
      if (!LEVELS.includes(f.level)) errors.push(`${where}: invalid level "${f.level}"`);
      else if (f.level !== level) errors.push(`${where}: level "${f.level}" does not match collection "${field}"`);
      if (!f.check || typeof f.check !== "string") errors.push(`${where}: missing check`);
      if (!STATUSES.includes(f.status)) errors.push(`${where}: invalid status "${f.status}"`);
      if (f.severity !== undefined && !SEVERITIES.includes(f.severity)) errors.push(`${where}: invalid severity "${f.severity}"`);
      if (!f.detector || typeof f.detector !== "string") errors.push(`${where}: missing detector (every finding must state its detector)`);
      if (f.confidence !== null && f.confidence !== undefined &&
          (typeof f.confidence !== "number" || f.confidence < 0 || f.confidence > 1)) {
        errors.push(`${where}: confidence must be in [0, 1]`);
      }
      if (f.frame !== null && f.frame !== undefined && (!Number.isInteger(f.frame) || f.frame < 0)) {
        errors.push(`${where}: frame must be a non-negative integer`);
      }
      if (f.timeSeconds !== null && f.timeSeconds !== undefined && (typeof f.timeSeconds !== "number" || f.timeSeconds < 0)) {
        errors.push(`${where}: timeSeconds must be >= 0`);
      }
    }
  }

  if (!Array.isArray(report.modelObservations)) errors.push("modelObservations must be an array");
  if (!Array.isArray(report.humanApprovals)) errors.push("humanApprovals must be an array");
  if (!Array.isArray(report.unevaluatedChecks)) errors.push("unevaluatedChecks must be an array");

  const expectedBlocking = allFindings.filter(f => f.status === "fail").map(f => f.findingId);
  const expectedAdvisory = allFindings.filter(f => f.status === "warning").map(f => f.findingId);
  const blockingFindings = Array.isArray(report.blockingFindings) ? report.blockingFindings : [];
  const advisoryFindings = Array.isArray(report.advisoryFindings) ? report.advisoryFindings : [];
  if (!Array.isArray(report.blockingFindings)) errors.push("blockingFindings must be an array");
  else if (JSON.stringify([...blockingFindings].sort((a, b) => a.localeCompare(b))) !== JSON.stringify([...expectedBlocking].sort((a, b) => a.localeCompare(b)))) {
    errors.push(`blockingFindings mismatch: report lists [${blockingFindings.join(", ")}] but findings imply [${expectedBlocking.join(", ")}]`);
  }
  if (!Array.isArray(report.advisoryFindings)) errors.push("advisoryFindings must be an array");
  else if (JSON.stringify([...advisoryFindings].sort((a, b) => a.localeCompare(b))) !== JSON.stringify([...expectedAdvisory].sort((a, b) => a.localeCompare(b)))) {
    errors.push(`advisoryFindings mismatch: report lists [${advisoryFindings.join(", ")}] but findings imply [${expectedAdvisory.join(", ")}]`);
  }

  const expectedOverall = computeOverallStatus(report);
  if (!["pass", "pass-with-warnings", "fail", "blocked"].includes(report.overallStatus)) {
    errors.push(`Invalid overallStatus: "${report.overallStatus}"`);
  } else if (report.overallStatus !== expectedOverall) {
    errors.push(`overallStatus mismatch: report asserts "${report.overallStatus}" but findings recompute to "${expectedOverall}"`);
  }

  return { valid: errors.length === 0, errors, blockingFindings: expectedBlocking, advisoryFindings: expectedAdvisory };
}
