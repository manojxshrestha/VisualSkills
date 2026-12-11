/**
 * Revision workflow — structured feedback and revision plans.
 *
 * A RevisionRequest (1.0) is built from a RenderInspection report plus
 * optional human feedback items. Blocking inspection findings become
 * actionable items with category, owning production stage, affected
 * artefact, and a verification method; human feedback is recorded with
 * reviewer attribution. History is append-only: feedback events are
 * recorded per item and prior events are never rewritten.
 *
 * Completion policy (single definition, used by `revision check`):
 * - error-severity items must reach status "verified"
 * - warning-severity items must reach verified / accepted-risk / rejected
 * - info items never block completion
 * - exceeding passLimit with incomplete items => blocked (pass limit)
 *
 * Revision planning never modifies the EditorialPlan or any production
 * artefact; it references them. Corrections are executed by the owning
 * stage (editorial re-assembly, audio re-mix, motion adjustment, technical
 * re-render) and verified by re-inspection or human review.
 *
 * @module scripts/inspect/revision
 */

import { createHash } from "node:crypto";
import { validateRenderInspection } from "../qa/validate-inspection.mjs";

export const REVISION_REQUEST_SCHEMA_VERSION = "1.0";
export const DEFAULT_PASS_LIMIT = 2;

const ITEM_STATUSES = ["open", "addressed", "verified", "accepted-risk", "rejected"];
const ITEM_SEVERITIES = ["error", "warning", "info"];
const CATEGORIES = ["editorial", "visual", "motion", "audio", "technical"];
const STAGES = ["editorial", "visual", "motion", "audio", "technical", "remotion"];
const ACTIONS = ["addressed", "verified", "accepted-risk", "rejected", "reopen"];

function stableStringify(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  const keys = Object.keys(value).sort((a, b) => a.localeCompare(b));
  return `{${keys.map(k => `${JSON.stringify(k)}:${stableStringify(value[k])}`).join(",")}}`;
}

function revisionError(message, details = {}) {
  const err = new Error(message);
  err.code = "INVALID_ARGUMENT";
  err.details = details;
  return err;
}

/**
 * Maps an inspection finding to revision category + owning stage.
 * Deterministic keyword rules over the check name, falling back to level.
 */
export function classifyFinding(finding) {
  const check = String(finding.check || "");
  if (/loudness|true-peak|clipping|silence|audio|beat/.test(check)) {
    return { category: "audio", owningStage: "audio" };
  }
  if (/black|frozen|freeze|duration|resolution|codec|frame-rate|aspect|container|video-stream|audio-presence/.test(check)) {
    return { category: check.includes("audio-presence") ? "audio" : "technical", owningStage: check.includes("audio-presence") ? "audio" : "technical" };
  }
  if (/flicker/.test(check)) return { category: "visual", owningStage: "visual" };
  if (/shot|cut|pacing|cta|ending|transition/.test(check)) return { category: "editorial", owningStage: "editorial" };
  if (finding.level === "visual") return { category: "visual", owningStage: "visual" };
  if (finding.level === "technical") return { category: "technical", owningStage: "technical" };
  return { category: "editorial", owningStage: "editorial" };
}

function verificationFor(category) {
  switch (category) {
    case "audio": return { method: "re-inspect", description: "Re-run inspection (and qa run if the plan changed) on the re-rendered output; loudness/beat checks must pass" };
    case "technical": return { method: "re-inspect", description: "Re-run inspection on the re-rendered output; technical findings must pass" };
    case "visual": return { method: "human-review", description: "Human reviewer confirms the visual correction, then re-inspect" };
    case "motion": return { method: "human-review", description: "Human reviewer confirms motion treatment, then re-inspect" };
    default: return { method: "re-inspect", description: "Re-run inspection (and qa run if the EditorialPlan changed); editorial findings must pass" };
  }
}

/**
 * Computes completion from item statuses (single policy, see module doc).
 */
