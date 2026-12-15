# Candidate Workflow Management System — Validation Report

> **Run Timestamp**: `2026-12-15T17:51:20Z`  
> **Validation Runner**: `backend/validation.py` (`run_validation_suite`) & `server/src/validation.js`  
> **CSV Results Artifact**: `data/output/validation-results.csv` (aligned with `validation-template.csv`)  
> **Captured Test Logs**: `docs/test-logs.txt`  
> **Node.js Express Test Command**: `npm.cmd --prefix server test` (`6/6 passing — 480ms`)  
> **Python Automated Test Command**: `python -m unittest discover -s tests -v` (`12/12 passing — 3.92s`)

---

## 1. Summary Table (`T01`–`T03`)

| Test ID | Test Case | Expected Result | Observed Result | Pass/Fail | Evidence |
|---|---|---|---|---|---|
| **`T01`** | Normal input | Import all 24 records from `practice-data.csv`; verify all 5 required fields, 24 unique text `application_id`s, and valid `role`/`status`/`reviewer_role` values. | Imported `24/24` records; `unique_ids=24`; `required_fields_ok=True`; `valid_enums=True`; `rejected=0`; `db_seeded=24`. | **PASS** | `headers=['application_id', 'role', 'status', 'submitted_date', 'reviewer_role']`; `roles=['agent', 'owner', 'requester']`; `statuses=['closed', 'open', 'pending']`; `reviewer_roles=['recruiter', 'viewer']`; `json_parity=True`. |
| **`T02`** | Missing or empty input | Empty CSV is rejected cleanly, record with missing `application_id` is rejected with an understandable error, and original input files remain unmodified. | Empty CSV rejected (`CSV file has no header row.`); CSV missing `application_id` rejected (`rejected=1: 'Required field 'application_id' is missing or empty; value not silently replaced.'`); API rejected (`HTTP 422 (MISSING_REQUIRED_FIELD): Field 'application_id' is required and cannot be null.`); `original_files_unmodified=True`. | **PASS** | SHA-256 before == after for `practice-data.csv` (`8471d7e6664c...`), `mock-input.json` (`670ba7a426fe...`), and `data-dictionary.csv` (`e796ef36cd78...`). |
| **`T03`** | Constraint violation | Backend rejects invalid status (HTTP `400`), unauthorized `viewer` status change (HTTP `403`), and invalid `closed -> open` transition (HTTP `400`), leaving application states unchanged. | Invalid status -> `HTTP 400 (INVALID_STATUS): Invalid status 'approved'. Allowed statuses: pending, open, closed.`; Viewer transition -> `HTTP 403 (FORBIDDEN_TRANSITION): Role 'viewer' does not have permission to transition 'pending' -> 'open'.`; `closed->open` -> `HTTP 400 (TERMINAL_STATE_CLOSED): Cannot transition from terminal state 'closed' to 'open'.` | **PASS** | Preserved DB statuses: `APPLICATION-0001=pending`, `APPLICATION-0002=pending`, `APPLICATION-0004=closed`; `REJECTED` audit entries recorded=`True`. |

---

## 2. Detailed Case Evidence

### `T01` — Normal Input
- **Source Inputs Verified**:
  - `data/original/practice-data.csv` (`24` records)
  - `data/original/mock-input.json` (`24` records, 1:1 parity `True`)
  - `data/original/data-dictionary.csv` (all 5 field declarations matched)
- **Checks Executed**:
  1. Ran `run_dataset_import` into an isolated temporary output directory and verified `total_input_records == 24`, `successfully_imported_records == 24`, `rejected_records == 0`, and `duplicate_records == 0`.
  2. Verified all 5 required column headers (`application_id`, `role`, `status`, `submitted_date`, `reviewer_role`) and non-empty string values on every row.
  3. Verified all `24` `application_id` values are unique text identifiers (`APPLICATION-0001`–`APPLICATION-0024`) and `submitted_date` placeholders (`"Submitted Date 1"`–`"Submitted Date 5"`) are preserved verbatim.
  4. Verified all observed enum sets match documented constraints (`role`: `agent`, `owner`, `requester`; `status`: `closed`, `open`, `pending`; `reviewer_role`: `recruiter`, `viewer`).
  5. Seeded an isolated SQLite database (`seed_database`) and confirmed `24` persisted rows.

