"""Zero-dependency HTTP REST API server matching the Node.js Express API contract."""

from __future__ import annotations
import os
import argparse
import base64
import csv
import hashlib
import hmac
import io
import json
import secrets
import sys
import time
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any
from urllib.parse import parse_qs, unquote, urlparse

from backend.db import (
    CORE_FIELDS,
    DEFAULT_DB_PATH,
    DEFAULT_OUTPUT_DIR,
    create_application,
    get_application,
    list_applications,
    reassign_reviewer,
    seed_database,
    transition_application_status,
    update_application_notes,
    utc_now_iso,
)
from backend.validation import DATA_OUTPUT_VALIDATION_CSV, run_validation_suite
from backend.workflow import (
    ALL_ACTOR_ROLES,
    APPLICATION_ROLES,
    REVIEWER_ROLES,
    ROLE_METADATA,
    STATUS_PROGRESS,
    STATUSES,
    WorkflowError,
    default_engine,
)

DEMO_AUTH_DISCLAIMER = (
    "Simulated demo identity only (server-signed prototype token). "
    "Not secure production authentication."
)

DEMO_IDENTITIES: dict[str, dict[str, Any]] = {
    "demo-requester": {
        "identityId": "demo-requester",
        "displayName": "Demo Candidate (Requester)",
        "role": "requester",
        "isSimulated": True,
    },
    "demo-recruiter": {
        "identityId": "demo-recruiter",
        "displayName": "Demo Recruiter (Reviewer)",
        "role": "recruiter",
        "isSimulated": True,
    },
    "demo-viewer": {
        "identityId": "demo-viewer",
        "displayName": "Demo Viewer (Read-Only)",
        "role": "viewer",
        "isSimulated": True,
    },
    "demo-owner": {
        "identityId": "demo-owner",
        "displayName": "Demo Owner (Restricted)",
        "role": "owner",
        "isSimulated": True,
    },
    "demo-agent": {
        "identityId": "demo-agent",
        "displayName": "Demo Agent (Restricted)",
        "role": "agent",
        "isSimulated": True,
    },
}


class TokenSigner:
    """Server-side HMAC-SHA256 signer for simulated demo identity tokens."""

    def __init__(self, secret: str | None = None) -> None:
        self._secret = (secret or secrets.token_hex(32)).encode("utf-8")

    def sign_identity(self, identity_id: str) -> str:
        if identity_id not in DEMO_IDENTITIES:
            raise WorkflowError(400, "UNKNOWN_DEMO_IDENTITY", f"Unknown demo identity '{identity_id}'.")
        payload_bytes = json.dumps(
            {"sub": identity_id, "simulated": True, "iat": int(time.time() * 1000)}
        ).encode("utf-8")
        payload_b64 = base64.urlsafe_b64encode(payload_bytes).rstrip(b"=").decode("ascii")
        sig_bytes = hmac.new(self._secret, payload_b64.encode("ascii"), hashlib.sha256).digest()
        sig_b64 = base64.urlsafe_b64encode(sig_bytes).rstrip(b"=").decode("ascii")
        return f"{payload_b64}.{sig_b64}"

    def verify_token(self, token: str) -> dict[str, Any]:
        parts = token.split(".")
        if len(parts) != 2:
            raise WorkflowError(401, "INVALID_AUTH_TOKEN", "Malformed demo session token.")
        payload_b64, provided_sig = parts
        expected_sig_bytes = hmac.new(
            self._secret, payload_b64.encode("ascii"), hashlib.sha256
        ).digest()
        expected_sig = base64.urlsafe_b64encode(expected_sig_bytes).rstrip(b"=").decode("ascii")
        if not hmac.compare_digest(provided_sig, expected_sig):
            raise WorkflowError(401, "INVALID_AUTH_SIGNATURE", "Demo session token signature verification failed.")

        padded = payload_b64 + "=" * (-len(payload_b64) % 4)
        try:
            decoded = json.loads(base64.urlsafe_b64decode(padded).decode("utf-8"))
        except Exception as exc:
            raise WorkflowError(401, "INVALID_AUTH_TOKEN", "Unreadable demo session token payload.") from exc

        identity = DEMO_IDENTITIES.get(decoded.get("sub"))
        if not identity:
            raise WorkflowError(401, "UNKNOWN_DEMO_IDENTITY", "Token references an unknown simulated identity.")
        return identity


