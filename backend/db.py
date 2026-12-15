"""SQLite persistence, practice-data importer, and working-copy exports."""

from __future__ import annotations

from contextlib import contextmanager
import csv
import json
import sqlite3
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Iterator

from backend.workflow import (
    APPLICATION_ROLES,
    REVIEWER_ROLES,
    STATUS_PROGRESS,
    STATUSES,
    WorkflowError,
    check_create_permission,
    check_notes_permission,
    check_reassign_permission,
    default_engine,
    get_permitted_actions,
    require_non_empty,
    validate_actor_role,
    validate_application_id,
    validate_enum,
    validate_submitted_date,
)

PROJECT_ROOT = Path(__file__).resolve().parent.parent
DEFAULT_SCHEMA_PATH = PROJECT_ROOT / "db" / "schema.sql"
DEFAULT_CSV_PATH = PROJECT_ROOT / "practice-data.csv"
DEFAULT_JSON_PATH = PROJECT_ROOT / "mock-input.json"
DEFAULT_OUTPUT_DIR = PROJECT_ROOT / "output"
DEFAULT_DB_PATH = DEFAULT_OUTPUT_DIR / "workflow.db"

CORE_FIELDS: tuple[str, ...] = (
    "application_id",
    "role",
    "status",
    "submitted_date",
    "reviewer_role",
)


def utc_now_iso() -> str:
    """Return current UTC timestamp in ISO-8601 format."""
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


@contextmanager
def get_connection(db_path: Path) -> Iterator[sqlite3.Connection]:
    """Open a SQLite connection with foreign keys, transactional commit/rollback, and guaranteed close."""
    db_path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(db_path))
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def init_db(db_path: Path = DEFAULT_DB_PATH, schema_path: Path = DEFAULT_SCHEMA_PATH) -> None:
    """Create tables and indexes from schema.sql and ensure audit result column exists."""
    schema_sql = schema_path.read_text(encoding="utf-8")
    with get_connection(db_path) as conn:
        conn.executescript(schema_sql)
        cols = {row["name"] for row in conn.execute("PRAGMA table_info(application_audit_logs)").fetchall()}
        if "result" not in cols:
            conn.execute(
                "ALTER TABLE application_audit_logs ADD COLUMN result TEXT NOT NULL DEFAULT 'ALLOWED'"
            )


def load_practice_records(
    csv_path: Path = DEFAULT_CSV_PATH,
    json_path: Path | None = DEFAULT_JSON_PATH,
) -> list[dict[str, str]]:
    """Read and validate the 24 original practice records without modifying source files."""
    if not csv_path.exists():
        raise FileNotFoundError(f"Practice CSV not found: {csv_path}")

    records: list[dict[str, str]] = []
    with csv_path.open("r", encoding="utf-8", newline="") as handle:
        reader = csv.DictReader(handle)
        if reader.fieldnames != list(CORE_FIELDS):
            raise ValueError(f"Unexpected CSV columns: {reader.fieldnames}")
        for idx, row in enumerate(reader, start=1):
            cleaned = {
                "application_id": validate_application_id(row.get("application_id")),
                "role": validate_enum(row.get("role"), APPLICATION_ROLES, "role"),
                "status": validate_enum(row.get("status"), STATUSES, "status"),
                "submitted_date": require_non_empty(row.get("submitted_date"), "submitted_date"),
                "reviewer_role": validate_enum(row.get("reviewer_role"), REVIEWER_ROLES, "reviewer_role"),
            }
            if len(cleaned) != 5:
                raise ValueError(f"Row {idx} missing fields")
            records.append(cleaned)

    if json_path is not None and json_path.exists():
        json_records = json.loads(json_path.read_text(encoding="utf-8"))
        if json_records != records:
            raise ValueError("practice-data.csv and mock-input.json do not match 1:1.")

    return records


