/**
 * Dedicated Workflow Engine for the Node.js + Express Candidate Workflow backend.
 *
 * Keeps exact parity with backend/workflow_engine.py:
 * - States: pending, open, closed (closed is terminal)
 * - Allowed transitions: pending->open, pending->closed, open->closed (recruiter only)
 * - Restricted roles: owner & agent have no create/edit/transition permissions until confirmed
 * - Audit record includes: application_id, previous_status, new_status, acting_demo_role, timestamp, result
 */

import { AppError } from "./errors.js";

export const APPLICATION_ROLES = ["owner", "agent", "requester"];
export const REVIEWER_ROLES = ["recruiter", "viewer"];
export const ALL_ACTOR_ROLES = ["requester", "recruiter", "viewer", "owner", "agent"];
export const STATUSES = ["pending", "open", "closed"];
export const TERMINAL_STATUSES = new Set(["closed"]);

export const STATUS_PROGRESS = {
  pending: { step: 1, total_steps: 3, label: "Pending Triage", percent: 33 },
  open: { step: 2, total_steps: 3, label: "Open Review", percent: 67 },
  closed: { step: 3, total_steps: 3, label: "Closed", percent: 100 },
};

export const ROLE_METADATA = {
  requester: {
    category: "candidate",
    label: "Candidate (Requester)",
    description: "Candidate-facing role. Can create synthetic requester applications and view own applications. No transition permission.",
    is_read_only: false,
    restricted: false,
  },
  recruiter: {
    category: "reviewer",
    label: "Recruiter (Reviewer)",
    description: "Can view all applications and perform allowed transitions (pending -> open, pending -> closed, open -> closed).",
    is_read_only: false,
    restricted: false,
  },
  viewer: {
    category: "reviewer",
    label: "Viewer (Read-Only)",
    description: "Read-only observer. Can view all applications, history, and validation evidence; all mutations are denied.",
    is_read_only: true,
    restricted: false,
  },
  owner: {
    category: "candidate",
    label: "Owner (Restricted)",
    description: "Restricted until meaning is confirmed. Can view owner-scoped records only; no create, edit, or transition permissions.",
    is_read_only: true,
    restricted: true,
  },
  agent: {
    category: "candidate",
    label: "Agent (Restricted)",
    description: "Restricted until meaning is confirmed. Can view agent-scoped records only; no create, edit, or transition permissions.",
    is_read_only: true,
    restricted: true,
  },
};

export const ALLOWED_TRANSITIONS = {
  "pending->open": new Set(["recruiter"]),
  "pending->closed": new Set(["recruiter"]),
  "open->closed": new Set(["recruiter"]),
};

function utcNowIso() {
  return new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
}

export class WorkflowEngine {
  constructor() {
    this.states = STATUSES;
    this.terminalStates = TERMINAL_STATUSES;
    this.transitionMatrix = ALLOWED_TRANSITIONS;
    this.history = [];
  }

  getScopedRoleFilter(actorRole) {
    if (actorRole === "recruiter" || actorRole === "viewer") {
      return null;
    }
    return actorRole;
  }

  assertCanReadApplication(actorRole, recordRole) {
    const scope = this.getScopedRoleFilter(actorRole);
    if (scope !== null && recordRole !== scope) {
      throw new AppError(
        403,
        "FORBIDDEN_RECORD_ACCESS",
        `Role '${actorRole}' is only permitted to view '${scope}' applications.`,
        { actor_role: actorRole, record_role: recordRole }
      );
    }
  }

  assertCanCreateApplication(actorRole, requestedRole) {
    if (actorRole !== "requester") {
      throw new AppError(
        403,
        "FORBIDDEN_ROLE_ACTION",
        `Role '${actorRole}' is not permitted to create applications. Only 'requester' may submit.`,
        { actor_role: actorRole, permitted_roles: ["requester"] }
      );
    }
    if (requestedRole !== "requester") {
      throw new AppError(
        403,
        "FORBIDDEN_ROLE_SPOOF",
        "Requester can only create applications with role='requester'.",
        { actor_role: actorRole, requested_role: requestedRole }
      );
    }
  }

  assertCanManageRecord(actorRole) {
    if (actorRole !== "recruiter") {
      throw new AppError(
        403,
        "FORBIDDEN_ROLE_ACTION",
        `Role '${actorRole}' is not permitted to modify or delete records. Only 'recruiter' is permitted.`,
        { actor_role: actorRole, permitted_roles: ["recruiter"] }
      );
    }
  }

  getPermittedActions(currentStatus, actorRole) {
    const allowedTransitions = [];
    if (!this.terminalStates.has(currentStatus)) {
      for (const [key, actors] of Object.entries(this.transitionMatrix)) {
        const [fromStatus, toStatus] = key.split("->");
        if (fromStatus === currentStatus && actors.has(actorRole)) {
          const label = toStatus === "open" ? "Move to Open Review" : "Close Application";
          allowedTransitions.push({ to_status: toStatus, label });
        }
      }
    }

    return {
      actor_role: actorRole,
      can_create: actorRole === "requester",
      can_edit_notes: actorRole === "recruiter" && !this.terminalStates.has(currentStatus),
      can_reassign_reviewer: actorRole === "recruiter" && !this.terminalStates.has(currentStatus),
      allowed_transitions: allowedTransitions,
    };
  }

