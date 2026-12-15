"""Workflow field validation and engine facade (delegates state/RBAC to WorkflowEngine)."""

from __future__ import annotations

import re
from datetime import datetime
from typing import Any

from backend.workflow_engine import (
    ALL_ACTOR_ROLES,
    ALLOWED_TRANSITIONS,
    APPLICATION_ROLES,
    REVIEWER_ROLES,
    ROLE_METADATA,
    STATUS_PROGRESS,
    STATUSES,
    TERMINAL_STATUSES,
    AuditRecord,
    TransitionResult,
    WorkflowEngine,
    WorkflowError,
    default_engine,
)

APP_ID_PATTERN = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_-]{2,63}$")
SYNTHETIC_DATE_PATTERN = re.compile(r"^Submitted Date [1-9][0-9]*$")


def require_non_empty(value: Any, field_name: str) -> str:
    """Validate that a required string field is present and non-empty without silent replacement."""
    if value is None:
        raise WorkflowError(
            422,
            "MISSING_REQUIRED_FIELD",
            f"Field '{field_name}' is required and cannot be null.",
            {"field": field_name},
        )
    if not isinstance(value, str):
        raise WorkflowError(
            422,
            "INVALID_FIELD_TYPE",
            f"Field '{field_name}' must be a text string.",
            {"field": field_name},
        )
    trimmed = value.strip()
    if not trimmed:
        raise WorkflowError(
            422,
            "EMPTY_REQUIRED_FIELD",
            f"Field '{field_name}' cannot be empty or whitespace.",
            {"field": field_name},
        )
    return trimmed


def validate_enum(value: Any, allowed: tuple[str, ...], field_name: str) -> str:
    """Validate that a required field belongs to the documented enum set."""
    cleaned = require_non_empty(value, field_name)
    if cleaned not in allowed:
        raise WorkflowError(
            422,
            "INVALID_ENUM_VALUE",
            f"Invalid '{field_name}': '{cleaned}'. Allowed values: {', '.join(allowed)}.",
            {"field": field_name, "value": cleaned, "allowed": list(allowed)},
        )
    return cleaned


def validate_actor_role(actor_role: Any) -> str:
    """Validate the acting demo role."""
    return validate_enum(actor_role, ALL_ACTOR_ROLES, "actor_role")


def validate_application_id(application_id: Any) -> str:
    """Validate synthetic text application_id."""
    cleaned = require_non_empty(application_id, "application_id")
    if not APP_ID_PATTERN.match(cleaned):
        raise WorkflowError(
            422,
            "INVALID_APPLICATION_ID",
            "application_id must be 3-64 characters of letters, numbers, '-' or '_' (e.g. APPLICATION-0025).",
            {"field": "application_id", "value": cleaned},
        )
    return cleaned


def validate_submitted_date(submitted_date: Any) -> tuple[str, bool]:
    """Validate submitted_date as synthetic label ('Submitted Date N') or ISO-8601 date/datetime."""
    cleaned = require_non_empty(submitted_date, "submitted_date")
    if SYNTHETIC_DATE_PATTERN.match(cleaned):
        return cleaned, True

    iso_candidate = cleaned[:-1] + "+00:00" if cleaned.endswith("Z") else cleaned
    try:
        datetime.fromisoformat(iso_candidate)
    except ValueError as exc:
        raise WorkflowError(
            422,
            "INVALID_SUBMITTED_DATE",
            "submitted_date must be an ISO-8601 date/time (e.g. 2026-12-15T10:30:00Z) or synthetic label ('Submitted Date 1').",
            {"field": "submitted_date", "value": cleaned},
        ) from exc
    return cleaned, False


def check_create_permission(actor_role: str, requested_role: str = "requester") -> None:
    validated = validate_actor_role(actor_role)
    default_engine.can_create_application(validated, requested_role)


def check_reassign_permission(actor_role: str) -> None:
    validated = validate_actor_role(actor_role)
    default_engine.can_manage_record(validated)


def check_notes_permission(actor_role: str, status: str) -> None:
    validated = validate_actor_role(actor_role)
    if status in TERMINAL_STATUSES:
        raise WorkflowError(400, "APPLICATION_CLOSED", "Cannot modify notes on a closed application.", {"status": status})
    default_engine.can_manage_record(validated)


def check_transition(current_status: str, target_status: Any, actor_role: Any) -> tuple[str, str]:
    """Evaluate a transition via WorkflowEngine and raise WorkflowError if rejected."""
    decision = default_engine.evaluate_transition(
        application_id="<check>",
        current_status=current_status,
        target_status=target_status,
        actor_role=actor_role,
    )
    if not decision.allowed:
        assert decision.error is not None
        raise decision.error
    return decision.audit_record.acting_demo_role, decision.new_status


def get_permitted_actions(status: str, actor_role: str) -> dict[str, Any]:
    return default_engine.get_permitted_actions(status, actor_role)
