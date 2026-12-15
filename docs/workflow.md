# Candidate Workflow & Engine Specification

This document defines the **Candidate Workflow**, **Recruiter Workflow**, **State Transition Diagram**, **Permission Matrix**, and **Original-to-Output Workflow** for the simulated **Candidate Workflow Management System**.

---

## 1. Candidate Workflow (`requester`)

1. **Simulated Role Sign-In**: The user selects `Candidate (Requester)` on the Demo Role Login page (`POST /api/auth/demo-login` with `{ "role": "requester" }`), receiving a server-signed simulated session token.
2. **Submit Application (`pending`)**: On the Candidate Dashboard, the candidate fills out `application_id` (unique text), `role` (`requester`), `submitted_date` (synthetic label or ISO-8601), `reviewer_role`, and optional `notes`, submitting `POST /api/applications`.
   - Backend validates all required fields without silent value replacement and creates the record in `pending` status (`Step 1/3`, `33%`).
3. **Track Progress**: The candidate views their server-scoped `requester` applications (`GET /api/applications`) and opens Application Details (`GET /api/applications/:id`) to monitor status updates (`pending` -> `open` -> `closed`) and full audit history.
4. **Restricted Transitions**: Candidate roles (`requester`, as well as restricted `owner` and `agent` roles) cannot move applications between workflow states; any transition attempt returns `HTTP 403` and logs a `REJECTED` audit entry.

---

## 2. Recruiter Workflow (`recruiter`) & Read-Only Observer (`viewer`)

1. **Simulated Role Sign-In**: The recruiter signs in as `recruiter` via `POST /api/auth/demo-login` (`viewer` signs in for read-only inspection).
2. **Queue Review & Filtering**: On the Recruiter Dashboard, the recruiter views all SQLite applications (`24` initial synthetic records + any created entries), searches by `application_id`, and filters by `status` and `role`.
3. **Triage (`pending` -> `open`)**: The recruiter advances a `pending` application into active review (`PATCH /api/applications/:id/status` with `{ "status": "open" }`), updating progress to `Step 2/3` (`67%`) and recording an `ALLOWED` audit entry.
4. **Review, Notes & Reviewer Assignment**: While an application is `pending` or `open`, the recruiter can update `notes` (`PATCH /api/applications/:id/notes`) and reassign `reviewer_role` between `recruiter` and `viewer` (`PATCH /api/applications/:id/reviewer`).
5. **Final Decision (`open` -> `closed` or `pending` -> `closed`)**: The recruiter transitions the application to `closed` (`Step 3/3`, `100%`). Because `closed` is terminal, any subsequent transition out of `closed` is rejected with `HTTP 400`.
6. **Read-Only `viewer` Guard**: A `viewer` can inspect all applications, audit history, validation results, and exports, but receives `HTTP 403` on all create, edit, and transition endpoints.

---

## 3. Application States & State Transition Diagram

| State | Progress Step | Description | Terminal? |
|---|---|---|---|
| `pending` | Step 1 of 3 (`33%`) | Initial intake state awaiting recruiter triage. | No |
| `open` | Step 2 of 3 (`67%`) | Active recruitment screening/review triggered by `recruiter`. | No |
| `closed` | Step 3 of 3 (`100%`) | Final completed or rejected state; no outgoing transitions allowed. | **Yes** |

```mermaid
stateDiagram-v2
    [*] --> pending : "Create application (requester only)"
    pending --> open : "Triage to open (recruiter only)"
    pending --> closed : "Close at intake (recruiter only)"
    open --> closed : "Close active review (recruiter only)"
    closed --> [*]
```

---

## 4. State Transition Matrix

Before executing any transition, the workflow engine checks:
1. **Current state check**: Verifies the application exists and reads its authoritative `status` from SQLite.
2. **Transition validity check**: Verifies `(current_status -> target_status)` is in the allowed matrix (rejecting self-transitions, `open -> pending`, and any transition out of `closed` with `HTTP 400`).
3. **Acting role permission check**: Verifies the server-verified acting demo role is authorized (`HTTP 403` otherwise).