def export_working_copies(db_path: Path = DEFAULT_DB_PATH, output_dir: Path = DEFAULT_OUTPUT_DIR) -> None:
    """Export current working database records to CSV and JSON without touching original inputs."""
    output_dir.mkdir(parents=True, exist_ok=True)
    with get_connection(db_path) as conn:
        rows = conn.execute(
            """
            SELECT application_id, role, status, submitted_date, reviewer_role,
                   is_synthetic, is_seed_record, notes, created_at, updated_at
            FROM applications
            ORDER BY application_id ASC
            """
        ).fetchall()

    records = [dict(row) for row in rows]
    csv_out = output_dir / "working-applications.csv"
    json_out = output_dir / "working-applications.json"

    fieldnames = [
        "application_id",
        "role",
        "status",
        "submitted_date",
        "reviewer_role",
        "is_synthetic",
        "is_seed_record",
        "notes",
        "created_at",
        "updated_at",
    ]
    with csv_out.open("w", encoding="utf-8", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=fieldnames)
        writer.writeheader()
        writer.writerows(records)

    json_out.write_text(json.dumps(records, indent=2) + "\n", encoding="utf-8")


def seed_database(
    db_path: Path = DEFAULT_DB_PATH,
    csv_path: Path = DEFAULT_CSV_PATH,
    json_path: Path | None = DEFAULT_JSON_PATH,
    force_reset: bool = False,
    export_dir: Path | None = DEFAULT_OUTPUT_DIR,
) -> int:
    """Initialize DB and load practice records idempotently into the working database."""
    init_db(db_path)
    records = load_practice_records(csv_path, json_path)
    now = utc_now_iso()

    with get_connection(db_path) as conn:
        existing_count = conn.execute("SELECT COUNT(*) AS cnt FROM applications").fetchone()["cnt"]
        if existing_count > 0 and not force_reset:
            return existing_count

        if force_reset:
            conn.execute("DELETE FROM application_audit_logs")
            conn.execute("DELETE FROM applications")

        for record in records:
            conn.execute(
                """
                INSERT INTO applications (
                    application_id, role, status, submitted_date, reviewer_role,
                    is_synthetic, is_seed_record, notes, created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, 1, 1, '', ?, ?)
                """,
                (
                    record["application_id"],
                    record["role"],
                    record["status"],
                    record["submitted_date"],
                    record["reviewer_role"],
                    now,
                    now,
                ),
            )
            conn.execute(
                """
                INSERT INTO application_audit_logs (
                    application_id, actor_role, action, from_status, to_status, reason, created_at
                ) VALUES (?, 'system', 'IMPORT', NULL, ?, 'Imported synthetic practice record from practice-data.csv', ?)
                """,
                (record["application_id"], record["status"], now),
            )

    if export_dir is not None:
        export_working_copies(db_path, export_dir)

    return len(records)


def _format_application(row: sqlite3.Row, actor_role: str) -> dict[str, Any]:
    item = dict(row)
    item["is_synthetic"] = bool(item["is_synthetic"])
    item["is_seed_record"] = bool(item["is_seed_record"])
    item["progress"] = STATUS_PROGRESS[item["status"]]
    item["permitted_actions"] = get_permitted_actions(item["status"], actor_role)
    return item


