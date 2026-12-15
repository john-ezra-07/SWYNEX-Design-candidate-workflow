# Database Schema & REST API Specification

This document describes the SQLite schema (`db/schema.sql`), field definitions, constraints, table relationships, and REST API endpoints for the **Candidate Workflow Management System**.

---

## 1. Entity-Relationship Overview

```mermaid
erDiagram
    APPLICATIONS ||--o{ APPLICATION_AUDIT_LOGS : "has history"
    APPLICATIONS {
        TEXT application_id PK "Synthetic ID (e.g. APPLICATION-0001)"
        TEXT role "owner | agent | requester"
        TEXT status "pending | open | closed"
        TEXT submitted_date "Preserved verbatim (e.g. Submitted Date 1) or ISO-8601"
        TEXT reviewer_role "recruiter | viewer"
        INTEGER is_synthetic "1 (true)"
        INTEGER is_seed_record "1 = imported seed, 0 = API created"
        TEXT notes "Optional synthetic notes"
        TEXT created_at "UTC ISO-8601 timestamp"
        TEXT updated_at "UTC ISO-8601 timestamp"
    }
    APPLICATION_AUDIT_LOGS {
        INTEGER id PK "Autoincrement"
        TEXT application_id FK "References applications(application_id)"
        TEXT actor_role "owner | agent | requester | recruiter | viewer | system"
        TEXT action "IMPORT | CREATE | STATUS_TRANSITION | ASSIGN_REVIEWER | UPDATE_NOTES"
        TEXT from_status "pending | open | closed | NULL"
        TEXT to_status "Requested or resulting status"
        TEXT result "ALLOWED | REJECTED"
        TEXT reason "Outcome or validation failure explanation"
        TEXT created_at "UTC ISO-8601 timestamp"
    }
```

---

## 2. Database Tables (`db/schema.sql`)

### Table 1: `applications`

Preserves all 5 original fields from `data/original/data-dictionary.csv` plus operational metadata.

| Column | SQLite Type | Constraints | Description |
|---|---|---|---|
| `application_id` | `TEXT` | `PRIMARY KEY`, `CHECK (length(trim(application_id)) > 0)` | Synthetic identifier preserved as text (e.g. `APPLICATION-0001`). |
| `role` | `TEXT` | `NOT NULL`, `CHECK (role IN ('owner', 'agent', 'requester'))` | Application role from observed practice values. |
| `status` | `TEXT` | `NOT NULL`, `CHECK (status IN ('pending', 'open', 'closed'))` | Current workflow state. |
| `submitted_date` | `TEXT` | `NOT NULL`, `CHECK (length(trim(submitted_date)) > 0)` | Preserved verbatim (`Submitted Date 1`–`Submitted Date 5`) or ISO-8601 on new submissions. |
| `reviewer_role` | `TEXT` | `NOT NULL`, `CHECK (reviewer_role IN ('recruiter', 'viewer'))` | Assigned reviewer role. |
| `is_synthetic` | `INTEGER` | `NOT NULL DEFAULT 1`, `CHECK (is_synthetic IN (0, 1))` | Synthetic data flag (`1`). |
| `is_seed_record` | `INTEGER` | `NOT NULL DEFAULT 0`, `CHECK (is_seed_record IN (0, 1))` | Protects original 24 seed records from deletion. |
| `notes` | `TEXT` | `NOT NULL DEFAULT ''` | Optional synthetic review notes. |
| `created_at` | `TEXT` | `NOT NULL` | UTC ISO-8601 creation/import timestamp. |
| `updated_at` | `TEXT` | `NOT NULL` | UTC ISO-8601 last update timestamp. |

### Table 2: `application_audit_logs`

Immutable log capturing imports, creations, updates, and both `ALLOWED` and `REJECTED` status transition attempts.

| Column | SQLite Type | Constraints | Description |
|---|---|---|---|
| `id` | `INTEGER` | `PRIMARY KEY AUTOINCREMENT` | Surrogate event ID. |
| `application_id` | `TEXT` | `NOT NULL`, `REFERENCES applications(application_id) ON DELETE CASCADE` | Foreign key linking to `applications`. |
| `actor_role` | `TEXT` | `NOT NULL`, `CHECK (actor_role IN ('owner', 'agent', 'requester', 'recruiter', 'viewer', 'system'))` | Acting demo role (exposed as `acting_demo_role` and `actor_role`). |
| `action` | `TEXT` | `NOT NULL`, `CHECK (action IN ('IMPORT', 'CREATE', 'STATUS_TRANSITION', 'ASSIGN_REVIEWER', 'UPDATE_NOTES'))` | Event type. |
| `from_status` | `TEXT` | `CHECK (from_status IS NULL OR from_status IN ('pending', 'open', 'closed'))` | Status before the event (`previous_status`). |
| `to_status` | `TEXT` | *(nullable text)* | Requested/resulting status (`new_status`). Nullable/unconstrained so invalid rejected target values can be audited safely. |
| `result` | `TEXT` | `NOT NULL DEFAULT 'ALLOWED'`, `CHECK (result IN ('ALLOWED', 'REJECTED'))` | Workflow engine decision outcome. |
| `reason` | `TEXT` | `NOT NULL DEFAULT ''` | Explanation or rejection message. |
| `created_at` | `TEXT` | `NOT NULL` | UTC ISO-8601 event timestamp (`timestamp`). |