| Current Status | Target Status | Permitted? | Allowed Acting Roles | Rejected Roles (`403 Forbidden`) | Invalid State Outcome (`400 Bad Request`) |
|---|---|---|---|---|---|
| `pending` | `open` | **Yes** | `recruiter` | `requester`, `viewer`, `owner`, `agent` | — |
| `pending` | `closed` | **Yes** | `recruiter` | `requester`, `viewer`, `owner`, `agent` | — |
| `open` | `closed` | **Yes** | `recruiter` | `requester`, `viewer`, `owner`, `agent` | — |
| `pending` | `pending` | **No** | — | — | Self-transition rejected |
| `open` | `open` | **No** | — | — | Self-transition rejected |
| `open` | `pending` | **No** | — | — | Backward regression rejected |
| `closed` | `pending` | **No** | — | — | `closed` is terminal |
| `closed` | `open` | **No** | — | — | `closed` is terminal |
| `closed` | `closed` | **No** | — | — | `closed` is terminal |

---

## 5. Role-Permission Matrix

`owner` and `agent` remain intentionally **restricted** (no creation, edit, or transition permissions) until their business meaning is confirmed.

| Capability | `requester` | `recruiter` | `viewer` | `owner` *(restricted)* | `agent` *(restricted)* |
|---|:---:|:---:|:---:|:---:|:---:|
| **View all applications** | No *(own `requester` only)* | Yes | Yes | No *(own `owner` only)* | No *(own `agent` only)* |
| **View application details & audit history** | Own `requester` records | Yes | Yes | Own `owner` records | Own `agent` records |
| **Create application (`pending`)** | **Yes** (`role='requester'`) | No (`403`) | No (`403`) | No (`403`) | No (`403`) |
| **Transition `pending -> open`** | No (`403`) | **Yes** | No (`403`) | No (`403`) | No (`403`) |
| **Transition `pending -> closed`** | No (`403`) | **Yes** | No (`403`) | No (`403`) | No (`403`) |
| **Transition `open -> closed`** | No (`403`) | **Yes** | No (`403`) | No (`403`) | No (`403`) |
| **Transition from `closed`** | No (`400`/`403`) | No (`400`) | No (`400`/`403`) | No (`400`/`403`) | No (`400`/`403`) |
| **Edit notes / reassign `reviewer_role`** | No (`403`) | **Yes** *(while not `closed`)* | No (`403`) | No (`403`) | No (`403`) |
| **Export CSV / JSON** | Own `requester` scope | All records | All records | Own `owner` scope | Own `agent` scope |

---

## 6. Original-to-Output Workflow

```text
Original Inputs (data/original/ — Read-Only, Preserved Untouched)
  ├── practice-data.csv (24 synthetic records, 5 fields)
  ├── mock-input.json (24 matching records)
  └── data-dictionary.csv (5 field definitions)
           │
           ▼  [Dataset Importer: backend/importer.py & server/src/importers/importData.js]
Validation & Working Persistence
  ├── data/output/applications-cleaned.csv (24 validated records, verbatim dates)
  ├── data/output/import-report.json (counts, duplicates, validation errors)
  └── output/workflow-node.db / output/workflow.db (SQLite: applications + audit_logs)
           │
           ▼  [Express / Python API + WorkflowEngine + React Portal]
Final Outputs & Evidence
  ├── data/output/exported-applications.json (full working export)
  └── data/output/validation-results.csv (T01-T03 observed results)
```

---

## 7. Audit History Fields & Frontend/Backend Sync

Every transition evaluation—whether **`ALLOWED`** or **`REJECTED`**—records:
- `application_id`
- `previous_status` (`from_status`)
- `new_status` (`to_status`)
- `acting_demo_role` (`actor_role`)
- `timestamp` (`created_at`, UTC ISO-8601)
- `result` (`ALLOWED` or `REJECTED`)

The backend (`server/src/workflowEngine.js` and `backend/workflow_engine.py`) is authoritative for all RBAC and transition checks; `GET /api/meta` and `permitted_actions` keep the React frontend UI aligned without relying on client-only permission checks.
