"""End-to-end integration test executing the complete 6-step Candidate/Recruiter/Viewer user journey."""

from __future__ import annotations

import tempfile
import threading
import unittest
from pathlib import Path

from backend.server import create_server
from tests.test_validation import http_json, login_demo


class EndToEndUserJourneyTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tmpdir = tempfile.TemporaryDirectory()
        self.tmp_path = Path(self.tmpdir.name)
        self.server = create_server(
            host="127.0.0.1",
            port=0,
            db_path=self.tmp_path / "journey.db",
            output_dir=self.tmp_path / "out",
            auth_secret="journey-test-secret",
        )
        self.port = self.server.server_address[1]
        self.base_url = f"http://127.0.0.1:{self.port}"
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()

    def tearDown(self) -> None:
        self.server.shutdown()
        self.server.server_close()
        self.tmpdir.cleanup()

    def test_complete_user_journey_and_backend_permission_enforcement(self) -> None:
        # Step 0: Simulated demo login via /api/auth/demo-login (not raw role headers)
        candidate_token = login_demo(self.base_url, "requester")
        recruiter_token = login_demo(self.base_url, "recruiter")
        viewer_token = login_demo(self.base_url, "viewer")

        # 1. Candidate creates an application
        status, created = http_json(
            f"{self.base_url}/api/applications",
            method="POST",
            token=candidate_token,
            payload={
                "application_id": "APPLICATION-0025",
                "role": "requester",
                "submitted_date": "Submitted Date 6",
                "reviewer_role": "recruiter",
                "notes": "Journey test synthetic application",
            },
        )
        self.assertEqual(status, 201)
        self.assertEqual(created["application_id"], "APPLICATION-0025")
        self.assertEqual(created["status"], "pending")
        self.assertEqual(created["progress"]["step"], 1)
        self.assertEqual(created["permitted_actions"]["allowed_transitions"], [])

        # 2. Recruiter views the application (via search + details)
        status, rec_search = http_json(
            f"{self.base_url}/api/applications?q=0025&status=pending&role=requester",
            token=recruiter_token,
        )
        self.assertEqual(status, 200)
        self.assertEqual(rec_search["filtered_count"], 1)
        self.assertEqual(rec_search["summary"]["total"], 25)
        self.assertEqual(
            [a["to_status"] for a in rec_search["items"][0]["permitted_actions"]["allowed_transitions"]],
            ["closed", "open"],
        )

        # 3. Recruiter changes pending to open
        status, opened = http_json(
            f"{self.base_url}/api/applications/APPLICATION-0025/status",
            method="PATCH",
            token=recruiter_token,
            payload={"status": "open", "reason": "Recruiter started screening"},
        )
        self.assertEqual(status, 200)
        self.assertEqual(opened["status"], "open")
        self.assertEqual(opened["progress"]["step"], 2)

        # 4. Candidate views the updated status
        status, cand_view = http_json(
            f"{self.base_url}/api/applications/APPLICATION-0025",
            token=candidate_token,
        )
        self.assertEqual(status, 200)
        self.assertEqual(cand_view["status"], "open")
        self.assertEqual(cand_view["progress"]["step"], 2)
        self.assertEqual(cand_view["permitted_actions"]["allowed_transitions"], [])

        # 5. Recruiter changes open to closed
        status, closed = http_json(
            f"{self.base_url}/api/applications/APPLICATION-0025/status",
            method="PATCH",
            token=recruiter_token,
            payload={"status": "closed", "reason": "Final review completed"},
        )
        self.assertEqual(status, 200)
        self.assertEqual(closed["status"], "closed")
        self.assertEqual(closed["progress"]["step"], 3)
        self.assertEqual(closed["permitted_actions"]["allowed_transitions"], [])

        # 6. Viewer attempts to change status and is rejected by backend
        status, viewer_detail = http_json(
            f"{self.base_url}/api/applications/APPLICATION-0002",
            token=viewer_token,
        )
        self.assertEqual(status, 200)
        self.assertEqual(viewer_detail["permitted_actions"]["allowed_transitions"], [])

        status, viewer_reject = http_json(
            f"{self.base_url}/api/applications/APPLICATION-0002/status",
            method="PATCH",
            token=viewer_token,
            payload={"status": "open", "actor_role": "recruiter"},
        )
        self.assertEqual(status, 403)
        self.assertEqual(viewer_reject["error"]["code"], "FORBIDDEN_TRANSITION")

        # Verify APPLICATION-0002 remained pending and REJECTED entry was logged
        status, verify_0002 = http_json(
            f"{self.base_url}/api/applications/APPLICATION-0002/history",
            token=viewer_token,
        )
        self.assertEqual(status, 200)
        self.assertEqual(verify_0002["history"][-1]["result"], "REJECTED")
        self.assertEqual(verify_0002["history"][-1]["acting_demo_role"], "viewer")

        # Verify CSV & JSON exports + Validation Dashboard API
        status, csv_export = http_json(f"{self.base_url}/api/export/csv", token=recruiter_token)
        self.assertEqual(status, 200)
        self.assertIn("APPLICATION-0025,requester,closed,Submitted Date 6,recruiter", csv_export)

        status, json_export = http_json(f"{self.base_url}/api/export/json", token=candidate_token)
        self.assertEqual(status, 200)
        self.assertEqual(json_export["total"], 7)  # 6 seed requester + APPLICATION-0025

        status, val = http_json(f"{self.base_url}/api/validation", token=viewer_token)
        self.assertEqual(status, 200)
        self.assertEqual(val["passed"], 3)
        self.assertEqual(val["failed"], 0)


if __name__ == "__main__":
    unittest.main(verbosity=2)
