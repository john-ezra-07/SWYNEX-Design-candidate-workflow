/**
 * Workflow field validators and WorkflowEngine facade.
 */

import { AppError } from "./errors.js";
import {
  ALL_ACTOR_ROLES,
  ALLOWED_TRANSITIONS,
  APPLICATION_ROLES,
  REVIEWER_ROLES,
  ROLE_METADATA,
  STATUSES,
  STATUS_PROGRESS,
  TERMINAL_STATUSES,
  WorkflowEngine,
  defaultEngine,
} from "./workflowEngine.js";

export {
  ALL_ACTOR_ROLES,
  ALLOWED_TRANSITIONS,
  APPLICATION_ROLES,
  REVIEWER_ROLES,
  ROLE_METADATA,
  STATUSES,
  STATUS_PROGRESS,
  TERMINAL_STATUSES,
  WorkflowEngine,
  defaultEngine,
};

const APP_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{2,63}$/;
const SYNTHETIC_DATE_PATTERN = /^Submitted Date [1-9][0-9]*$/;
const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})?)?$/;

export function requireNonEmpty(value, fieldName) {
  if (value === undefined || value === null) {
    throw new AppError(400, "MISSING_REQUIRED_FIELD", `Field '${fieldName}' is required.`, {
      field: fieldName,
    });
  }
  if (typeof value !== "string") {
    throw new AppError(400, "INVALID_FIELD_TYPE", `Field '${fieldName}' must be a string.`, {
      field: fieldName,
    });
  }
  const trimmed = value.trim();
  if (!trimmed) {
    throw new AppError(400, "EMPTY_REQUIRED_FIELD", `Field '${fieldName}' cannot be empty.`, {
      field: fieldName,
    });
  }
  return trimmed;
}

export function validateEnum(value, allowed, fieldName) {
  const cleaned = requireNonEmpty(value, fieldName);
  if (!allowed.includes(cleaned)) {
    throw new AppError(
      400,
      "INVALID_ENUM_VALUE",
      `Invalid '${fieldName}': '${cleaned}'. Allowed values: ${allowed.join(", ")}.`,
      { field: fieldName, value: cleaned, allowed }
    );
  }
  return cleaned;
}

export function validateApplicationId(applicationId) {
  const cleaned = requireNonEmpty(applicationId, "application_id");
  if (!APP_ID_PATTERN.test(cleaned)) {
    throw new AppError(
      400,
      "INVALID_APPLICATION_ID",
      "application_id must be 3-64 characters of letters, numbers, '-' or '_' (e.g. APPLICATION-0025).",
      { field: "application_id", value: cleaned }
    );
  }
  return cleaned;
}

export function validateSubmittedDate(submittedDate) {
  const cleaned = requireNonEmpty(submittedDate, "submitted_date");
  if (SYNTHETIC_DATE_PATTERN.test(cleaned)) {
    return cleaned;
  }
  if (!ISO_DATE_PATTERN.test(cleaned) || Number.isNaN(Date.parse(cleaned))) {
    throw new AppError(
      400,
      "INVALID_SUBMITTED_DATE",
      "submitted_date must be an ISO-8601 date/time or synthetic label ('Submitted Date 1').",
      { field: "submitted_date", value: cleaned }
    );
  }
  return cleaned;
}

export function getScopedRoleFilter(actorRole) {
  return defaultEngine.getScopedRoleFilter(actorRole);
}

export function assertCanReadApplication(actorRole, application) {
  return defaultEngine.assertCanReadApplication(actorRole, application.role);
}

export function assertCanCreateApplication(actorRole, requestedRole) {
  return defaultEngine.assertCanCreateApplication(actorRole, requestedRole);
}

export function assertCanManageRecord(actorRole) {
  return defaultEngine.assertCanManageRecord(actorRole);
}

export function assertCanTransitionStatus(currentStatus, targetStatusRaw, actorRole) {
  const result = defaultEngine.evaluateTransition({
    applicationId: "<validation>",
    currentStatus,
    targetStatus: targetStatusRaw,
    actorRole,
  });
  if (!result.allowed) {
    throw result.error;
  }
  return result.new_status;
}

export function getPermittedActions(status, actorRole) {
  return defaultEngine.getPermittedActions(status, actorRole);
}

export function formatApplication(row, actorRole) {
  return {
    application_id: row.application_id,
    role: row.role,
    status: row.status,
    submitted_date: row.submitted_date,
    reviewer_role: row.reviewer_role,
    is_synthetic: Boolean(row.is_synthetic),
    is_seed_record: Boolean(row.is_seed_record),
    notes: row.notes || "",
    created_at: row.created_at,
    updated_at: row.updated_at,
    progress: STATUS_PROGRESS[row.status],
    permitted_actions: getPermittedActions(row.status, actorRole),
  };
}
