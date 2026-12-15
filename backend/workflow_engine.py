"""Dedicated Workflow Engine for the Candidate Workflow Management System.

Enforces:
- Three states: pending, open, closed (closed is terminal)
- Transition matrix: pending -> open, pending -> closed, open -> closed
- Role permissions:
  - requester: create (role='requester') and view own applications; no transition permission
  - recruiter: view all applications and perform allowed transitions
  - viewer: read-only access
  - owner & agent: restricted (view own scoped records only; no create/edit/transition)
- Audit records with application_id, previous_status, new_status, acting_demo_role, timestamp, result
"""

from __future__ import annotations

from dataclasses import asdict, dataclass
from datetime import datetime, timezone
from typing import Any

APPLICATION_ROLES: tuple[str, ...] = ("owner", "agent", "requester")
REVIEWER_ROLES: tuple[str, ...] = ("recruiter", "viewer")
ALL_ACTOR_ROLES: tuple[str, ...] = (
    "requester",
    "recruiter",
    "viewer",
    "owner",
    "agent",
)
STATUSES: tuple[str, ...] = ("pending", "open", "closed")
TERMINAL_STATUSES: frozenset[str] = frozenset({"closed"})

STATUS_PROGRESS: dict[str, dict[str, Any]] = {
    "pending": {"step": 1, "total_steps": 3, "label": "Pending Triage", "percent": 33},
    "open": {"step": 2, "total_steps": 3, "label": "Open Review", "percent": 67},
    "closed": {"step": 3, "total_steps": 3, "label": "Closed", "percent": 100},
}

ROLE_METADATA: dict[str, dict[str, Any]] = {
    "requester": {
        "category": "candidate",
        "label": "Candidate (Requester)",
        "description": "Candidate-facing role. Can create synthetic requester applications and view own applications. No transition permission.",
        "is_read_only": False,
        "restricted": False,
    },
    "recruiter": {
        "category": "reviewer",
        "label": "Recruiter (Reviewer)",
        "description": "Can view all applications and perform allowed transitions (pending -> open, pending -> closed, open -> closed).",
        "is_read_only": False,
        "restricted": False,
    },
    "viewer": {
        "category": "reviewer",
        "label": "Viewer (Read-Only)",
        "description": "Read-only observer. Can view all applications, history, and validation evidence; all mutations are denied.",
        "is_read_only": True,
        "restricted": False,
    },
    "owner": {
        "category": "candidate",
        "label": "Owner (Restricted)",
        "description": "Restricted until meaning is confirmed. Can view owner-scoped records only; no create, edit, or transition permissions.",
        "is_read_only": True,
        "restricted": True,
    },
    "agent": {
        "category": "candidate",
        "label": "Agent (Restricted)",
        "description": "Restricted until meaning is confirmed. Can view agent-scoped records only; no create, edit, or transition permissions.",
        "is_read_only": True,
        "restricted": True,
    },
}

# Authoritative state-transition matrix: (current_status, target_status) -> permitted acting roles
ALLOWED_TRANSITIONS: dict[tuple[str, str], frozenset[str]] = {
    ("pending", "open"): frozenset({"recruiter"}),
    ("pending", "closed"): frozenset({"recruiter"}),
    ("open", "closed"): frozenset({"recruiter"}),
}


class WorkflowError(Exception):
    """Structured domain error mapped to HTTP status codes."""

    def __init__(self, status_code: int, code: str, message: str, details: dict[str, Any] | None = None) -> None:
        super().__init__(message)
        self.status_code = status_code
        self.code = code
        self.message = message
        self.details = details or {}

    def to_dict(self) -> dict[str, Any]:
        return {
            "error": {
                "code": self.code,
                "message": self.message,
                "details": self.details,
            }
        }


@dataclass(frozen=True)
class AuditRecord:
    """Audit trail entry with all required fields."""

    application_id: str
    previous_status: str | None
    new_status: str | None
    acting_demo_role: str
    timestamp: str
    result: str  # "ALLOWED" or "REJECTED"
    reason: str
    action: str = "STATUS_TRANSITION"

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


