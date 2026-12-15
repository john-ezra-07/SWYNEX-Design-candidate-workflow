# Candidate Workflow Management System

> **Curriculum V2 / Task 01 — Design Candidate Workflow (Simulated Practice Project)**  
> All application records (`APPLICATION-0001`–`APPLICATION-0024`), submission dates (`Submitted Date 1`–`Submitted Date 5`), and role selections are **synthetic practice data**. Simulated role switching uses server-signed prototype tokens (`POST /api/auth/demo-login`) and is **not** secure production authentication. No real candidate records, credentials, or production systems are used.

---

## 1. Project Overview

The **Candidate Workflow Management System** models a simulated recruitment portal where candidate applications progress through documented states (`pending` -> `open` -> `closed`) under strict backend-enforced role-based access control (RBAC), immutable audit logging, CSV/JSON dataset import/export, and automated validation (`T01`–`T03`).

---

## 2. Technologies Used

- **Backend (Primary)**: Node.js (`v26.15.0`), Express (`4.21.1`), built-in `node:sqlite` (`DatabaseSync`), `cors`, HMAC-SHA256 simulated session tokens (`node:crypto`), `node:test` + `node:assert/strict`.
- **Frontend**: React (`18.3.1`), React DOM (`18.3.1`), Vite (`5.4.11`), responsive CSS layout with accessible forms and ARIA landmarks.
- **Dataset Importer & Cross-Check Suite**: Python (`3.12+` / `3.15`), standard library (`csv`, `json`, `sqlite3`, `unittest`).
- **Database**: SQLite (`db/schema.sql`) with `PRAGMA foreign_keys = ON` and `CHECK` constraints.

---

## 3. Repository & Original-to-Output Workflow

### Original Input Files (Preserved Untouched)
- `data/original/practice-data.csv` (and root copy `practice-data.csv`) — 24 synthetic practice records, 5 fields
- `data/original/mock-input.json` (and root copy `mock-input.json`) — JSON mirror of the 24 synthetic records
- `data/original/data-dictionary.csv` (and root copy `data-dictionary.csv`) — 5 field definitions
- `validation-template.csv` — Baseline `T01`–`T03` validation template

### Original-to-Output Flow

```text
data/original/ (Read-Only Source Files)
  ├── practice-data.csv (24 records)
  ├── mock-input.json (24 matching records)
  └── data-dictionary.csv (5 fields)
          │
          ▼  [Dataset Importer: python -m backend.importer / server/src/importers/importData.js]
data/output/ & SQLite Working Store
  ├── data/output/applications-cleaned.csv (24 validated records, verbatim synthetic dates)
  ├── data/output/import-report.json (counts, duplicates, validation errors, JSON parity)
  └── output/workflow-node.db (SQLite working DB: applications + application_audit_logs)
          │
          ▼  [Express Backend API + React Portal + Validation Runner]
Final Output & Verification Artifacts
  ├── data/output/exported-applications.json (full working export via GET /api/export/json)
  ├── data/output/validation-results.csv (observed T01-T03 results)
  ├── docs/workflow.md (Candidate/Recruiter workflows, Mermaid diagram, permission matrix)
  ├── docs/schema.md (Database schema, constraints, relationships, API endpoints)
  ├── docs/validation-report.md (T01-T03 expected vs. observed report)
  └── docs/test-logs.txt (captured test execution logs)
```

---

## 4. Installation & Setup Instructions

### Prerequisites
- **Node.js 22.5+** (verified on `v26.15.0` with built-in `node:sqlite`) and **npm** *(use `npm.cmd` in Windows PowerShell if `npm.ps1` execution policy is restricted)*.
- **Python 3.12+** (optional, for running the standalone dataset importer CLI `backend/importer.py` and Python `unittest` suite).

### Install Dependencies

```powershell
cd d:\candidate-workflow\server
npm.cmd install

cd d:\candidate-workflow\frontend
npm.cmd install
```

---

## 5. How to Run Frontend and Backend

