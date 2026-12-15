"""Live validation suite matching validation-template.csv (T01-T03)."""

from __future__ import annotations

import csv
import hashlib
import tempfile
from pathlib import Path
from typing import Any

from backend.db import (
    DEFAULT_OUTPUT_DIR,
    create_application,
    get_application,
    seed_database,
    transition_application_status,
    utc_now_iso,
)
from backend.importer import (
    ORIGINAL_CSV_PATH,
    ORIGINAL_DICTIONARY_PATH,
    ORIGINAL_JSON_PATH,
    REQUIRED_FIELDS,
    VALID_REVIEWER_ROLES,
    VALID_ROLES,
    VALID_STATUSES,
    run_dataset_import,
)
from backend.workflow import WorkflowError

DATA_OUTPUT_VALIDATION_CSV = Path(__file__).resolve().parent.parent / "data" / "output" / "validation-results.csv"

VALIDATION_FIELDS: tuple[str, ...] = (
    "test_id",
    "test_case",
    "expected",
    "observed",
    "pass_fail",
    "evidence",
)


def _sha256_file(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def _snapshot_original_hashes() -> dict[str, str]:
    return {
        "practice-data.csv": _sha256_file(ORIGINAL_CSV_PATH),
        "mock-input.json": _sha256_file(ORIGINAL_JSON_PATH),
        "data-dictionary.csv": _sha256_file(ORIGINAL_DICTIONARY_PATH),
    }


def _expect_workflow_error(fn: Any, expected_status: int) -> tuple[bool, str]:
    try:
        fn()
    except WorkflowError as err:
        ok = err.status_code == expected_status
        return ok, f"HTTP {err.status_code} ({err.code}): {err.message}"
    return False, "No error raised"


def _run_case_t01(tmpdir: Path) -> dict[str, str]:
    expected = (
        "Import all 24 records from practice-data.csv; verify all 5 required fields, "
        "24 unique text application_ids, and valid role/status/reviewer_role values."
    )
    cleaned_csv = tmpdir / "t01-cleaned.csv"
    report_json = tmpdir / "t01-report.json"
    temp_db = tmpdir / "t01.db"

    report = run_dataset_import(
        csv_path=ORIGINAL_CSV_PATH,
        json_path=ORIGINAL_JSON_PATH,
        dictionary_path=ORIGINAL_DICTIONARY_PATH,
        cleaned_csv_path=cleaned_csv,
        report_json_path=report_json,
    )
    db_count = seed_database(temp_db, ORIGINAL_CSV_PATH, ORIGINAL_JSON_PATH, force_reset=True, export_dir=None)

    with cleaned_csv.open("r", encoding="utf-8", newline="") as handle:
        reader = csv.DictReader(handle)
        headers = reader.fieldnames or []
        rows = list(reader)

    unique_ids = {r["application_id"] for r in rows}
    all_fields_present = headers == list(REQUIRED_FIELDS) and all(
        all(isinstance(r.get(f), str) and bool(r[f].strip()) for f in REQUIRED_FIELDS) for r in rows
    )
    valid_enums = all(
        r["role"] in VALID_ROLES
        and r["status"] in VALID_STATUSES
        and r["reviewer_role"] in VALID_REVIEWER_ROLES
        for r in rows
    )

    passed = (
        report["total_input_records"] == 24
        and report["successfully_imported_records"] == 24
        and report["rejected_records"] == 0
        and report["duplicate_records"] == 0
        and db_count == 24
        and len(unique_ids) == 24
        and all_fields_present
        and valid_enums
    )

    observed = (
        f"Imported {report['successfully_imported_records']}/{report['total_input_records']} records; "
        f"unique_ids={len(unique_ids)}; required_fields_ok={all_fields_present}; valid_enums={valid_enums}; "
        f"rejected={report['rejected_records']}; db_seeded={db_count}."
    )
    evidence = (
        f"headers={headers}; roles={sorted({r['role'] for r in rows})}; "
        f"statuses={sorted({r['status'] for r in rows})}; "
        f"reviewer_roles={sorted({r['reviewer_role'] for r in rows})}; "
        f"json_parity={report['json_parity_matches']}."
    )
    return {
        "test_id": "T01",
        "test_case": "Normal input",
        "expected": expected,
        "observed": observed,
        "pass_fail": "PASS" if passed else "FAIL",
        "evidence": evidence,
    }


def _run_case_t02(tmpdir: Path) -> dict[str, str]:
    expected = (
        "Empty CSV is rejected cleanly, record with missing application_id is rejected with an understandable error, "
        "and original input files remain unmodified."
    )
    before_hashes = _snapshot_original_hashes()

    # 1) Empty CSV
    empty_csv = tmpdir / "empty.csv"
    empty_csv.write_text("", encoding="utf-8")
    empty_csv_error = ""
    empty_csv_rejected = False
    try:
        run_dataset_import(
            csv_path=empty_csv,
            json_path=tmpdir / "none.json",
            dictionary_path=ORIGINAL_DICTIONARY_PATH,
            cleaned_csv_path=tmpdir / "empty-cleaned.csv",
            report_json_path=tmpdir / "empty-report.json",
        )
    except ValueError as exc:
        empty_csv_rejected = True
        empty_csv_error = str(exc)

    # 2) Missing application_id in CSV import
    missing_id_csv = tmpdir / "missing-id.csv"
    missing_id_csv.write_text(
        "application_id,role,status,submitted_date,reviewer_role\n"
        ",requester,pending,Submitted Date 1,recruiter\n",
        encoding="utf-8",
    )
    missing_report = run_dataset_import(
        csv_path=missing_id_csv,
        json_path=tmpdir / "none.json",
        dictionary_path=ORIGINAL_DICTIONARY_PATH,
        cleaned_csv_path=tmpdir / "missing-cleaned.csv",
        report_json_path=tmpdir / "missing-report.json",
    )
    csv_missing_rejected = (
        missing_report["total_input_records"] == 1
        and missing_report["successfully_imported_records"] == 0
        and missing_report["rejected_records"] == 1
        and len(missing_report["validation_errors"]) == 1
        and missing_report["validation_errors"][0]["code"] == "MISSING_OR_EMPTY_FIELD"
    )
    csv_missing_msg = (
        missing_report["validation_errors"][0]["message"]
        if missing_report["validation_errors"]
        else "No error"
    )

    # 3) Missing application_id via backend API service
    temp_db = tmpdir / "t02.db"
    seed_database(temp_db, ORIGINAL_CSV_PATH, ORIGINAL_JSON_PATH, force_reset=True, export_dir=None)
    api_ok, api_detail = _expect_workflow_error(
        lambda: create_application(
            temp_db,
            {
                "role": "requester",
                "submitted_date": "Submitted Date 1",
                "reviewer_role": "recruiter",
            },
            actor_role="requester",
            export_dir=None,
        ),
        422,
    )

    after_hashes = _snapshot_original_hashes()
    originals_unmodified = before_hashes == after_hashes

    passed = empty_csv_rejected and csv_missing_rejected and api_ok and originals_unmodified
    observed = (
        f"Empty CSV rejected ({empty_csv_error}); CSV missing application_id rejected "
        f"(rejected={missing_report['rejected_records']}: '{csv_missing_msg}'); "
        f"API rejected ({api_detail}); original_files_unmodified={originals_unmodified}."
    )
    evidence = (
        f"SHA256 before==after for practice-data.csv ({before_hashes['practice-data.csv'][:12]}...), "
        f"mock-input.json ({before_hashes['mock-input.json'][:12]}...), "
        f"data-dictionary.csv ({before_hashes['data-dictionary.csv'][:12]}...)."
    )
    return {
        "test_id": "T02",
        "test_case": "Missing or empty input",
        "expected": expected,
        "observed": observed,
        "pass_fail": "PASS" if passed else "FAIL",
        "evidence": evidence,
    }


def _run_case_t03(tmpdir: Path) -> dict[str, str]:
    expected = (
        "Backend rejects invalid status (HTTP 400), unauthorized viewer status change (HTTP 403), "
        "and invalid closed -> open transition (HTTP 400), leaving application states unchanged."
    )
    temp_db = tmpdir / "t03.db"
    seed_database(temp_db, ORIGINAL_CSV_PATH, ORIGINAL_JSON_PATH, force_reset=True, export_dir=None)

    check_invalid_status = _expect_workflow_error(
        lambda: transition_application_status(
            temp_db,
            "APPLICATION-0001",
            {"status": "approved"},
            actor_role="recruiter",
            export_dir=None,
        ),
        400,
    )
    check_viewer_forbidden = _expect_workflow_error(
        lambda: transition_application_status(
            temp_db,
            "APPLICATION-0002",
            {"status": "open"},
            actor_role="viewer",
            export_dir=None,
        ),
        403,
    )
    check_closed_to_open = _expect_workflow_error(
        lambda: transition_application_status(
            temp_db,
            "APPLICATION-0004",
            {"status": "open"},
            actor_role="recruiter",
            export_dir=None,
        ),
        400,
    )

    app_0001 = get_application(temp_db, "APPLICATION-0001", actor_role="recruiter")
    app_0002 = get_application(temp_db, "APPLICATION-0002", actor_role="recruiter")
    app_0004 = get_application(temp_db, "APPLICATION-0004", actor_role="recruiter")

    states_unchanged = (
        app_0001["status"] == "pending"
        and app_0002["status"] == "pending"
        and app_0004["status"] == "closed"
    )
    audit_rejected_logged = (
        app_0001["history"][-1]["result"] == "REJECTED"
        and app_0002["history"][-1]["result"] == "REJECTED"
        and app_0004["history"][-1]["result"] == "REJECTED"
    )
    passed = (
        check_invalid_status[0]
        and check_viewer_forbidden[0]
        and check_closed_to_open[0]
        and states_unchanged
        and audit_rejected_logged
    )

    observed = (
        f"Invalid status -> {check_invalid_status[1]}; "
        f"Viewer transition -> {check_viewer_forbidden[1]}; "
        f"closed->open -> {check_closed_to_open[1]}."
    )
    evidence = (
        f"Preserved DB statuses: APPLICATION-0001={app_0001['status']}, "
        f"APPLICATION-0002={app_0002['status']}, APPLICATION-0004={app_0004['status']}; "
        f"REJECTED audit entries recorded={audit_rejected_logged}."
    )
    return {
        "test_id": "T03",
        "test_case": "Constraint violation",
        "expected": expected,
        "observed": observed,
        "pass_fail": "PASS" if passed else "FAIL",
        "evidence": evidence,
    }


def run_validation_suite(
    export_csv_path: Path | None = DATA_OUTPUT_VALIDATION_CSV,
) -> dict[str, Any]:
    """Execute validation test cases T01-T03 in isolated temp directories and write CSV evidence."""
    with tempfile.TemporaryDirectory() as tmpdir_str:
        tmpdir = Path(tmpdir_str)
        results = [
            _run_case_t01(tmpdir),
            _run_case_t02(tmpdir),
            _run_case_t03(tmpdir),
        ]

    if export_csv_path is not None:
        export_csv_path.parent.mkdir(parents=True, exist_ok=True)
        with export_csv_path.open("w", encoding="utf-8", newline="") as handle:
            writer = csv.DictWriter(handle, fieldnames=list(VALIDATION_FIELDS))
            writer.writeheader()
            writer.writerows(results)

    passed_count = sum(1 for r in results if r["pass_fail"] == "PASS")
    return {
        "run_at": utc_now_iso(),
        "total": len(results),
        "passed": passed_count,
        "failed": len(results) - passed_count,
        "evidence_file": str(export_csv_path) if export_csv_path else None,
        "results": results,
    }