export function checkRevisionCompletion(request) {
  const items = request.items || [];
  const openErrors = items.filter(i => i.severity === "error" && i.status !== "verified").map(i => i.itemId);
  const openWarnings = items.filter(i => i.severity === "warning" && !["verified", "accepted-risk", "rejected"].includes(i.status)).map(i => i.itemId);
  const complete = openErrors.length === 0 && openWarnings.length === 0;
  const blockedPassLimit = !complete && request.passNumber > request.passLimit;
  return {
    complete,
    blockedPassLimit,
    openErrors,
    openWarnings,
    passNumber: request.passNumber,
    passLimit: request.passLimit
  };
}

function overallStatusFor(request) {
  const c = checkRevisionCompletion(request);
  if (c.blockedPassLimit) return "blocked-pass-limit";
  if (c.complete) return "complete";
  if ((request.items || []).some(i => i.status === "addressed")) return "in-progress";
  return "open";
}

/**
 * Builds a RevisionRequest from an inspection report plus optional human
 * feedback items.
 * @param {object} options
 * @param {object} options.inspection - RenderInspection report
 * @param {Array} [options.feedbackItems] - Human feedback [{title, description, severity?, requestedCorrection, reviewer, frame?, timeSeconds?, shotId?, category?, owningStage?}]
 * @param {number} [options.passLimit=2]
 * @param {number} [options.passNumber=1]
 * @param {string|null} [options.previousRevisionRequestId]
 */
