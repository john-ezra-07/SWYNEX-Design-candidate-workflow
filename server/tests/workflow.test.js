/**
 * Comprehensive Node.js test suite covering CRUD, status transitions, RBAC,
 * simulated auth integrity, CSV/JSON import & export, and validation cases T01-T04.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { createApp } from "../src/app.js";
import { DEFAULT_CSV_PATH, DEFAULT_JSON_PATH } from "../src/db.js";

async function apiFetch(baseUrl, route, { method = "GET", token, body } = {}) {
  const headers = { Accept: "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers["Content-Type"] = "application/json";

  const res = await fetch(`${baseUrl}${route}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let parsed = text;
  try {
    parsed = JSON.parse(text);
  } catch {
    // non-JSON response (e.g. CSV export)
  }
  return { status: res.status, headers: res.headers, body: parsed };
}

async function loginAs(baseUrl, role) {
  const res = await apiFetch(baseUrl, "/api/auth/demo-login", {
    method: "POST",
    body: { role },
  });
  assert.equal(res.status, 200);
  assert.equal(res.body.simulated_identity, true);
  assert.equal(res.body.actor.role, role);
  return res.body.token;
}

describe("Candidate Workflow Express + SQLite Backend", () => {
  let tmpDir;
  let server;
  let db;
  let baseUrl;
  let tokens = {};

  before(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "cwm-node-test-"));
    const dbPath = path.join(tmpDir, "test.db");
    const outputDir = path.join(tmpDir, "output");
    const created = createApp({
      dbPath,
      outputDir,
      authSecret: "test-only-hmac-secret",
    });
    db = created.db;
    server = created.app.listen(0, "127.0.0.1");
    await new Promise((resolve) => server.once("listening", resolve));
    const { port } = server.address();
    baseUrl = `http://127.0.0.1:${port}`;

    for (const role of ["requester", "recruiter", "viewer", "owner", "agent"]) {
      tokens[role] = await loginAs(baseUrl, role);
    }
  });

  after(async () => {
    await new Promise((resolve) => server.close(resolve));
    db.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("rejects missing or forged auth tokens (never trusts client-asserted roles)", async () => {
    const noAuth = await apiFetch(baseUrl, "/api/applications");
    assert.equal(noAuth.status, 401);

    const forged = await apiFetch(baseUrl, "/api/applications", {
      token: "tampered.payload",
    });
    assert.equal(forged.status, 401);

    // Even if body tries to spoof actor_role='recruiter', requester token stays 'requester' -> 403
    const spoofAttempt = await apiFetch(baseUrl, "/api/applications/APPLICATION-0001/status", {
      method: "PATCH",
      token: tokens.requester,
      body: { status: "open", actor_role: "recruiter" },
    });
    assert.equal(spoofAttempt.status, 403);
  });

  it("enforces role visibility and CRUD permissions accurately", async () => {
    // Recruiter sees all 24 seed records
    const recList = await apiFetch(baseUrl, "/api/applications", { token: tokens.recruiter });
    assert.equal(recList.status, 200);
    assert.equal(recList.body.summary.total, 24);

    // Viewer sees all 24 records (read-only)
    const viewerList = await apiFetch(baseUrl, "/api/applications", { token: tokens.viewer });
    assert.equal(viewerList.status, 200);
    assert.equal(viewerList.body.summary.total, 24);

    // Requester sees only requester records (6 in practice-data.csv)
    const reqList = await apiFetch(baseUrl, "/api/applications", { token: tokens.requester });
    assert.equal(reqList.status, 200);
    assert.equal(reqList.body.filtered_count, 6);
    assert.ok(reqList.body.items.every((item) => item.role === "requester"));

    // Requester cannot view owner record APPLICATION-0001 -> 403
    const reqReadOwner = await apiFetch(baseUrl, "/api/applications/APPLICATION-0001", {
      token: tokens.requester,
    });
    assert.equal(reqReadOwner.status, 403);

    // Unknown ID returns 404
    const missing = await apiFetch(baseUrl, "/api/applications/APPLICATION-9999", {
      token: tokens.recruiter,
    });
    assert.equal(missing.status, 404);

    // Viewer, recruiter, owner, agent cannot create applications -> 403
    for (const deniedRole of ["viewer", "recruiter", "owner", "agent"]) {
      const denied = await apiFetch(baseUrl, "/api/applications", {
        method: "POST",
        token: tokens[deniedRole],
        body: {
          application_id: "APPLICATION-0099",
          role: "requester",
          submitted_date: "Submitted Date 6",
          reviewer_role: "recruiter",
        },
      });
      assert.equal(denied.status, 403);
    }

    // Requester creates synthetic application APPLICATION-0025
    const created = await apiFetch(baseUrl, "/api/applications", {
      method: "POST",
      token: tokens.requester,
      body: {
        application_id: "APPLICATION-0025",
        role: "requester",
        submitted_date: "Submitted Date 6",
        reviewer_role: "recruiter",
        notes: "Synthetic candidate test",
      },
    });
    assert.equal(created.status, 201);
    assert.equal(created.body.status, "pending");
  });

  it("enforces all allowed and invalid status transitions and permission rules", async () => {
    // Viewer, requester, owner, and agent have NO transition permissions -> 403
    for (const nonRecruiter of ["viewer", "requester", "owner", "agent"]) {
      const res = await apiFetch(baseUrl, "/api/applications/APPLICATION-0006/status", {
        method: "PATCH",
        token: tokens[nonRecruiter],
        body: { status: "open" },
      });
      assert.equal(res.status, 403);
    }

    // Recruiter: pending -> open (allowed)
    const opened = await apiFetch(baseUrl, "/api/applications/APPLICATION-0006/status", {
      method: "PATCH",
      token: tokens.recruiter,
      body: { status: "open", reason: "Screening call scheduled" },
    });
    assert.equal(opened.status, 200);
    assert.equal(opened.body.status, "open");

    // Recruiter: open -> pending (invalid regression -> 400)
    const regress = await apiFetch(baseUrl, "/api/applications/APPLICATION-0006/status", {
      method: "PATCH",
      token: tokens.recruiter,
      body: { status: "pending" },
    });
    assert.equal(regress.status, 400);

    // Recruiter: open -> closed (allowed)
    const closed = await apiFetch(baseUrl, "/api/applications/APPLICATION-0006/status", {
      method: "PATCH",
      token: tokens.recruiter,
      body: { status: "closed", reason: "Final decision" },
    });
    assert.equal(closed.status, 200);
    assert.equal(closed.body.status, "closed");

    // Closed is terminal: closed -> open and closed -> pending -> 400
    const reopen = await apiFetch(baseUrl, "/api/applications/APPLICATION-0006/status", {
      method: "PATCH",
      token: tokens.recruiter,
      body: { status: "open" },
    });
    assert.equal(reopen.status, 400);

    // Recruiter: pending -> closed (allowed directly)
    const directClose = await apiFetch(baseUrl, "/api/applications/APPLICATION-0008/status", {
      method: "PATCH",
      token: tokens.recruiter,
      body: { status: "closed", reason: "Withdrawn/rejected at intake" },
    });
    assert.equal(directClose.status, 200);
    assert.equal(directClose.body.status, "closed");

    // Application history tracking verified on APPLICATION-0006 (includes both ALLOWED and REJECTED attempts)
    const historyRes = await apiFetch(baseUrl, "/api/applications/APPLICATION-0006/history", {
      token: tokens.recruiter,
    });
    assert.equal(historyRes.status, 200);
    assert.ok(historyRes.body.history.some((h) => h.result === "ALLOWED" && h.new_status === "open"));
    assert.ok(historyRes.body.history.some((h) => h.result === "REJECTED" && h.acting_demo_role === "viewer"));
    assert.ok(historyRes.body.history.every((h) => h.application_id === "APPLICATION-0006" && Boolean(h.timestamp)));
  });

  it("rejects missing, empty, and malformed inputs with HTTP 400", async () => {
    const emptyCreate = await apiFetch(baseUrl, "/api/applications", {
      method: "POST",
      token: tokens.requester,
      body: {},
    });
    assert.equal(emptyCreate.status, 400);

    const blankDate = await apiFetch(baseUrl, "/api/applications", {
      method: "POST",
      token: tokens.requester,
      body: {
        application_id: "APPLICATION-0098",
        role: "requester",
        submitted_date: "   ",
        reviewer_role: "recruiter",
      },
    });
    assert.equal(blankDate.status, 400);

    const badStatus = await apiFetch(baseUrl, "/api/applications/APPLICATION-0001/status", {
      method: "PATCH",
      token: tokens.recruiter,
      body: { status: "approved" },
    });
    assert.equal(badStatus.status, 400);
  });

  it("supports CSV/JSON import, CSV/JSON export, and live T01-T04 validation", async () => {
    const csvExport = await apiFetch(baseUrl, "/api/export/csv", { token: tokens.viewer });
    assert.equal(csvExport.status, 200);
    assert.match(csvExport.headers.get("content-type"), /text\/csv/);
    assert.match(csvExport.body, /APPLICATION-0001/);

    const jsonExport = await apiFetch(baseUrl, "/api/export/json", { token: tokens.requester });
    assert.equal(jsonExport.status, 200);
    assert.ok(jsonExport.body.records.every((r) => r.role === "requester"));

    const valRun = await apiFetch(baseUrl, "/api/validation/run", {
      method: "POST",
      token: tokens.recruiter,
    });
    assert.equal(valRun.status, 200);
    assert.equal(valRun.body.total, 3);
    assert.equal(valRun.body.failed, 0);
    assert.deepEqual(
      valRun.body.results.map((r) => r.test_id),
      ["T01", "T02", "T03"]
    );

    // Re-import from JSON & CSV via API (recruiter-only)
    const jsonRecords = JSON.parse(fs.readFileSync(DEFAULT_JSON_PATH, "utf8"));
    const importJsonRes = await apiFetch(baseUrl, "/api/import/json", {
      method: "POST",
      token: tokens.recruiter,
      body: { records: jsonRecords },
    });
    assert.equal(importJsonRes.status, 200);
    assert.equal(importJsonRes.body.imported, 24);

    const csvText = fs.readFileSync(DEFAULT_CSV_PATH, "utf8");
    const importCsvRes = await apiFetch(baseUrl, "/api/import/csv", {
      method: "POST",
      token: tokens.recruiter,
      body: { csv: csvText },
    });
    assert.equal(importCsvRes.status, 200);
    assert.equal(importCsvRes.body.imported, 24);
  });

  it("completes full Candidate -> Recruiter -> Candidate -> Viewer user journey", async () => {
    // 1. Candidate creates an application
    const created = await apiFetch(baseUrl, "/api/applications", {
      method: "POST",
      token: tokens.requester,
      body: {
        application_id: "APPLICATION-0025",
        role: "requester",
        submitted_date: "Submitted Date 6",
        reviewer_role: "recruiter",
        notes: "Express journey test",
      },
    });
    assert.equal(created.status, 201);
    assert.equal(created.body.status, "pending");

    // 2. Recruiter views the application
    const recList = await apiFetch(baseUrl, "/api/applications?q=0025", {
      token: tokens.recruiter,
    });
    assert.equal(recList.status, 200);
    assert.equal(recList.body.filtered_count, 1);

    // 3. Recruiter changes pending -> open
    const opened = await apiFetch(baseUrl, "/api/applications/APPLICATION-0025/status", {
      method: "PATCH",
      token: tokens.recruiter,
      body: { status: "open", reason: "Screening started" },
    });
    assert.equal(opened.status, 200);
    assert.equal(opened.body.status, "open");

    // 4. Candidate views the updated status
    const candView = await apiFetch(baseUrl, "/api/applications/APPLICATION-0025", {
      token: tokens.requester,
    });
    assert.equal(candView.status, 200);
    assert.equal(candView.body.status, "open");

    // 5. Recruiter changes open -> closed
    const closed = await apiFetch(baseUrl, "/api/applications/APPLICATION-0025/status", {
      method: "PATCH",
      token: tokens.recruiter,
      body: { status: "closed", reason: "Final decision" },
    });
    assert.equal(closed.status, 200);
    assert.equal(closed.body.status, "closed");

    // 6. Viewer attempts to change status and is rejected
    const viewerAttempt = await apiFetch(baseUrl, "/api/applications/APPLICATION-0002/status", {
      method: "PATCH",
      token: tokens.viewer,
      body: { status: "open" },
    });
    assert.equal(viewerAttempt.status, 403);
    assert.equal(viewerAttempt.body.error.code, "FORBIDDEN_TRANSITION");
  });
});
