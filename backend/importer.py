"""Dataset import pipeline reading data/original and producing data/output artifacts.

Reads:
- data/original/practice-data.csv
- data/original/mock-input.json
- data/original/data-dictionary.csv

Writes (separate from original inputs):
- data/output/applications-cleaned.csv
- data/output/import-report.json
"""

from __future__ import annotations

import csv
import json
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

PROJECT_ROOT = Path(__file__).resolve().parent.parent
DATA_ORIGINAL_DIR = PROJECT_ROOT / "data" / "original"
DATA_OUTPUT_DIR = PROJECT_ROOT / "data" / "output"

ORIGINAL_CSV_PATH = DATA_ORIGINAL_DIR / "practice-data.csv"
ORIGINAL_JSON_PATH = DATA_ORIGINAL_DIR / "mock-input.json"
ORIGINAL_DICTIONARY_PATH = DATA_ORIGINAL_DIR / "data-dictionary.csv"

CLEANED_CSV_PATH = DATA_OUTPUT_DIR / "applications-cleaned.csv"
IMPORT_REPORT_PATH = DATA_OUTPUT_DIR / "import-report.json"

REQUIRED_FIELDS: tuple[str, ...] = (
    "application_id",
    "role",
    "status",
    "submitted_date",
    "reviewer_role",
)
VALID_ROLES: tuple[str, ...] = ("owner", "agent", "requester")
VALID_STATUSES: tuple[str, ...] = ("pending", "open", "closed")
VALID_REVIEWER_ROLES: tuple[str, ...] = ("recruiter", "viewer")


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def read_data_dictionary(dictionary_path: Path = ORIGINAL_DICTIONARY_PATH) -> list[dict[str, str]]:
    """Read field definitions from data-dictionary.csv and verify required fields are declared."""
    if not dictionary_path.exists():
        raise FileNotFoundError(f"Data dictionary not found: {dictionary_path}")

    with dictionary_path.open("r", encoding="utf-8", newline="") as handle:
        reader = csv.DictReader(handle)
        rows = [dict(row) for row in reader]

    declared_fields = [row.get("field", "").strip() for row in rows]
    for required in REQUIRED_FIELDS:
        if required not in declared_fields:
            raise ValueError(f"data-dictionary.csv is missing required field '{required}'.")
    return rows


def _validate_row(
    row: dict[str, Any],
    row_number: int,
    seen_ids: set[str],
) -> tuple[dict[str, str] | None, list[dict[str, Any]], bool]:
    """Validate one raw record without silently replacing missing values or altering dates.

    Returns (cleaned_record_or_none, errors, is_duplicate).
    """
    errors: list[dict[str, Any]] = []
    raw_app_id = row.get("application_id")
    app_id_label = str(raw_app_id).strip() if raw_app_id is not None else ""

    # Preserve application_id as text and validate required presence
    cleaned: dict[str, str] = {}
    for field in REQUIRED_FIELDS:
        val = row.get(field)
        if val is None or not isinstance(val, str) or not val.strip():
            errors.append(
                {
                    "row_number": row_number,
                    "application_id": app_id_label or None,
                    "field": field,
                    "code": "MISSING_OR_EMPTY_FIELD",
                    "message": f"Required field '{field}' is missing or empty; value not silently replaced.",
                }
            )
        else:
            # Preserve exact text for submitted_date and application_id (only strip surrounding whitespace if needed)
            cleaned[field] = val if field == "submitted_date" else val.strip()

    if errors:
        return None, errors, False

    # Preserve submitted_date exactly as supplied (e.g. "Submitted Date 1")
    if not cleaned["submitted_date"].strip():
        errors.append(
            {
                "row_number": row_number,
                "application_id": cleaned["application_id"],
                "field": "submitted_date",
                "code": "EMPTY_SUBMITTED_DATE",
                "message": "Field 'submitted_date' cannot be blank.",
            }
        )

    # Validate enums against documented/observed practice values
    if cleaned["role"] not in VALID_ROLES:
        errors.append(
            {
                "row_number": row_number,
                "application_id": cleaned["application_id"],
                "field": "role",
                "code": "INVALID_ROLE",
                "message": f"Invalid role '{cleaned['role']}'. Allowed: {', '.join(VALID_ROLES)}.",
            }
        )

    if cleaned["status"] not in VALID_STATUSES:
        errors.append(
            {
                "row_number": row_number,
                "application_id": cleaned["application_id"],
                "field": "status",
                "code": "INVALID_STATUS",
                "message": f"Invalid status '{cleaned['status']}'. Allowed: {', '.join(VALID_STATUSES)}.",
            }
        )

    if cleaned["reviewer_role"] not in VALID_REVIEWER_ROLES:
        errors.append(
            {
                "row_number": row_number,
                "application_id": cleaned["application_id"],
                "field": "reviewer_role",
                "code": "INVALID_REVIEWER_ROLE",
                "message": (
                    f"Invalid reviewer_role '{cleaned['reviewer_role']}'. "
                    f"Allowed: {', '.join(VALID_REVIEWER_ROLES)}."
                ),
            }
        )

    is_duplicate = False
    if cleaned["application_id"] in seen_ids:
        is_duplicate = True
        errors.append(
            {
                "row_number": row_number,
                "application_id": cleaned["application_id"],
                "field": "application_id",
                "code": "DUPLICATE_APPLICATION_ID",
                "message": f"Duplicate application_id '{cleaned['application_id']}' detected.",
            }
        )

    if errors:
        return None, errors, is_duplicate

    seen_ids.add(cleaned["application_id"])
    return cleaned, [], False


