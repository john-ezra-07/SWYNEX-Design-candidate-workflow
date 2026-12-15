-- Candidate Workflow Management System (Synthetic Practice Schema)
-- Preserves all 5 fields from data-dictionary.csv without altering original input files.

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS applications (
    application_id TEXT PRIMARY KEY CHECK (length(trim(application_id)) > 0),
    role TEXT NOT NULL CHECK (role IN ('owner', 'agent', 'requester')),
    status TEXT NOT NULL CHECK (status IN ('pending', 'open', 'closed')),
    submitted_date TEXT NOT NULL CHECK (length(trim(submitted_date)) > 0),
    reviewer_role TEXT NOT NULL CHECK (reviewer_role IN ('recruiter', 'viewer')),
    is_synthetic INTEGER NOT NULL DEFAULT 1 CHECK (is_synthetic IN (0, 1)),
    is_seed_record INTEGER NOT NULL DEFAULT 0 CHECK (is_seed_record IN (0, 1)),
    notes TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS application_audit_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    application_id TEXT NOT NULL REFERENCES applications(application_id) ON DELETE CASCADE,
    actor_role TEXT NOT NULL CHECK (actor_role IN ('owner', 'agent', 'requester', 'recruiter', 'viewer', 'system')),
    action TEXT NOT NULL CHECK (action IN ('IMPORT', 'CREATE', 'STATUS_TRANSITION', 'ASSIGN_REVIEWER', 'UPDATE_NOTES')),
    from_status TEXT CHECK (from_status IS NULL OR from_status IN ('pending', 'open', 'closed')),
    to_status TEXT,
    result TEXT NOT NULL DEFAULT 'ALLOWED' CHECK (result IN ('ALLOWED', 'REJECTED')),
    reason TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_applications_status ON applications(status);
CREATE INDEX IF NOT EXISTS idx_applications_role ON applications(role);
CREATE INDEX IF NOT EXISTS idx_applications_reviewer_role ON applications(reviewer_role);
CREATE INDEX IF NOT EXISTS idx_audit_application_id ON application_audit_logs(application_id);
