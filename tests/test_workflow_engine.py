"""Exhaustive automated unit tests for the dedicated WorkflowEngine."""

from __future__ import annotations

import tempfile
import unittest
from pathlib import Path

from backend.db import (
    DEFAULT_CSV_PATH,
    DEFAULT_JSON_PATH,
    get_application,
    seed_database,
    transition_application_status,
)
from backend.workflow_engine import (
    ALL_ACTOR_ROLES,
    ALLOWED_TRANSITIONS,
    STATUSES,
    WorkflowEngine,
    WorkflowError,
)


class WorkflowEngineUnitTests(unittest.TestCase):
    def test_exhaustive_transition_and_permission_matrix(self) -> None:
        """Verify every (current_status, target_status, actor_role) combination against the matrix."""
        engine = WorkflowEngine()
        evaluated = 0

        for current_status in STATUSES:
            for target_status in STATUSES:
                for actor_role in ALL_ACTOR_ROLES:
                    evaluated += 1
                    res = engine.evaluate_transition(
                        application_id="APPLICATION-0001",
                        current_status=current_status,
                        target_status=target_status,
                        actor_role=actor_role,
                        reason="Matrix test",
                    )
                    allowed_actors = ALLOWED_TRANSITIONS.get((current_status, target_status))
                    should_succeed = allowed_actors is not None and actor_role in allowed_actors

                    self.assertEqual(
                        res.allowed,
                        should_succeed,
                        f"Mismatch for {current_status}->{target_status} as {actor_role}",
                    )
                    self.assertEqual(res.audit_record.application_id, "APPLICATION-0001")
                    self.assertEqual(res.audit_record.previous_status, current_status)
                    self.assertEqual(res.audit_record.new_status, target_status)
                    self.assertEqual(res.audit_record.acting_demo_role, actor_role)
                    self.assertTrue(bool(res.audit_record.timestamp))

                    if should_succeed:
                        self.assertEqual(res.audit_record.result, "ALLOWED")
                        self.assertIsNone(res.error)
                        self.assertEqual(res.new_status, target_status)
                    else:
                        self.assertEqual(res.audit_record.result, "REJECTED")
                        self.assertIsNotNone(res.error)
                        self.assertEqual(res.new_status, current_status)
                        if current_status == "closed":
                            self.assertEqual(res.error.status_code, 400)
                            self.assertEqual(res.error.code, "TERMINAL_STATE_CLOSED")
                        elif allowed_actors is None:
                            self.assertEqual(res.error.status_code, 400)
                        else:
                            self.assertEqual(res.error.status_code, 403)

        self.assertEqual(evaluated, 45)
        self.assertEqual(len(engine.history), 45)

    def test_owner_and_agent_remain_strictly_restricted(self) -> None:
        engine = WorkflowEngine()
        for restricted_role in ("owner", "agent"):
            with self.assertRaises(WorkflowError) as ctx_create:
                engine.can_create_application(restricted_role, restricted_role)
            self.assertEqual(ctx_create.exception.status_code, 403)

            with self.assertRaises(WorkflowError) as ctx_manage:
                engine.can_manage_record(restricted_role)
            self.assertEqual(ctx_manage.exception.status_code, 403)

            for status in STATUSES:
                actions = engine.get_permitted_actions(status, restricted_role)
                self.assertFalse(actions["can_create"])
                self.assertFalse(actions["can_edit_notes"])
                self.assertFalse(actions["can_reassign_reviewer"])
                self.assertEqual(actions["allowed_transitions"], [])

    def test_invalid_inputs_and_closed_terminal_errors(self) -> None:
        engine = WorkflowEngine()

        bad_target = engine.evaluate_transition("APPLICATION-0001", "pending", "approved", "recruiter")
        self.assertFalse(bad_target.allowed)
        self.assertEqual(bad_target.error.status_code, 400)
        self.assertEqual(bad_target.audit_record.result, "REJECTED")

        empty_target = engine.evaluate_transition("APPLICATION-0001", "pending", "", "recruiter")
        self.assertFalse(empty_target.allowed)
        self.assertEqual(empty_target.error.status_code, 400)

        closed_reopen = engine.evaluate_transition("APPLICATION-0004", "closed", "open", "recruiter")
        self.assertFalse(closed_reopen.allowed)
        self.assertEqual(closed_reopen.error.code, "TERMINAL_STATE_CLOSED")
        self.assertIn("closed", closed_reopen.error.message.lower())

    def test_sqlite_audit_history_records_both_allowed_and_rejected_transitions(self) -> None:
        with tempfile.TemporaryDirectory() as tmpdir:
            db_path = Path(tmpdir) / "engine_audit.db"
            seed_database(db_path, DEFAULT_CSV_PATH, DEFAULT_JSON_PATH, force_reset=True, export_dir=None)

            # 1) Rejected attempt by restricted 'owner' on pending APPLICATION-0001
            with self.assertRaises(WorkflowError) as ctx_owner:
                transition_application_status(
                    db_path,
                    "APPLICATION-0001",
                    {"status": "open"},
                    actor_role="owner",
                    export_dir=None,
                )
            self.assertEqual(ctx_owner.exception.status_code, 403)

            # 2) Allowed transition by 'recruiter': pending -> open
            opened = transition_application_status(
                db_path,
                "APPLICATION-0001",
                {"status": "open", "reason": "Screening"},
                actor_role="recruiter",
                export_dir=None,
            )
            self.assertEqual(opened["status"], "open")

            # 3) Rejected backward regression by 'recruiter': open -> pending
            with self.assertRaises(WorkflowError) as ctx_regress:
                transition_application_status(
                    db_path,
                    "APPLICATION-0001",
                    {"status": "pending"},
                    actor_role="recruiter",
                    export_dir=None,
                )
            self.assertEqual(ctx_regress.exception.status_code, 400)

            # Verify audit history contains IMPORT, REJECTED, ALLOWED, REJECTED with all 6 fields
            app = get_application(db_path, "APPLICATION-0001", actor_role="recruiter")
            self.assertEqual(app["status"], "open")
            self.assertEqual(len(app["history"]), 4)
            results = [entry["result"] for entry in app["history"]]
            self.assertEqual(results, ["ALLOWED", "REJECTED", "ALLOWED", "REJECTED"])

            rejected_entry = app["history"][1]
            self.assertEqual(rejected_entry["application_id"], "APPLICATION-0001")
            self.assertEqual(rejected_entry["previous_status"], "pending")
            self.assertEqual(rejected_entry["new_status"], "open")
            self.assertEqual(rejected_entry["acting_demo_role"], "owner")
            self.assertTrue(bool(rejected_entry["timestamp"]))
            self.assertEqual(rejected_entry["result"], "REJECTED")


if __name__ == "__main__":
    unittest.main(verbosity=2)