### Indexes & Foreign Key Enforcement
- `PRAGMA foreign_keys = ON;` enabled on every SQLite connection.
- `idx_applications_status` on `applications(status)`
- `idx_applications_role` on `applications(role)`
- `idx_applications_reviewer_role` on `applications(reviewer_role)`
- `idx_audit_application_id` on `application_audit_logs(application_id)`

---

## 3. REST API Endpoints

### Authentication Model (Simulated Demo Identity)
- All `/api/applications*`, `/api/import/*`, `/api/export/*`, `/api/validation*`, and `/api/demo/reset` routes require `Authorization: Bearer <token>` obtained from `POST /api/auth/demo-login`.
- Tokens are HMAC-SHA256 signed by the backend against server-side `DEMO_IDENTITIES`. Client-supplied role overrides in request bodies are ignored.

### Endpoint Reference

| Method | Path | Auth Required | Permitted Roles | Purpose & Status Codes |
|---|---|---|---|---|
| `GET` | `/api/health` | No | Public | Returns service health, runtime, and total SQLite record count (`200`). |
| `GET` | `/api/meta` | No | Public | Returns roles metadata, statuses, `workflow_matrix`, `demo_identities`, and demo auth disclaimer (`200`). |
| `POST` | `/api/auth/demo-login` | No | Public | Issues HMAC-signed simulated identity token for `{ identity_id }` or `{ role }` (`200`, `400`). |
| `GET` | `/api/applications` | Yes | All demo roles | Lists applications (`recruiter`/`viewer`: all; `requester`/`owner`/`agent`: scoped to own role). Filters: `status`, `role`, `reviewer_role`, `q` (`200`, `400`, `401`). |
| `GET` | `/api/applications/:id` | Yes | All demo roles | Returns all 5 core fields, `progress`, `permitted_actions`, and `history` (`200`, `401`, `403` outside role scope, `404` unknown ID). |
| `POST` | `/api/applications` | Yes | `requester` only | Creates new `pending` synthetic application (`201`, `400` validation error, `401`, `403` non-requester, `409` duplicate ID). |
| `PATCH` | `/api/applications/:id/status` | Yes | `recruiter` only | Evaluates transition via `WorkflowEngine`, logs `ALLOWED`/`REJECTED` audit row (`200`, `400` invalid transition/terminal `closed`, `401`, `403` unauthorized role, `404` unknown ID). |
| `PATCH` | `/api/applications/:id/reviewer` | Yes | `recruiter` only | Reassigns `reviewer_role` on non-closed applications (`200`, `400`, `401`, `403`, `404`). |
| `PATCH` | `/api/applications/:id/notes` | Yes | `recruiter` only | Updates `notes` on non-closed applications (`200`, `400`, `401`, `403`, `404`). |
| `DELETE` | `/api/applications/:id` | Yes | `recruiter` only | Deletes non-seed synthetic records (`200`, `400` if seed record, `401`, `403`, `404`). |
| `GET` | `/api/applications/:id/history` | Yes | All demo roles | Returns audit history entries with `previous_status`, `new_status`, `acting_demo_role`, `timestamp`, `result` (`200`, `401`, `403`, `404`). |
| `POST` | `/api/import/csv` | Yes | `recruiter` only | Imports CSV records (`data/original/practice-data.csv` or payload) (`200`, `400`, `401`, `403`). |
| `POST` | `/api/import/json` | Yes | `recruiter` only | Imports JSON records (`data/original/mock-input.json` or payload) (`200`, `400`, `401`, `403`). |
| `GET` | `/api/export/csv` | Yes | All demo roles | Downloads role-scoped applications as `text/csv` (`200`, `401`). |
| `GET` | `/api/export/json` | Yes | All demo roles | Exports role-scoped applications as JSON (`200`, `401`). |
| `GET` | `/api/validation` | Yes | All demo roles | Returns latest `T01`–`T03` validation suite report (`200`, `401`). |
| `POST` | `/api/validation/run` | Yes | All demo roles | Re-runs `T01`–`T03` against an isolated DB and writes `data/output/validation-results.csv` (`200`, `401`). |
| `POST` | `/api/demo/reset` | Yes | All demo roles | Resets working SQLite DB back to the 24 original synthetic records (`200`, `401`). |