class WorkflowContext:
    """Mutable runtime configuration for the HTTP handler."""

    def __init__(
        self,
        db_path: Path = DEFAULT_DB_PATH,
        output_dir: Path = DEFAULT_OUTPUT_DIR,
        auth_secret: str | None = None,
    ) -> None:
        self.db_path = db_path
        self.output_dir = output_dir
        self.signer = TokenSigner(auth_secret)
        self.latest_validation: dict[str, Any] | None = None


class WorkflowRequestHandler(BaseHTTPRequestHandler):
    """REST API request handler delegating all validation and RBAC to backend services."""

    server_version = "CandidateWorkflowAPI/1.0"

    @property
    def ctx(self) -> WorkflowContext:
        return self.server.context  # type: ignore[attr-defined]

    def log_message(self, format: str, *args: Any) -> None:  # noqa: A002
        sys.stderr.write(f"[API] {self.address_string()} - {format % args}\n")

    def _send_cors_headers(self) -> None:
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, PATCH, DELETE, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type, Authorization")

    def _send_json(self, status_code: int, payload: dict[str, Any]) -> None:
        body = (json.dumps(payload, indent=2) + "\n").encode("utf-8")
        self.send_response(status_code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self._send_cors_headers()
        self.end_headers()
        self.wfile.write(body)

    def _send_csv(self, status_code: int, csv_text: str, filename: str = "applications-export.csv") -> None:
        body = csv_text.encode("utf-8")
        self.send_response(status_code)
        self.send_header("Content-Type", "text/csv; charset=utf-8")
        self.send_header("Content-Disposition", f'attachment; filename="{filename}"')
        self.send_header("Content-Length", str(len(body)))
        self._send_cors_headers()
        self.end_headers()
        self.wfile.write(body)

    def _read_json_body(self) -> dict[str, Any]:
        length_header = self.headers.get("Content-Length")
        if not length_header:
            return {}
        try:
            length = int(length_header)
        except ValueError as exc:
            raise WorkflowError(400, "INVALID_CONTENT_LENGTH", "Invalid Content-Length header.") from exc
        if length <= 0:
            return {}
        raw = self.rfile.read(length)
        try:
            parsed = json.loads(raw.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError) as exc:
            raise WorkflowError(400, "INVALID_JSON", "Request body must be valid JSON.") from exc
        if not isinstance(parsed, dict):
            raise WorkflowError(422, "INVALID_PAYLOAD_TYPE", "JSON request body must be an object.")
        return parsed

    def _authenticate_actor(self) -> dict[str, Any]:
        auth_header = self.headers.get("Authorization", "")
        if not auth_header.startswith("Bearer "):
            raise WorkflowError(
                401,
                "MISSING_AUTH_TOKEN",
                "Missing Authorization: Bearer <demo-token>. Obtain one from POST /api/auth/demo-login.",
            )
        token = auth_header[len("Bearer ") :].strip()
        return self.ctx.signer.verify_token(token)

    def do_OPTIONS(self) -> None:  # noqa: N802
        self.send_response(HTTPStatus.NO_CONTENT)
        self._send_cors_headers()
        self.send_header("Content-Length", "0")
        self.end_headers()

 
    def do_HEAD(self) -> None:  # noqa: N802
        parsed = urlparse(self.path)
        path = parsed.path.rstrip("/") or "/"

        if path == "/api/health":
            self.send_response(200)
            self._send_cors_headers()
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", "0")
            self.end_headers()
            return

        self.send_error(404, "Not Found")


    def do_GET(self) -> None:  # noqa: N802
        parsed = urlparse(self.path)
        path = parsed.path.rstrip("/") or "/"
        query_params = parse_qs(parsed.query)

        try:
            if path == "/api/health":
                data = list_applications(self.ctx.db_path, actor_role="viewer")
                self._send_json(
                    200,
                    {
                        "status": "ok",
                        "synthetic_only": True,
                        "total_applications": data["summary"]["total"],
                    },
                )
                return

            if path == "/api/meta":
                self._send_json(
                    200,
                    {
                        "demo_auth_disclaimer": DEMO_AUTH_DISCLAIMER,
                        "synthetic_data_notice": "All records are fictional synthetic practice data.",
                        "application_roles": list(APPLICATION_ROLES),
                        "reviewer_roles": list(REVIEWER_ROLES),
                        "all_actor_roles": list(ALL_ACTOR_ROLES),
                        "statuses": list(STATUSES),
                        "status_progress": STATUS_PROGRESS,
                        "roles": ROLE_METADATA,
                        "workflow_matrix": default_engine.export_matrix_metadata(),
                        "demo_identities": list(DEMO_IDENTITIES.values()),
                    },
                )
                return

            actor = self._authenticate_actor()
            actor_role = actor["role"]

            if path == "/api/applications":
                result = list_applications(
                    self.ctx.db_path,
                    actor_role=actor_role,
                    status=query_params.get("status", [None])[0],
                    role=query_params.get("role", [None])[0],
                    reviewer_role=query_params.get("reviewer_role", [None])[0],
                    query=query_params.get("q", [None])[0],
                )
                result["scoped_to_role"] = default_engine.get_scoped_role_filter(actor_role)
                self._send_json(200, result)
                return

            if path.startswith("/api/applications/"):
                subpath = path[len("/api/applications/") :]
                if subpath.endswith("/history"):
                    app_id = unquote(subpath[: -len("/history")])
                    if "/" in app_id or not app_id:
                        raise WorkflowError(404, "NOT_FOUND", f"Endpoint '{path}' not found.")
                    app = get_application(self.ctx.db_path, app_id, actor_role=actor_role)
                    self._send_json(
                        200,
                        {"application_id": app_id, "total": len(app["history"]), "history": app["history"]},
                    )
                    return

                app_id = unquote(subpath)
                if "/" in app_id or not app_id:
                    raise WorkflowError(404, "NOT_FOUND", f"Endpoint '{path}' not found.")
                result = get_application(self.ctx.db_path, app_id, actor_role=actor_role)
                self._send_json(200, result)
                return

            if path == "/api/export/csv":
                data = list_applications(self.ctx.db_path, actor_role=actor_role)
                buf = io.StringIO()
                writer = csv.DictWriter(buf, fieldnames=list(CORE_FIELDS))
                writer.writeheader()
                for item in data["items"]:
                    writer.writerow({field: item[field] for field in CORE_FIELDS})
                self._send_csv(200, buf.getvalue())
                return

            if path == "/api/export/json":
                data = list_applications(self.ctx.db_path, actor_role=actor_role)
                self._send_json(
                    200,
                    {
                        "exported_at": utc_now_iso(),
                        "actor_role": actor_role,
                        "synthetic_only": True,
                        "total": len(data["items"]),
                        "records": data["items"],
                    },
                )
                return

            if path == "/api/validation":
                if self.ctx.latest_validation is None:
                    self.ctx.latest_validation = run_validation_suite(DATA_OUTPUT_VALIDATION_CSV)
                self._send_json(200, self.ctx.latest_validation)
                return

            raise WorkflowError(404, "NOT_FOUND", f"Endpoint '{path}' not found.")
        except WorkflowError as err:
            self._send_json(err.status_code, err.to_dict())

    def do_POST(self) -> None:  # noqa: N802
        path = urlparse(self.path).path.rstrip("/") or "/"
        try:
            body = self._read_json_body()

            if path == "/api/auth/demo-login":
                identity_id = body.get("identity_id")
                requested_role = body.get("role")
                if not identity_id and requested_role:
                    for item in DEMO_IDENTITIES.values():
                        if item["role"] == requested_role:
                            identity_id = item["identityId"]
                            break
                if not identity_id or identity_id not in DEMO_IDENTITIES:
                    raise WorkflowError(
                        400,
                        "INVALID_DEMO_IDENTITY",
                        "Provide a valid simulated 'identity_id' (e.g. demo-requester, demo-recruiter, demo-viewer).",
                    )
                token = self.ctx.signer.sign_identity(identity_id)
                actor = DEMO_IDENTITIES[identity_id]
                self._send_json(
                    200,
                    {
                        "token": token,
                        "actor": {**actor, "roleMetadata": ROLE_METADATA[actor["role"]]},
                        "simulated_identity": True,
                        "disclaimer": DEMO_AUTH_DISCLAIMER,
                    },
                )
                return

            actor = self._authenticate_actor()
            actor_role = actor["role"]

            if path == "/api/applications":
                created = create_application(
                    self.ctx.db_path,
                    body,
                    actor_role=actor_role,
                    export_dir=self.ctx.output_dir,
                )
                self._send_json(201, created)
                return

            if path == "/api/validation/run":
                self.ctx.latest_validation = run_validation_suite(DATA_OUTPUT_VALIDATION_CSV)
                self._send_json(200, self.ctx.latest_validation)
                return

            if path == "/api/demo/reset":
                count = seed_database(
                    self.ctx.db_path,
                    force_reset=True,
                    export_dir=self.ctx.output_dir,
                )
                self._send_json(200, {"reset": True, "total_applications": count})
                return

            raise WorkflowError(404, "NOT_FOUND", f"Endpoint '{path}' not found.")
        except WorkflowError as err:
            self._send_json(err.status_code, err.to_dict())

    def do_PATCH(self) -> None:  # noqa: N802
        path = urlparse(self.path).path.rstrip("/") or "/"
        try:
            actor = self._authenticate_actor()
            actor_role = actor["role"]
            body = self._read_json_body()
            parts = path.strip("/").split("/")

            if len(parts) == 4 and parts[0] == "api" and parts[1] == "applications":
                app_id = unquote(parts[2])
                action = parts[3]
                if action == "status":
                    updated = transition_application_status(
                        self.ctx.db_path,
                        app_id,
                        body,
                        actor_role=actor_role,
                        export_dir=self.ctx.output_dir,
                    )
                    self._send_json(200, updated)
                    return
                if action == "reviewer":
                    updated = reassign_reviewer(
                        self.ctx.db_path,
                        app_id,
                        body,
                        actor_role=actor_role,
                        export_dir=self.ctx.output_dir,
                    )
                    self._send_json(200, updated)
                    return
                if action == "notes":
                    updated = update_application_notes(
                        self.ctx.db_path,
                        app_id,
                        body,
                        actor_role=actor_role,
                        export_dir=self.ctx.output_dir,
                    )
                    self._send_json(200, updated)
                    return

            raise WorkflowError(404, "NOT_FOUND", f"Endpoint '{path}' not found.")
        except WorkflowError as err:
            self._send_json(err.status_code, err.to_dict())


def create_server(
    host: str = "127.0.0.1",
    port: int = 8000,
    db_path: Path = DEFAULT_DB_PATH,
    output_dir: Path = DEFAULT_OUTPUT_DIR,
    auth_secret: str | None = None,
) -> ThreadingHTTPServer:
    """Initialize DB, seed practice data if needed, and return a configured HTTP server."""
    seed_database(db_path, export_dir=output_dir)
    server = ThreadingHTTPServer((host, port), WorkflowRequestHandler)
    server.context = WorkflowContext(db_path=db_path, output_dir=output_dir, auth_secret=auth_secret)  # type: ignore[attr-defined]
    return server

def main() -> None:
    parser = argparse.ArgumentParser(
        description="Run Candidate Workflow Management API server."
    )

    parser.add_argument(
        "--host",
        default=os.environ.get("HOST", "0.0.0.0"),
        help="Bind host"
    )

    parser.add_argument(
        "--port",
        type=int,
        default=int(os.environ.get("PORT", "8000")),
        help="Bind port"
    )

    args = parser.parse_args()

    server = create_server(host=args.host, port=args.port)

    print(
        f"Candidate Workflow API listening on "
        f"http://{args.host}:{args.port} (synthetic practice data)"
    )

    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nShutting down server...")
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
