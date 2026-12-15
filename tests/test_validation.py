"""Automated unit and live HTTP integration tests for Candidate Workflow Management System."""

from __future__ import annotations

import csv
import json
import tempfile
import threading
import unittest
import urllib.error
import urllib.request
from pathlib import Path

from backend.db import (
    DEFAULT_CSV_PATH,
    DEFAULT_JSON_PATH,
    load_practice_records,
)
from backend.server import create_server
from backend.validation import run_validation_suite


def http_json(url: str, method: str = "GET", token: str | None = None, payload: dict | None = None):
    headers = {"Accept": "application/json"}
    if token is not None:
        headers["Authorization"] = f"Bearer {token}"
    data = None
    if payload is not None:
        headers["Content-Type"] = "application/json"
        data = json.dumps(payload).encode("utf-8")

    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=5) as resp:
            raw = resp.read().decode("utf-8")
            try:
                return resp.status, json.loads(raw)
            except json.JSONDecodeError:
                return resp.status, raw
    except urllib.error.HTTPError as err:
        return err.code, json.loads(err.read().decode("utf-8"))


def login_demo(base_url: str, role: str) -> str:
    status, data = http_json(
        f"{base_url}/api/auth/demo-login",
        method="POST",
        payload={"role": role},
    )
    assert status == 200
    assert data["simulated_identity"] is True
    return data["token"]


class CandidateWorkflowApiTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tmpdir = tempfile.TemporaryDirectory()
        self.tmp_path = Path(self.tmpdir.name)
        self.db_path = self.tmp_path / "test_workflow.db"
        self.output_dir = self.tmp_path / "out"
        self.server = create_server(
            host="127.0.0.1",
            port=0,
            db_path=self.db_path,
            output_dir=self.output_dir,
            auth_secret="test-secret-key",
        )
        self.port = self.server.server_address[1]
        self.base_url = f"http://127.0.0.1:{self.port}"
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()
        self.tokens = {
            role: login_demo(self.base_url, role)
            for role in ("requester", "recruiter", "viewer", "owner", "agent")
        }

    def tearDown(self) -> None:
        self.server.shutdown()
        self.server.server_close()
        self.tmpdir.cleanup()

    def test_t01_normal_input_and_transitions(self) -> None:
        status, data = http_json(f"{self.base_url}/api/applications", token=self.tokens["recruiter"])
        self.assertEqual(status, 200)
        self.assertEqual(data["summary"]["total"], 24)
        self.assertEqual(data["summary"]["by_status"], {"pending": 10, "open": 9, "closed": 5})

        # Candidate (requester) creates a new synthetic application
        status, created = http_json(
            f"{self.base_url}/api/applications",
            method="POST",
            token=self.tokens["requester"],
            payload={
                "application_id": "APPLICATION-0025",
                "role": "requester",
                "submitted_date": "Submitted Date 6",
                "reviewer_role": "recruiter",
                "notes": "Synthetic candidate submission",
            },
        )
        self.assertEqual(status, 201)
        self.assertEqual(created["status"], "pending")
        self.assertEqual(created["progress"]["step"], 1)

        # Recruiter transitions pending -> open -> closed
        status, opened = http_json(
            f"{self.base_url}/api/applications/APPLICATION-0025/status",
            method="PATCH",
            token=self.tokens["recruiter"],
            payload={"status": "open", "reason": "Screening started"},
        )
        self.assertEqual(status, 200)
        self.assertEqual(opened["status"], "open")
        self.assertEqual(opened["progress"]["step"], 2)

        status, closed = http_json(
            f"{self.base_url}/api/applications/APPLICATION-0025/status",
            method="PATCH",
            token=self.tokens["recruiter"],
            payload={"status": "closed", "reason": "Decision finalized"},
        )
        self.assertEqual(status, 200)
        self.assertEqual(closed["status"], "closed")
        self.assertEqual(len(closed["history"]), 3)

    def test_t02_missing_or_empty_input_rejected_without_silent_defaults(self) -> None:
        # Empty creation payload
        status, err1 = http_json(
            f"{self.base_url}/api/applications",
            method="POST",
            token=self.tokens["requester"],
            payload={},
        )
        self.assertEqual(status, 422)
        self.assertEqual(err1["error"]["code"], "EMPTY_PAYLOAD")

        # Blank submitted_date
        status, err2 = http_json(
            f"{self.base_url}/api/applications",
            method="POST",
            token=self.tokens["requester"],
            payload={
                "application_id": "APPLICATION-0026",
                "role": "requester",
                "submitted_date": "   ",
                "reviewer_role": "recruiter",
            },
        )
        self.assertEqual(status, 422)
        self.assertEqual(err2["error"]["code"], "EMPTY_REQUIRED_FIELD")

        # Missing auth token on mutating request
        status, err3 = http_json(
            f"{self.base_url}/api/applications/APPLICATION-0001/status",
            method="PATCH",
            token=None,
            payload={"status": "open"},
        )
        self.assertEqual(status, 401)
        self.assertEqual(err3["error"]["code"], "MISSING_AUTH_TOKEN")

    def test_t03_constraint_and_rbac_violations(self) -> None:
        # Duplicate application_id -> 409 (requester creating duplicate requester ID)
        status, dup = http_json(
            f"{self.base_url}/api/applications",
            method="POST",
            token=self.tokens["requester"],
            payload={
                "application_id": "APPLICATION-0004",
                "role": "requester",
                "submitted_date": "Submitted Date 1",
                "reviewer_role": "recruiter",
            },
        )
        self.assertEqual(status, 409)
        self.assertEqual(dup["error"]["code"], "DUPLICATE_APPLICATION_ID")

        # Viewer cannot transition -> 403
        status, forbidden_viewer = http_json(
            f"{self.base_url}/api/applications/APPLICATION-0002/status",
            method="PATCH",
            token=self.tokens["viewer"],
            payload={"status": "open"},
        )
        self.assertEqual(status, 403)
        self.assertEqual(forbidden_viewer["error"]["code"], "FORBIDDEN_TRANSITION")

        # Requester cannot move pending -> open -> 403
        status, forbidden_req = http_json(
            f"{self.base_url}/api/applications/APPLICATION-0006/status",
            method="PATCH",
            token=self.tokens["requester"],
            payload={"status": "open"},
        )
        self.assertEqual(status, 403)
        self.assertEqual(forbidden_req["error"]["code"], "FORBIDDEN_TRANSITION")

        # Closed -> open is illegal (terminal state) -> 400
        status, illegal_closed = http_json(
            f"{self.base_url}/api/applications/APPLICATION-0004/status",
            method="PATCH",
            token=self.tokens["recruiter"],
            payload={"status": "open"},
        )
        self.assertEqual(status, 400)
        self.assertEqual(illegal_closed["error"]["code"], "TERMINAL_STATE_CLOSED")

        # Open -> pending regression is illegal -> 400
        status, illegal_regress = http_json(
            f"{self.base_url}/api/applications/APPLICATION-0011/status",
            method="PATCH",
            token=self.tokens["recruiter"],
            payload={"status": "pending"},
        )
        self.assertEqual(status, 400)
        self.assertEqual(illegal_regress["error"]["code"], "INVALID_STATUS_TRANSITION")

    def test_search_filter_and_validation_endpoint(self) -> None:
        status, filtered = http_json(
            f"{self.base_url}/api/applications?status=open&role=owner&q=0016",
            token=self.tokens["recruiter"],
        )
        self.assertEqual(status, 200)
        self.assertEqual(filtered["filtered_count"], 1)
        self.assertEqual(filtered["items"][0]["application_id"], "APPLICATION-0016")

        status, val = http_json(
            f"{self.base_url}/api/validation/run",
            method="POST",
            token=self.tokens["recruiter"],
        )
        self.assertEqual(status, 200)
        self.assertEqual(val["total"], 3)
        self.assertEqual(val["failed"], 0)
        self.assertEqual([r["test_id"] for r in val["results"]], ["T01", "T02", "T03"])

    def test_validation_suite_and_original_preservation(self) -> None:
        source_records = load_practice_records(DEFAULT_CSV_PATH, DEFAULT_JSON_PATH)
        self.assertEqual(len(source_records), 24)

        csv_out = self.tmp_path / "validation-results.csv"
        report = run_validation_suite(export_csv_path=csv_out)
        self.assertEqual(report["passed"], 3)
        self.assertEqual(report["failed"], 0)

        with csv_out.open("r", encoding="utf-8", newline="") as handle:
            rows = list(csv.DictReader(handle))
        self.assertEqual(len(rows), 3)
        self.assertTrue(all(r["pass_fail"] == "PASS" for r in rows))


if __name__ == "__main__":
    unittest.main(verbosity=2)