def list_applications(
    db_path: Path = DEFAULT_DB_PATH,
    actor_role: str = "viewer",
    status: str | None = None,
    role: str | None = None,
    reviewer_role: str | None = None,
    query: str | None = None,
) -> dict[str, Any]:
    """Return filtered applications, summary counts, and actor permissions."""
    validated_actor = validate_actor_role(actor_role)
    conditions: list[str] = []
    params: list[Any] = []

    scoped_role = default_engine.get_scoped_role_filter(validated_actor)
    if scoped_role is not None:
        conditions.append("role = ?")
        params.append(scoped_role)

    if status:
        validated_status = validate_enum(status, STATUSES, "status")
        conditions.append("status = ?")
        params.append(validated_status)
    if role:
        validated_role = validate_enum(role, APPLICATION_ROLES, "role")
        conditions.append("role = ?")
        params.append(validated_role)
    if reviewer_role:
        validated_reviewer = validate_enum(reviewer_role, REVIEWER_ROLES, "reviewer_role")
        conditions.append("reviewer_role = ?")
        params.append(validated_reviewer)
    if query and query.strip():
        conditions.append("LOWER(application_id) LIKE ?")
        params.append(f"%{query.strip().lower()}%")

    where_clause = f"WHERE {' AND '.join(conditions)}" if conditions else ""

    with get_connection(db_path) as conn:
        rows = conn.execute(
            f"""
            SELECT application_id, role, status, submitted_date, reviewer_role,
                   is_synthetic, is_seed_record, notes, created_at, updated_at
            FROM applications
            {where_clause}
            ORDER BY application_id ASC
            """,
            params,
        ).fetchall()

        if scoped_role is not None:
            all_rows = conn.execute(
                "SELECT role, status, reviewer_role FROM applications WHERE role = ?",
                (scoped_role,),
            ).fetchall()
        else:
            all_rows = conn.execute("SELECT role, status, reviewer_role FROM applications").fetchall()

    by_status = {key: 0 for key in STATUSES}
    by_role = {key: 0 for key in APPLICATION_ROLES}
    by_reviewer_role = {key: 0 for key in REVIEWER_ROLES}
    for r in all_rows:
        by_status[r["status"]] += 1
        by_role[r["role"]] += 1
        by_reviewer_role[r["reviewer_role"]] += 1

    return {
        "actor_role": validated_actor,
        "items": [_format_application(row, validated_actor) for row in rows],
        "filtered_count": len(rows),
        "summary": {
            "total": len(all_rows),
            "by_status": by_status,
            "by_role": by_role,
            "by_reviewer_role": by_reviewer_role,
        },
    }


def _format_audit_row(row: sqlite3.Row) -> dict[str, Any]:
    item = dict(row)
    item["previous_status"] = item["from_status"]
    item["new_status"] = item["to_status"]
    item["acting_demo_role"] = item["actor_role"]
    item["timestamp"] = item["created_at"]
    return item


def get_application(
    db_path: Path = DEFAULT_DB_PATH,
    application_id: str = "",
    actor_role: str = "viewer",
) -> dict[str, Any]:
    """Fetch a single application with its status/action history and permitted actions."""
    validated_actor = validate_actor_role(actor_role)
    validated_id = validate_application_id(application_id)

    with get_connection(db_path) as conn:
        row = conn.execute(
            """
            SELECT application_id, role, status, submitted_date, reviewer_role,
                   is_synthetic, is_seed_record, notes, created_at, updated_at
            FROM applications
            WHERE application_id = ?
            """,
            (validated_id,),
        ).fetchone()
        if row is None:
            raise WorkflowError(
                404,
                "APPLICATION_NOT_FOUND",
                f"Application '{validated_id}' was not found.",
                {"application_id": validated_id},
            )

        default_engine.can_read_application(validated_actor, row["role"])

        history_rows = conn.execute(
            """
            SELECT id, application_id, actor_role, action, from_status, to_status, result, reason, created_at
            FROM application_audit_logs
            WHERE application_id = ?
            ORDER BY id ASC
            """,
            (validated_id,),
        ).fetchall()

    result = _format_application(row, validated_actor)
    result["history"] = [_format_audit_row(h) for h in history_rows]
    return result