  evaluateTransition({
    applicationId,
    currentStatus,
    targetStatus,
    actorRole,
    reason = "",
    timestamp = null,
  }) {
    const ts = timestamp || utcNowIso();
    const actorStr = typeof actorRole === "string" ? actorRole.trim() : "";
    const targetStr = typeof targetStatus === "string" ? targetStatus.trim() : "";

    const reject = (statusCode, code, message, details = {}) => {
      const auditRecord = {
        application_id: applicationId,
        previous_status: currentStatus,
        new_status: targetStr || null,
        acting_demo_role: actorStr || "unknown",
        timestamp: ts,
        result: "REJECTED",
        reason: message,
        action: "STATUS_TRANSITION",
      };
      this.history.push(auditRecord);
      return {
        allowed: false,
        application_id: applicationId,
        previous_status: currentStatus,
        new_status: currentStatus,
        auditRecord,
        error: new AppError(statusCode, code, message, details),
      };
    };

    if (!actorStr || !ALL_ACTOR_ROLES.includes(actorStr)) {
      return reject(
        400,
        "INVALID_ACTOR_ROLE",
        `Invalid acting demo role '${actorStr}'. Allowed roles: ${ALL_ACTOR_ROLES.join(", ")}.`,
        { actor_role: actorStr }
      );
    }

    if (!this.states.includes(currentStatus)) {
      return reject(
        400,
        "INVALID_CURRENT_STATE",
        `Current status '${currentStatus}' is not a valid workflow state.`,
        { current_status: currentStatus }
      );
    }

    if (!targetStr) {
      return reject(400, "MISSING_TARGET_STATUS", "Target status is required and cannot be empty.", {
        field: "status",
      });
    }

    if (!this.states.includes(targetStr)) {
      return reject(
        400,
        "INVALID_STATUS",
        `Invalid status '${targetStr}'. Allowed statuses: ${this.states.join(", ")}.`,
        { status: targetStr, allowed: this.states }
      );
    }

    if (this.terminalStates.has(currentStatus)) {
      return reject(
        400,
        "TERMINAL_STATE_CLOSED",
        `Cannot transition from terminal state 'closed' to '${targetStr}'.`,
        { from_status: currentStatus, to_status: targetStr }
      );
    }

    if (currentStatus === targetStr) {
      return reject(
        400,
        "INVALID_STATUS_TRANSITION",
        `Application is already '${currentStatus}'; self-transitions are not allowed.`,
        { from_status: currentStatus, to_status: targetStr }
      );
    }

    const key = `${currentStatus}->${targetStr}`;
    const permittedActors = this.transitionMatrix[key];
    if (!permittedActors) {
      return reject(
        400,
        "INVALID_STATUS_TRANSITION",
        `Transition '${currentStatus}' -> '${targetStr}' is not allowed. Allowed transitions: pending->open, pending->closed, open->closed.`,
        { from_status: currentStatus, to_status: targetStr }
      );
    }

    if (!permittedActors.has(actorStr)) {
      const restrictedNote =
        actorStr === "owner" || actorStr === "agent"
          ? " Roles 'owner' and 'agent' are restricted until their meaning is confirmed."
          : "";
      return reject(
        403,
        "FORBIDDEN_TRANSITION",
        `Role '${actorStr}' does not have permission to transition '${currentStatus}' -> '${targetStr}'.${restrictedNote}`,
        {
          actor_role: actorStr,
          from_status: currentStatus,
          to_status: targetStr,
          permitted_roles: Array.from(permittedActors),
        }
      );
    }

    const auditRecord = {
      application_id: applicationId,
      previous_status: currentStatus,
      new_status: targetStr,
      acting_demo_role: actorStr,
      timestamp: ts,
      result: "ALLOWED",
      reason: reason && reason.trim() ? reason.trim() : `Transitioned from ${currentStatus} to ${targetStr}`,
      action: "STATUS_TRANSITION",
    };
    this.history.push(auditRecord);
    return {
      allowed: true,
      application_id: applicationId,
      previous_status: currentStatus,
      new_status: targetStr,
      auditRecord,
      error: null,
    };
  }

  exportMatrixMetadata() {
    return {
      states: this.states,
      terminal_states: Array.from(this.terminalStates),
      transitions: Object.entries(this.transitionMatrix).map(([key, actors]) => {
        const [from_status, to_status] = key.split("->");
        return { from_status, to_status, permitted_roles: Array.from(actors) };
      }),
      restricted_roles: ["owner", "agent"],
    };
  }
}

export const defaultEngine = new WorkflowEngine();