@dataclass(frozen=True)
class TransitionResult:
    """Result returned by WorkflowEngine.evaluate_transition."""

    allowed: bool
    application_id: str
    previous_status: str
    new_status: str
    audit_record: AuditRecord
    error: WorkflowError | None = None


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


class WorkflowEngine:
    """Dedicated workflow engine enforcing states, transition matrix, role permissions, and audit history."""

    def __init__(self) -> None:
        self.states = STATUSES
        self.terminal_states = TERMINAL_STATUSES
        self.transition_matrix = ALLOWED_TRANSITIONS
        self.history: list[AuditRecord] = []

    def get_scoped_role_filter(self, actor_role: str) -> str | None:
        """Return None for global read access (recruiter, viewer), else actor_role scope."""
        if actor_role in {"recruiter", "viewer"}:
            return None
        return actor_role

    def can_read_application(self, actor_role: str, record_role: str) -> None:
        scope = self.get_scoped_role_filter(actor_role)
        if scope is not None and record_role != scope:
            raise WorkflowError(
                403,
                "FORBIDDEN_RECORD_ACCESS",
                f"Role '{actor_role}' is only permitted to view '{scope}' applications.",
                {"actor_role": actor_role, "record_role": record_role},
            )

    def can_create_application(self, actor_role: str, requested_role: str) -> None:
        if actor_role != "requester":
            raise WorkflowError(
                403,
                "FORBIDDEN_ROLE_ACTION",
                f"Role '{actor_role}' is not permitted to create applications. Only 'requester' may submit.",
                {"actor_role": actor_role, "permitted_roles": ["requester"]},
            )
        if requested_role != "requester":
            raise WorkflowError(
                403,
                "FORBIDDEN_ROLE_SPOOF",
                "Requester can only create applications with role='requester'.",
                {"actor_role": actor_role, "requested_role": requested_role},
            )

    def can_manage_record(self, actor_role: str) -> None:
        if actor_role != "recruiter":
            raise WorkflowError(
                403,
                "FORBIDDEN_ROLE_ACTION",
                f"Role '{actor_role}' is not permitted to modify records. Only 'recruiter' is permitted.",
                {"actor_role": actor_role, "permitted_roles": ["recruiter"]},
            )

    def get_permitted_actions(self, current_status: str, actor_role: str) -> dict[str, Any]:
        """Compute permitted actions for UI consistency from the authoritative transition matrix."""
        transitions: list[dict[str, str]] = []
        if current_status not in self.terminal_states:
            for (from_status, to_status), actors in self.transition_matrix.items():
                if from_status == current_status and actor_role in actors:
                    label = "Move to Open Review" if to_status == "open" else "Close Application"
                    transitions.append({"to_status": to_status, "label": label})

        return {
            "actor_role": actor_role,
            "can_create": actor_role == "requester",
            "can_edit_notes": actor_role == "recruiter" and current_status not in self.terminal_states,
            "can_reassign_reviewer": actor_role == "recruiter" and current_status not in self.terminal_states,
            "allowed_transitions": sorted(transitions, key=lambda item: item["to_status"]),
        }

    def evaluate_transition(
        self,
        application_id: str,
        current_status: str,
        target_status: Any,
        actor_role: Any,
        reason: str = "",
        timestamp: str | None = None,
    ) -> TransitionResult:
        """Check current state, transition validity, and role permission; always emit an AuditRecord."""
        ts = timestamp or _utc_now_iso()
        actor_str = actor_role.strip() if isinstance(actor_role, str) else ""
        target_str = target_status.strip() if isinstance(target_status, str) else ""

        def reject(status_code: int, code: str, message: str, details: dict[str, Any] | None = None) -> TransitionResult:
            audit = AuditRecord(
                application_id=application_id,
                previous_status=current_status,
                new_status=target_str or None,
                acting_demo_role=actor_str or "unknown",
                timestamp=ts,
                result="REJECTED",
                reason=message,
            )
            self.history.append(audit)
            return TransitionResult(
                allowed=False,
                application_id=application_id,
                previous_status=current_status,
                new_status=current_status,
                audit_record=audit,
                error=WorkflowError(status_code, code, message, details),
            )

        # 1. Validate actor role
        if not actor_str or actor_str not in ALL_ACTOR_ROLES:
            return reject(
                400,
                "INVALID_ACTOR_ROLE",
                f"Invalid acting demo role '{actor_str}'. Allowed roles: {', '.join(ALL_ACTOR_ROLES)}.",
                {"actor_role": actor_str},
            )

        # 2. Check current state before every transition
        if current_status not in self.states:
            return reject(
                400,
                "INVALID_CURRENT_STATE",
                f"Current status '{current_status}' is not a valid workflow state.",
                {"current_status": current_status},
            )

        # 3. Validate target status presence and enum
        if not target_str:
            return reject(
                400,
                "MISSING_TARGET_STATUS",
                "Target status is required and cannot be empty.",
                {"field": "status"},
            )
        if target_str not in self.states:
            return reject(
                400,
                "INVALID_STATUS",
                f"Invalid status '{target_str}'. Allowed statuses: {', '.join(self.states)}.",
                {"status": target_str, "allowed": list(self.states)},
            )

        # 4. Reject transitions from terminal 'closed' state
        if current_status in self.terminal_states:
            return reject(
                400,
                "TERMINAL_STATE_CLOSED",
                f"Cannot transition from terminal state 'closed' to '{target_str}'.",
                {"from_status": current_status, "to_status": target_str},
            )

        # 5. Reject self-transitions and disallowed matrix transitions
        if current_status == target_str:
            return reject(
                400,
                "INVALID_STATUS_TRANSITION",
                f"Application is already in '{current_status}'; self-transitions are not allowed.",
                {"from_status": current_status, "to_status": target_str},
            )

        permitted_roles = self.transition_matrix.get((current_status, target_str))
        if permitted_roles is None:
            return reject(
                400,
                "INVALID_STATUS_TRANSITION",
                (
                    f"Transition '{current_status}' -> '{target_str}' is not allowed. "
                    "Allowed transitions: pending -> open, pending -> closed, open -> closed."
                ),
                {"from_status": current_status, "to_status": target_str},
            )

        # 6. Check acting user's permission before executing transition
        if actor_str not in permitted_roles:
            restricted_note = (
                " Roles 'owner' and 'agent' are restricted until their meaning is confirmed."
                if actor_str in {"owner", "agent"}
                else ""
            )
            return reject(
                403,
                "FORBIDDEN_TRANSITION",
                (
                    f"Role '{actor_str}' does not have permission to transition "
                    f"'{current_status}' -> '{target_str}'.{restricted_note}"
                ),
                {
                    "actor_role": actor_str,
                    "from_status": current_status,
                    "to_status": target_str,
                    "permitted_roles": sorted(permitted_roles),
                },
            )

        # 7. Transition allowed
        audit = AuditRecord(
            application_id=application_id,
            previous_status=current_status,
            new_status=target_str,
            acting_demo_role=actor_str,
            timestamp=ts,
            result="ALLOWED",
            reason=reason.strip() if reason else f"Transitioned from {current_status} to {target_str}",
        )
        self.history.append(audit)
        return TransitionResult(
            allowed=True,
            application_id=application_id,
            previous_status=current_status,
            new_status=target_str,
            audit_record=audit,
            error=None,
        )

    def export_matrix_metadata(self) -> dict[str, Any]:
        """Serialize transition and role permission matrix for API & frontend consistency."""
        return {
            "states": list(self.states),
            "terminal_states": sorted(self.terminal_states),
            "transitions": [
                {
                    "from_status": from_s,
                    "to_status": to_s,
                    "permitted_roles": sorted(actors),
                }
                for (from_s, to_s), actors in self.transition_matrix.items()
            ],
            "restricted_roles": ["owner", "agent"],
        }


default_engine = WorkflowEngine()