def create_application(
    db_path: Path = DEFAULT_DB_PATH,
    payload: dict[str, Any] | None = None,
    actor_role: str = "",
    export_dir: Path | None = DEFAULT_OUTPUT_DIR,
) -> dict[str, Any]:
    """Create a new synthetic application in 'pending' status."""
    if not isinstance(payload, dict) or not payload:
        check_create_permission(actor_role, "requester")
        raise WorkflowError(
            422,
            "EMPTY_PAYLOAD",
            "Request payload cannot be empty; required fields: application_id, role, submitted_date, reviewer_role.",
        )

    app_id = validate_application_id(payload.get("application_id"))
    role = validate_enum(payload.get("role"), APPLICATION_ROLES, "role")
    check_create_permission(actor_role, role)
    submitted_date, _ = validate_submitted_date(payload.get("submitted_date"))
    reviewer_role = validate_enum(payload.get("reviewer_role"), REVIEWER_ROLES, "reviewer_role")

    requested_status = payload.get("status")
    if requested_status is not None:
        validated_status = validate_enum(requested_status, STATUSES, "status")
        if validated_status != "pending":
            raise WorkflowError(
                422,
                "INVALID_INITIAL_STATUS",
                "New applications must start in 'pending' status.",
                {"status": validated_status},
            )

    notes_raw = payload.get("notes", "")
    if notes_raw is None:
        notes_raw = ""
    if not isinstance(notes_raw, str):
        raise WorkflowError(422, "INVALID_FIELD_TYPE", "Field 'notes' must be a string.", {"field": "notes"})
    notes = notes_raw.strip()

    now = utc_now_iso()
    with get_connection(db_path) as conn:
        existing = conn.execute(
            "SELECT 1 FROM applications WHERE application_id = ?",
            (app_id,),
        ).fetchone()
        if existing is not None:
            raise WorkflowError(
                409,
                "DUPLICATE_APPLICATION_ID",
                f"Application '{app_id}' already exists.",
                {"application_id": app_id},
            )

        conn.execute(
            """
            INSERT INTO applications (
                application_id, role, status, submitted_date, reviewer_role,
                is_synthetic, is_seed_record, notes, created_at, updated_at
            ) VALUES (?, ?, 'pending', ?, ?, 1, 0, ?, ?, ?)
            """,
            (app_id, role, submitted_date, reviewer_role, notes, now, now),
        )
        conn.execute(
            """
            INSERT INTO application_audit_logs (
                application_id, actor_role, action, from_status, to_status, reason, created_at
            ) VALUES (?, ?, 'CREATE', NULL, 'pending', 'Synthetic application created via portal API', ?)
            """,
            (app_id, actor_role, now),
        )

    if export_dir is not None:
        export_working_copies(db_path, export_dir)

    return get_application(db_path, app_id, actor_role)


