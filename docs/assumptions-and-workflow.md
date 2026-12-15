# Candidate Workflow, Schema & Input Assumptions

> **Project Context**: Simulated recruitment portal project (`CURRICULUM V2 / TASK 01`). All records and actors are **synthetic** practice inputs—not a real client engagement, production system, or real candidate data.

---

## 1. Original Input Inventory (Preserved Unmodified)

| File | Purpose | Records / Rows | Notes |
|---|---|---|---|
| `practice-data.csv` | Primary practice input | 24 records, 5 fields | `APPLICATION-0001` through `APPLICATION-0024` |
| `mock-input.json` | JSON mirror of practice input | 24 objects, 5 fields | 0 differences vs. `practice-data.csv` |
| `data-dictionary.csv` | Field specification | 5 field definitions | Defines field names, examples, meanings/units |
| `validation-template.csv` | Test evidence template | 3 baseline cases (`T01`–`T03`) | Columns: `test_id,test_case,expected,observed,pass_fail,evidence` |

Original files are **never modified in place**. All runtime mutations operate on a separate working SQLite database (`output/workflow.db`) and exported working files (`output/working-applications.csv`, `output/working-applications.json`, `output/validation-results.csv`).

---

## 2. Input Fields & Data Dictionary Mapping

| Field | Dictionary Meaning / Unit | Practice Values Observed | Handling Rule |
|---|---|---|---|
| `application_id` | Synthetic identifier; preserve as text | `APPLICATION-0001` .. `APPLICATION-0024` | Primary key text; unique; must match `^APPLICATION-[0-9]{4,}$` (or non-empty synthetic ID for new records) |
| `role` | Role; fictional practice value | `owner` (10), `agent` (8), `requester` (6) | Strict enum: `owner`, `agent`, `requester` |
| `status` | Status; fictional practice value | `pending` (10), `open` (9), `closed` (5) | Strict enum: `pending`, `open`, `closed` |
| `submitted_date` | ISO date/time | `Submitted Date 1`..`Submitted Date 5` | **Preserve synthetic label verbatim** on seed records without inventing calendar dates; accept ISO-8601 date/datetime strings or `Submitted Date <N>` on new synthetic entries |
| `reviewer_role` | Reviewer role; fictional practice value | `recruiter` (15), `viewer` (9) | Strict enum: `recruiter`, `viewer` |

**No silent value replacement**: Missing, `null`, or blank required fields are explicitly rejected with `422 Unprocessable Entity` rather than being silently defaulted.

---

## 3. Documented Assumptions on Roles & Semantics

Because `data-dictionary.csv` marks `role`, `status`, and `reviewer_role` as `"fictional practice value"` without prose definitions, the confirmed prototype rules are:

1. **Application-side `role` values**:
   - **`requester`**: Candidate-facing role; can create synthetic `requester` applications and view own (`role = 'requester'`) applications. No transition permission.
   - **`owner`**: Restricted until domain meaning is confirmed; can view `owner`-scoped records only, with no create or status-transition permission.
   - **`agent`**: Restricted until domain meaning is confirmed; can view `agent`-scoped records only, with no create or status-transition permission.
2. **Reviewer-side `reviewer_role` values**:
   - **`recruiter`**: Active reviewer who can view all applications, perform allowed status transitions (`pending -> open`, `pending -> closed`, `open -> closed`), update notes, reassign `reviewer_role`, and trigger CSV/JSON imports.
   - **`viewer`**: Read-only stakeholder/observer who can inspect all applications, statuses, exports, and audit history, but **cannot** mutate data or change application statuses.
3. **Simulated Demo Identity Disclaimer**:
   - Role selection in the UI calls `POST /api/auth/demo-login`, which issues a server-signed HMAC-SHA256 demo token (`Authorization: Bearer <token>`).
   - This represents **simulated demo identity** for prototype demonstration only—not production authentication.
   - Backend middleware verifies the token signature and maps the identity to its server-side role; role claims sent directly in frontend request bodies or unverified headers are never trusted.

---

## 4. State Machine & Transition Permissions

### Allowed Transitions

| From | To | Permitted `actor_role` Values | Notes |
|---|---|---|---|
| *(new)* | `pending` | `requester` | New `requester` intake (`owner`, `agent`, `recruiter`, `viewer` return `403`) |
| `pending` | `open` | `recruiter` | Triage / move into active review |
| `pending` | `closed` | `recruiter` | Reject / close at intake |
| `open` | `closed` | `recruiter` | Final decision / close active review |

### Rejected Transitions & Error Codes

| Attempt | HTTP Status | Reason |
|---|---|---|
| `closed` -> `pending` or `closed` -> `open` | `400 Bad Request` | `closed` is terminal |
| `open` -> `pending` | `400 Bad Request` | Cannot regress active review to `pending` |
| `pending` -> `pending`, `open` -> `open`, `closed` -> `closed` | `400 Bad Request` | Self-transitions are disallowed |
| Any transition by `requester`, `viewer`, `owner`, or `agent` | `403 Forbidden` | Only `recruiter` has transition permission |
| Unknown `application_id` | `404 Not Found` | Application does not exist |
| Missing/empty required fields or invalid enum/date | `400 Bad Request` | Strict validation without silent defaults |
| Missing or tampered Bearer token | `401 Unauthorized` | Server-signed simulated session token required |

---

## 5. Original-to-Output Workflow

```text
Original Inputs (Read-Only)
  ├── practice-data.csv (24 synthetic records)
  ├── mock-input.json (24 matching records)
  ├── data-dictionary.csv (5 field definitions)
  └── validation-template.csv (T01-T03 template)
           │
           ▼  [backend/db.py seed importer — no silent defaults]
Working Database (output/workflow.db)
  ├── applications (5 core fields + synthetic flag + timestamps)
  └── application_audit_logs (immutable status & action trail)
           │
           ▼  [backend/server.py REST API + RBAC enforcement]
React + Vite Portal (frontend/) & Working Exports (output/)
  ├── output/working-applications.csv
  ├── output/working-applications.json
  └── output/validation-results.csv (observed T01-T04 evidence)
```

---

## 6. Known Limitations

- Demo role switching uses an explicit `X-Actor-Role` header rather than production identity tokens (OAuth/JWT) and per-user ownership IDs (`practice-data.csv` contains role categories, not individual user IDs).
- `submitted_date` preserves `"Submitted Date 1"`–`"Submitted Date 5"` labels verbatim per assignment rules, so chronological sorting uses record sequence/insertion order alongside label matching rather than real calendar parsing for seed rows.