### `T02` — Missing or Empty Input
- **Checks Executed**:
  1. Recorded pre-test SHA-256 checksums for all three files inside `data/original/`.
  2. Executed `run_dataset_import` on an empty CSV (`""`): raised `ValueError("CSV file has no header row.")`.
  3. Executed `run_dataset_import` on a CSV record with a missing `application_id` (`,requester,pending,Submitted Date 1,recruiter`): rejected `1` record, imported `0`, and logged `MISSING_OR_EMPTY_FIELD` (`"Required field 'application_id' is missing or empty; value not silently replaced."`).
  4. Executed `create_application` via the backend service with missing `application_id`: raised `WorkflowError` HTTP `422` (`MISSING_REQUIRED_FIELD`: `"Field 'application_id' is required and cannot be null."`).
  5. Recomputed SHA-256 checksums for `data/original/*` and verified zero modifications.

### `T03` — Constraint Violation
- **Checks Executed** (against an isolated SQLite database seeded with all 24 records):
  1. **Invalid status**: `recruiter` attempted `APPLICATION-0001` transition to `"approved"` -> rejected with `HTTP 400 (INVALID_STATUS): Invalid status 'approved'. Allowed statuses: pending, open, closed.`
  2. **Unauthorized `viewer` transition**: `viewer` attempted `APPLICATION-0002` transition `pending -> open` -> rejected with `HTTP 403 (FORBIDDEN_TRANSITION): Role 'viewer' does not have permission to transition 'pending' -> 'open'.`
  3. **Invalid terminal transition (`closed -> open`)**: `recruiter` attempted `APPLICATION-0004` (`closed`) transition to `open` -> rejected with `HTTP 400 (TERMINAL_STATE_CLOSED): Cannot transition from terminal state 'closed' to 'open'.`
  4. Verified `APPLICATION-0001` remained `pending`, `APPLICATION-0002` remained `pending`, `APPLICATION-0004` remained `closed`, and each rejected attempt created an audit log entry with `result = "REJECTED"`.

---

## 3. Supporting Automated Test Execution (Observed Logs in `docs/test-logs.txt`)

1. **Node.js + Express + `node:sqlite` Suite** (`npm.cmd --prefix d:\candidate-workflow\server test`): **`6/6` passed (`0` failed)**
   - Rejects missing/forged tokens (`401`) and ignores spoofed client role claims (`403`)
   - Enforces role visibility and CRUD permissions (`requester`, `recruiter`, `viewer`, `owner`, `agent`)
   - Enforces all allowed/invalid status transitions (`pending->open`, `pending->closed`, `open->closed`, terminal `closed`)
   - Rejects missing/empty/malformed inputs (`400`)
   - Verifies CSV/JSON import, CSV/JSON export, and `T01`–`T03` validation
   - Completes full 6-step `Candidate -> Recruiter -> Candidate -> Viewer` user journey
2. **Python Test Suite** (`python -m unittest discover -s tests -v`): **`12/12` passed (`OK`)**
   - `tests/test_importer.py` (`2` tests): original 24-record import and negative rejection without silent defaults
   - `tests/test_user_journey.py` (`1` test): full 6-step Candidate/Recruiter/Viewer HTTP journey + CSV/JSON exports
   - `tests/test_validation.py` (`5` tests): live HTTP API `T01`–`T03`, search/filter, `/api/validation/run`, and source preservation
   - `tests/test_workflow_engine.py` (`4` tests): all 45 `(status × target × role)` combinations, restricted `owner`/`agent` checks, invalid/terminal transitions, and SQLite `ALLOWED`/`REJECTED` audit history

*(Note: Frontend `vite build` on this Windows host failed due to a Windows Application Control policy blocking `@rollup/rollup-win32-x64-msvc/rollup.win32-x64-msvc.node`; API client syntax checked cleanly with `node --check`.)*