def transition_application_status(
    db_path: Path = DEFAULT_DB_PATH,
    application_id: str = "",
    payload: dict[str, Any] | None = None,
    actor_role: str = "",
    export_dir: Path | None = DEFAULT_OUTPUT_DIR,
) -> dict[str, Any]:
    """Transition an application's status with strict RBAC and state-machine enforcement."""
    if not isinstance(payload, dict) or not payload:
        raise WorkflowError(422, "EMPTY_PAYLOAD", "Request payload cannot be empty; 'status' is required.")

    validated_id = validate_application_id(application_id)
    target_status = payload.get("status")
    reason_raw = payload.get("reason", "")
    if reason_raw is None:
        reason_raw = ""
    if not isinstance(reason_raw, str):
        raise WorkflowError(422, "INVALID_FIELD_TYPE", "Field 'reason' must be a string.", {"field": "reason"})
    reason = reason_raw.strip()

    decision = None
    with get_connection(db_path) as conn:
        row = conn.execute(
            "SELECT status FROM applications WHERE application_id = ?",
            (validated_id,),
        ).fetchone()
        if row is None:
            raise WorkflowError(404, "APPLICATION_NOT_FOUND", f"Application '{validated_id}' was not found.")

        current_status = row["status"]
        decision = default_engine.evaluate_transition(
            application_id=validated_id,
            current_status=current_status,
            target_status=target_status,
            actor_role=actor_role,
            reason=reason,
        )
        audit = decision.audit_record

        if decision.allowed:
            conn.execute(
                "UPDATE applications SET status = ?, updated_at = ? WHERE application_id = ?",
                (decision.new_status, audit.timestamp, validated_id),
            )

        conn.execute(
            """
            INSERT INTO application_audit_logs (
                application_id, actor_role, action, from_status, to_status, result, reason, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                audit.application_id,
                audit.acting_demo_role,
                audit.action,
                audit.previous_status,
                audit.new_status,
                audit.result,
                audit.reason,
                audit.timestamp,
            ),
        )

    if decision is not None and not decision.allowed:
        assert decision.error is not None
        raise decision.error

    if export_dir is not None:
        export_working_copies(db_path, export_dir)

    return get_application(db_path, validated_id, actor_role)


def reassign_reviewer(
    db_path: Path = DEFAULT_DB_PATH,
    application_id: str = "",
    payload: dict[str, Any] | None = None,
    actor_role: str = "",
    export_dir: Path | None = DEFAULT_OUTPUT_DIR,
) -> dict[str, Any]:
    """Reassign reviewer_role on an active application (recruiter only)."""
    check_reassign_permission(actor_role)
    if not isinstance(payload, dict) or not payload:
        raise WorkflowError(422, "EMPTY_PAYLOAD", "Request payload cannot be empty; 'reviewer_role' is required.")

    validated_id = validate_application_id(application_id)
    new_reviewer = validate_enum(payload.get("reviewer_role"), REVIEWER_ROLES, "reviewer_role")

    with get_connection(db_path) as conn:
        row = conn.execute(
            "SELECT status, reviewer_role FROM applications WHERE application_id = ?",
            (validated_id,),
        ).fetchone()
        if row is None:
            raise WorkflowError(404, "APPLICATION_NOT_FOUND", f"Application '{validated_id}' was not found.")
        if row["status"] == "closed":
            raise WorkflowError(409, "APPLICATION_CLOSED", "Cannot reassign reviewer_role on a closed application.")
        if row["reviewer_role"] == new_reviewer:
            raise WorkflowError(
                409,
                "NOOP_REASSIGNMENT",
                f"reviewer_role is already '{new_reviewer}'.",
                {"reviewer_role": new_reviewer},
            )

        now = utc_now_iso()
        conn.execute(
            "UPDATE applications SET reviewer_role = ?, updated_at = ? WHERE application_id = ?",
            (new_reviewer, now, validated_id),
        )
        conn.execute(
            """
            INSERT INTO application_audit_logs (
                application_id, actor_role, action, from_status, to_status, reason, created_at
            ) VALUES (?, ?, 'ASSIGN_REVIEWER', ?, ?, ?, ?)
            """,
            (
                validated_id,
                actor_role,
                row["status"],
                row["status"],
                f"Reviewer role changed from '{row['reviewer_role']}' to '{new_reviewer}'",
                now,
            ),
        )

    if export_dir is not None:
        export_working_copies(db_path, export_dir)

    return get_application(db_path, validated_id, actor_role)


def update_application_notes(
    db_path: Path = DEFAULT_DB_PATH,
    application_id: str = "",
    payload: dict[str, Any] | None = None,
    actor_role: str = "",
    export_dir: Path | None = DEFAULT_OUTPUT_DIR,
) -> dict[str, Any]:
    """Update notes on an active application subject to RBAC."""
    if not isinstance(payload, dict) or "notes" not in payload:
        raise WorkflowError(422, "EMPTY_PAYLOAD", "Request payload must include 'notes'.")
    if not isinstance(payload["notes"], str):
        raise WorkflowError(422, "INVALID_FIELD_TYPE", "Field 'notes' must be a string.")

    validated_id = validate_application_id(application_id)
    notes = payload["notes"].strip()

    with get_connection(db_path) as conn:
        row = conn.execute(
            "SELECT status FROM applications WHERE application_id = ?",
            (validated_id,),
        ).fetchone()
        if row is None:
            raise WorkflowError(404, "APPLICATION_NOT_FOUND", f"Application '{validated_id}' was not found.")

        check_notes_permission(actor_role, row["status"])
        now = utc_now_iso()
        conn.execute(
            "UPDATE applications SET notes = ?, updated_at = ? WHERE application_id = ?",
            (notes, now, validated_id),
        )
        conn.execute(
            """
            INSERT INTO application_audit_logs (
                application_id, actor_role, action, from_status, to_status, reason, created_at
            ) VALUES (?, ?, 'UPDATE_NOTES', ?, ?, 'Updated synthetic application notes', ?)
            """,
            (validated_id, actor_role, row["status"], row["status"], now),
        )

    if export_dir is not None:
        export_working_copies(db_path, export_dir)

    return get_application(db_path, validated_id, actor_role)