def run_dataset_import(
    csv_path: Path = ORIGINAL_CSV_PATH,
    json_path: Path = ORIGINAL_JSON_PATH,
    dictionary_path: Path = ORIGINAL_DICTIONARY_PATH,
    cleaned_csv_path: Path = CLEANED_CSV_PATH,
    report_json_path: Path = IMPORT_REPORT_PATH,
) -> dict[str, Any]:
    """Import records from practice-data.csv, validate against schema & JSON mirror, and write outputs."""
    dictionary_rows = read_data_dictionary(dictionary_path)

    if not csv_path.exists():
        raise FileNotFoundError(f"Input CSV not found: {csv_path}")

    with csv_path.open("r", encoding="utf-8", newline="") as handle:
        reader = csv.DictReader(handle)
        if reader.fieldnames is None:
            raise ValueError("CSV file has no header row.")
        missing_headers = [field for field in REQUIRED_FIELDS if field not in reader.fieldnames]
        if missing_headers:
            raise ValueError(f"CSV is missing required header columns: {missing_headers}")
        raw_rows = list(reader)

    seen_ids: set[str] = set()
    cleaned_records: list[dict[str, str]] = []
    validation_errors: list[dict[str, Any]] = []
    duplicate_records = 0
    rejected_records = 0

    for idx, raw_row in enumerate(raw_rows, start=1):
        # Handle extra unmapped CSV columns (DictReader puts extras under key None)
        if None in raw_row:
            rejected_records += 1
            validation_errors.append(
                {
                    "row_number": idx,
                    "application_id": raw_row.get("application_id"),
                    "field": "_row",
                    "code": "MALFORMED_CSV_COLUMNS",
                    "message": "Row contains unexpected extra columns.",
                }
            )
            continue

        cleaned, row_errors, is_duplicate = _validate_row(raw_row, idx, seen_ids)
        if row_errors:
            rejected_records += 1
            if is_duplicate:
                duplicate_records += 1
            validation_errors.extend(row_errors)
        else:
            assert cleaned is not None
            cleaned_records.append(cleaned)

    # Check mock-input.json parity without mutating anything
    json_parity_matches: bool | None = None
    json_record_count: int | None = None
    if json_path.exists():
        json_data = json.loads(json_path.read_text(encoding="utf-8"))
        if isinstance(json_data, list):
            json_record_count = len(json_data)
            json_parity_matches = json_data == cleaned_records

    # Write separate cleaned CSV preserving the 5 original field names
    cleaned_csv_path.parent.mkdir(parents=True, exist_ok=True)
    with cleaned_csv_path.open("w", encoding="utf-8", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=list(REQUIRED_FIELDS))
        writer.writeheader()
        writer.writerows(cleaned_records)

    report = {
        "imported_at": utc_now_iso(),
        "source_files": {
            "csv": str(csv_path),
            "json": str(json_path),
            "data_dictionary": str(dictionary_path),
        },
        "output_files": {
            "cleaned_csv": str(cleaned_csv_path),
            "import_report": str(report_json_path),
        },
        "preserved_fields": list(REQUIRED_FIELDS),
        "data_dictionary_fields": [r.get("field") for r in dictionary_rows],
        "submitted_date_handling": "Preserved verbatim as supplied (placeholder labels not converted to invented dates).",
        "total_input_records": len(raw_rows),
        "successfully_imported_records": len(cleaned_records),
        "rejected_records": rejected_records,
        "duplicate_records": duplicate_records,
        "validation_errors": validation_errors,
        "json_record_count": json_record_count,
        "json_parity_matches": json_parity_matches,
    }

    report_json_path.parent.mkdir(parents=True, exist_ok=True)
    report_json_path.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    return report


def main() -> None:
    report = run_dataset_import()
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