1. **Start the Node.js + Express Backend** (Terminal 1):
   ```powershell
   cd d:\candidate-workflow\server
   npm.cmd start
   ```
   Initializes `output/workflow-node.db` from `db/schema.sql`, seeds the 24 records from `data/original/practice-data.csv` if empty, writes `data/output/applications-cleaned.csv` and `data/output/import-report.json`, and listens on `http://127.0.0.1:8000`.

2. **Start the React + Vite Frontend** (Terminal 2):
   ```powershell
   cd d:\candidate-workflow\frontend
   npm.cmd run dev
   ```
   Open `http://localhost:5173`. Vite proxies `/api/*` requests to `http://127.0.0.1:8000`.

---

## 6. How to Import Data

- **Standalone CLI Importer** (reads `data/original/*` and outputs `data/output/applications-cleaned.csv` + `data/output/import-report.json` without altering source files):
  ```powershell
  cd d:\candidate-workflow
  python -m backend.importer
  ```
- **API Import Endpoints** (Express, `recruiter` token required):
  - `POST /api/import/csv`
  - `POST /api/import/json`
  - `POST /api/demo/reset` (resets working SQLite DB to the 24 original synthetic records)

---

## 7. How to Execute Tests

- **Node.js + Express Test Suite** (`6/6` passing):
  ```powershell
  cd d:\candidate-workflow\server
  npm.cmd test
  ```
- **Python Importer, Workflow Engine, Validation & End-to-End Tests** (`12/12` passing):
  ```powershell
  cd d:\candidate-workflow
  python -m unittest discover -s tests -v
  ```
- **Observed Logs**: Saved in [docs/test-logs.txt](file:///d:/candidate-workflow/docs/test-logs.txt) and summarized in [docs/validation-report.md](file:///d:/candidate-workflow/docs/validation-report.md).

---

## 8. Assumptions & Limitations

### Documented Assumptions
- **`requester`**: Candidate-facing role permitted to create `pending` applications (`role = 'requester'`) and view own applications; no status transition permissions.
- **`recruiter`**: Reviewer role permitted to view all applications, transition `pending -> open`, `pending -> closed`, `open -> closed`, update notes, and reassign `reviewer_role`.
- **`viewer`**: Read-only observer permitted to inspect all applications, history, validation results, and exports (`HTTP 403` on any mutation).
- **`owner` and `agent`**: Intentionally kept **restricted** (view own scoped records only; no create, edit, or transition permissions) until their business meaning is confirmed.
- **`closed` state**: Strictly terminal (`closed -> open` and `closed -> pending` return `HTTP 400`).
- **`submitted_date`**: Original placeholder labels (`"Submitted Date 1"`–`"Submitted Date 5"`) are preserved verbatim without converting them to invented calendar dates.

### Known Limitations
- **Simulated Identity**: `POST /api/auth/demo-login` issues server-signed prototype Bearer tokens for demo role switching and is not production authentication (OAuth/OIDC/per-user ownership IDs).
- **Frontend Production Bundle on Host**: While `frontend/` dependencies installed cleanly and `frontend/src/api/client.js` passed `node --check`, running `npm.cmd run build` (`vite build`) on this Windows host was blocked by a Windows Application Control policy preventing `node.exe` from loading `@rollup/rollup-win32-x64-msvc/rollup.win32-x64-msvc.node` (`ERR_DLOPEN_FAILED`).
- **Missing External Specification PDFs in Workspace Root**: `task-brief.pdf`, `learning-guide.pdf`, and `submission-checklist.pdf` were reviewed from user-provided attachments rather than stored inside the repository.

---

## 9. Documentation Index

- Workflow, state diagram & permission matrix: [docs/workflow.md](file:///d:/candidate-workflow/docs/workflow.md)
- Database schema, constraints & API endpoints: [docs/schema.md](file:///d:/candidate-workflow/docs/schema.md)
- Validation report (`T01`–`T03`): [docs/validation-report.md](file:///d:/candidate-workflow/docs/validation-report.md)
- Observed test execution logs: [docs/test-logs.txt](file:///d:/candidate-workflow/docs/test-logs.txt)