export function createRevisionPlan(options) {
  const { inspection, feedbackItems = [], passLimit = DEFAULT_PASS_LIMIT, passNumber = 1, previousRevisionRequestId = null } = options;
  if (!inspection || typeof inspection !== "object") {
    throw revisionError("createRevisionPlan requires an inspection report object");
  }
  const validation = validateRenderInspection(inspection);
  if (!validation.valid) {
    throw revisionError(`Inspection report is invalid: ${validation.errors.join("; ")}`, { errors: validation.errors });
  }
  if (!Number.isInteger(passLimit) || passLimit < 1) {
    throw revisionError(`passLimit must be a positive integer, got ${passLimit}`);
  }
  if (!Number.isInteger(passNumber) || passNumber < 1) {
    throw revisionError(`passNumber must be a positive integer, got ${passNumber}`);
  }

  const items = [];
  let n = 0;
  const nextId = () => `rev-item-${String(++n).padStart(3, "0")}`;

  const allFindings = [
    ...(inspection.technicalFindings || []),
    ...(inspection.visualFindings || []),
    ...(inspection.editorialFindings || [])
  ];
  for (const f of allFindings) {
    if (f.status !== "fail" && f.status !== "warning") continue;
    const { category, owningStage } = classifyFinding(f);
    items.push({
      itemId: nextId(),
      source: "inspection",
      findingId: f.findingId,
      level: f.level,
      category,
      owningStage,
      title: `${f.check} (${f.level})`,
      description: f.notes || `${f.check} reported ${f.status} by detector ${f.detector}`,
      severity: f.status === "fail" ? "error" : "warning",
      requestedCorrection: f.recommendation || `Correct ${f.check} (${f.level} level) in the owning stage and re-render`,
      affectedArtifact: f.level === "editorial" ? "EditorialPlan/render timeline" : f.level === "technical" ? "rendered deliverable" : "rendered deliverable (visual track)",
      frame: f.frame ?? null,
      timeSeconds: f.timeSeconds ?? null,
      shotId: f.shotId ?? null,
      reviewer: null,
      status: "open",
      verification: verificationFor(category),
      history: [{ seq: 1, actor: "inspection", action: "created", note: `Finding ${f.findingId} (${f.status}) from detector ${f.detector}`, fromStatus: null, toStatus: "open" }]
    });
  }

  for (const fb of feedbackItems) {
    if (!fb || typeof fb !== "object") throw revisionError("feedbackItems entries must be objects");
    for (const field of ["title", "description", "requestedCorrection", "reviewer"]) {
      if (!fb[field] || typeof fb[field] !== "string") {
        throw revisionError(`feedback item missing required field: ${field}`, { field });
      }
    }
    const severity = fb.severity ?? "warning";
    if (!ITEM_SEVERITIES.includes(severity)) {
      throw revisionError(`feedback item severity invalid: ${fb.severity}`, { severity: fb.severity });
    }
    const category = fb.category ?? "editorial";
    const owningStage = fb.owningStage ?? category;
    if (!CATEGORIES.includes(category)) throw revisionError(`feedback item category invalid: ${category}`);
    if (!STAGES.includes(owningStage)) throw revisionError(`feedback item owningStage invalid: ${owningStage}`);
    items.push({
      itemId: nextId(),
      source: "human",
      findingId: fb.findingId ?? null,
      level: fb.level ?? category,
      category,
      owningStage,
      title: fb.title,
      description: fb.description,
      severity,
      requestedCorrection: fb.requestedCorrection,
      affectedArtifact: fb.affectedArtifact ?? "EditorialPlan/render timeline",
      frame: fb.frame ?? null,
      timeSeconds: fb.timeSeconds ?? null,
      shotId: fb.shotId ?? null,
      reviewer: fb.reviewer,
      status: "open",
      verification: verificationFor(category),
      history: [{ seq: 1, actor: fb.reviewer, action: "created", note: fb.description, fromStatus: null, toStatus: "open" }]
    });
  }

  const shotIds = [...new Set(items.map(i => i.shotId).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const frameRanges = [];
  for (const f of allFindings) {
    if ((f.status === "fail" || f.status === "warning") && f.frame !== null && f.frame !== undefined) {
      frameRanges.push({ findingId: f.findingId, frame: f.frame, timeSeconds: f.timeSeconds ?? null, shotId: f.shotId ?? null });
    }
  }

  const request = {
    revisionRequestSchemaVersion: REVISION_REQUEST_SCHEMA_VERSION,
    items,
    passLimit,
    passNumber,
    previousRevisionRequestId,
    reRenderScope: {
      shotIds,
      frameRanges,
      fullRender: frameRanges.length === 0 && items.length > 0
    },
    createdFromInspection: inspection.renderInspectionId
  };
  request.overallStatus = overallStatusFor({ ...request, items });
  const idPayload = stableStringify({
    inspectionId: inspection.renderInspectionId,
    items: items.map(i => ({ findingId: i.findingId, title: i.title, severity: i.severity, shotId: i.shotId, frame: i.frame })),
    passNumber,
    previousRevisionRequestId
  });
  request.revisionRequestId = `rev-${createHash("sha256").update(idPayload).digest("hex").slice(0, 16)}`;
  return request;
}

/**
 * Validates a RevisionRequest, optionally cross-checking finding references
 * against the source inspection report.
 */
export function validateRevisionRequest(request, options = {}) {
  const errors = [];
  if (!request || typeof request !== "object") {
    return { valid: false, errors: ["RevisionRequest must be an object"] };
  }
  if (request.revisionRequestSchemaVersion !== REVISION_REQUEST_SCHEMA_VERSION) {
    errors.push(`Invalid revisionRequestSchemaVersion: expected "${REVISION_REQUEST_SCHEMA_VERSION}", got "${request.revisionRequestSchemaVersion}"`);
  }
  if (!/^rev-[a-f0-9]{16}$/.test(request.revisionRequestId || "")) {
    errors.push(`Invalid revisionRequestId: "${request.revisionRequestId}"`);
  }
  if (!Number.isInteger(request.passLimit) || request.passLimit < 1) errors.push("passLimit must be a positive integer");
  if (!Number.isInteger(request.passNumber) || request.passNumber < 1) errors.push("passNumber must be a positive integer");
  if (!Array.isArray(request.items)) {
    errors.push("items must be an array");
    return { valid: false, errors };
  }
  const seen = new Set();
  for (let i = 0; i < request.items.length; i++) {
    const item = request.items[i];
    const where = `items[${i}]`;
    if (!item || typeof item !== "object") { errors.push(`${where}: must be an object`); continue; }
    if (!item.itemId || seen.has(item.itemId)) errors.push(`${where}: missing or duplicate itemId "${item.itemId}"`);
    seen.add(item.itemId);
    if (!["inspection", "human"].includes(item.source)) errors.push(`${where}: invalid source "${item.source}"`);
    if (!CATEGORIES.includes(item.category)) errors.push(`${where}: invalid category "${item.category}"`);
    if (!STAGES.includes(item.owningStage)) errors.push(`${where}: invalid owningStage "${item.owningStage}"`);
    if (!ITEM_SEVERITIES.includes(item.severity)) errors.push(`${where}: invalid severity "${item.severity}"`);
    if (!ITEM_STATUSES.includes(item.status)) errors.push(`${where}: invalid status "${item.status}"`);
    if (!item.title || !item.description || !item.requestedCorrection) errors.push(`${where}: title/description/requestedCorrection are required`);
    if (item.source === "human" && !item.reviewer) errors.push(`${where}: human items require reviewer attribution`);
    if (!item.verification?.method || !item.verification?.description) errors.push(`${where}: verification method+description required`);
    if (!Array.isArray(item.history) || item.history.length === 0) {
      errors.push(`${where}: history must be a non-empty array`);
    } else {
      item.history.forEach((h, j) => {
        if (!h || h.seq !== j + 1) errors.push(`${where}.history[${j}]: seq must be ${j + 1}`);
        if (!h.actor || !h.action) errors.push(`${where}.history[${j}]: actor and action are required`);
      });
      const last = item.history[item.history.length - 1];
      if (last.toStatus !== item.status) errors.push(`${where}: status "${item.status}" disagrees with last history event toStatus "${last.toStatus}"`);
    }
  }
  if (options.inspection) {
    const knownIds = new Set([
      ...(options.inspection.technicalFindings || []),
      ...(options.inspection.visualFindings || []),
      ...(options.inspection.editorialFindings || [])
    ].map(f => f.findingId));
    for (const item of request.items) {
      if (item.findingId && !knownIds.has(item.findingId)) {
        errors.push(`items[${item.itemId}]: findingId "${item.findingId}" not present in inspection report`);
      }
    }
    if (request.createdFromInspection && options.inspection.renderInspectionId &&
        request.createdFromInspection !== options.inspection.renderInspectionId) {
      errors.push(`createdFromInspection "${request.createdFromInspection}" != inspection id "${options.inspection.renderInspectionId}"`);
    }
  }
  const expectedOverall = overallStatusFor(request);
  if (request.overallStatus !== expectedOverall) {
    errors.push(`overallStatus mismatch: report asserts "${request.overallStatus}" but items recompute to "${expectedOverall}"`);
  }
  return { valid: errors.length === 0, errors };
}

/**
 * Applies a feedback event to one item, appending history (never rewriting
 * prior events). Returns a NEW request object; the input is not mutated.
 * Error-severity items cannot be accepted-risk (must be verified/rejected
 * by reviewer decision... rejected is a reviewer decision; accepted-risk
 * is reserved for warnings).
 */
export function applyFeedbackEvent(request, { itemId, action, actor, note = "" }) {
  if (!ACTIONS.includes(action)) {
    throw revisionError(`Invalid action "${action}". Valid: ${ACTIONS.join(", ")}`);
  }
  if (!actor || typeof actor !== "string") {
    throw revisionError("Feedback events require an actor (reviewer attribution)");
  }
  const next = JSON.parse(JSON.stringify(request));
  const item = (next.items || []).find(i => i.itemId === itemId);
  if (!item) {
    throw revisionError(`Unknown itemId: ${itemId}`, { available: (next.items || []).map(i => i.itemId) });
  }
  if (action === "accepted-risk" && item.severity === "error") {
    throw revisionError(`Error-severity item ${itemId} cannot be accepted-risk; it must be verified or explicitly rejected`);
  }
  const toStatus = action === "reopen" ? "open" : action;
  const fromStatus = item.status;
  item.history.push({
    seq: item.history.length + 1,
    actor,
    action,
    note,
    fromStatus,
    toStatus
  });
  item.status = toStatus;
  next.overallStatus = overallStatusFor(next);
  return next;
}
