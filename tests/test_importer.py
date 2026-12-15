"""Tests for dataset import functionality using data/original and data/output."""

from __future__ import annotations

import csv
import json
import tempfile
import unittest
from pathlib import Path

from backend.importer import (
    CLEANED_CSV_PATH,
    IMPORT_REPORT_PATH,
    ORIGINAL_CSV_PATH,
    ORIGINAL_DICTIONARY_PATH,
    ORIGINAL_JSON_PATH,
    REQUIRED_FIELDS,
    run_dataset_import,
)


class DatasetImportTests(unittest.TestCase):
    def test_import_real_original_dataset(self) -> None:
        with tempfile.TemporaryDirectory() as tmpdir:
            tmp = Path(tmpdir)
            cleaned_out = tmp / "applications-cleaned.csv"
            report_out = tmp / "import-report.json"

            report = run_dataset_import(
                csv_path=ORIGINAL_CSV_PATH,
                json_path=ORIGINAL_JSON_PATH,
                dictionary_path=ORIGINAL_DICTIONARY_PATH,
                cleaned_csv_path=cleaned_out,
                report_json_path=report_out,
            )

            self.assertEqual(report["total_input_records"], 24)
            self.assertEqual(report["successfully_imported_records"], 24)
            self.assertEqual(report["rejected_records"], 0)
            self.assertEqual(report["duplicate_records"], 0)
            self.assertEqual(report["validation_errors"], [])
            self.assertTrue(report["json_parity_matches"])
            self.assertEqual(report["preserved_fields"], list(REQUIRED_FIELDS))

            with cleaned_out.open("r", encoding="utf-8", newline="") as handle:
                reader = csv.DictReader(handle)
                self.assertEqual(reader.fieldnames, list(REQUIRED_FIELDS))
                rows = list(reader)

            self.assertEqual(len(rows), 24)
            self.assertEqual(rows[0]["application_id"], "APPLICATION-0001")
            self.assertEqual(rows[0]["submitted_date"], "Submitted Date 1")
            self.assertEqual(rows[23]["application_id"], "APPLICATION-0024")
            self.assertEqual(rows[23]["submitted_date"], "Submitted Date 4")

            loaded_report = json.loads(report_out.read_text(encoding="utf-8"))
            self.assertEqual(loaded_report["successfully_imported_records"], 24)

    def test_rejects_duplicates_missing_values_and_invalid_enums_without_silent_defaults(self) -> None:
        with tempfile.TemporaryDirectory() as tmpdir:
            tmp = Path(tmpdir)
            bad_csv = tmp / "bad-input.csv"
            cleaned_out = tmp / "cleaned.csv"
            report_out = tmp / "report.json"

            bad_csv.write_text(
                "\n".join(
                    [
                        "application_id,role,status,submitted_date,reviewer_role",
                        "APPLICATION-0001,owner,pending,Submitted Date 1,recruiter",
                        "APPLICATION-0001,owner,pending,Submitted Date 1,recruiter",
                        "APPLICATION-0002,requester,,Submitted Date 2,viewer",
                        "APPLICATION-0003,admin,approved,Submitted Date 3,manager",
                        "APPLICATION-0004,agent,open,Submitted Date 4,viewer",
                    ]
                )
                + "\n",
                encoding="utf-8",
            )

            report = run_dataset_import(
                csv_path=bad_csv,
                json_path=tmp / "nonexistent.json",
                dictionary_path=ORIGINAL_DICTIONARY_PATH,
                cleaned_csv_path=cleaned_out,
                report_json_path=report_out,
            )

            self.assertEqual(report["total_input_records"], 5)
            self.assertEqual(report["successfully_imported_records"], 2)
            self.assertEqual(report["rejected_records"], 3)
            self.assertEqual(report["duplicate_records"], 1)

            codes = [err["code"] for err in report["validation_errors"]]
            self.assertIn("DUPLICATE_APPLICATION_ID", codes)
            self.assertIn("MISSING_OR_EMPTY_FIELD", codes)
            self.assertIn("INVALID_ROLE", codes)
            self.assertIn("INVALID_STATUS", codes)
            self.assertIn("INVALID_REVIEWER_ROLE", codes)

            with cleaned_out.open("r", encoding="utf-8", newline="") as handle:
                cleaned_rows = list(csv.DictReader(handle))
            self.assertEqual([r["application_id"] for r in cleaned_rows], ["APPLICATION-0001", "APPLICATION-0004"])


if __name__ == "__main__":
    unittest.main(verbosity=2)
