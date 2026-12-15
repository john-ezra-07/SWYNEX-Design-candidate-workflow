/**
 * Express REST API router for the Candidate Workflow Management System.
 */

import path from "node:path";
import express from "express";
import { AppError } from "../errors.js";
import {
  CORE_FIELDS,
  exportWorkingFiles,
  parseCsv,
  readCsvImport,
  readJsonImport,
  serializeCsv,
  validateImportedRecords,
} from "../importers/importData.js";
import {
  DEMO_AUTH_DISCLAIMER,
  DEMO_IDENTITIES,
  requireDemoAuth,
} from "../middleware/auth.js";
import { runValidationSuite } from "../validation.js";
import {
  ALL_ACTOR_ROLES,
  APPLICATION_ROLES,
  REVIEWER_ROLES,
  ROLE_METADATA,
  STATUSES,
  STATUS_PROGRESS,
  assertCanCreateApplication,
  assertCanManageRecord,
  assertCanReadApplication,
  defaultEngine,
  formatApplication,
  getScopedRoleFilter,
  validateApplicationId,
  validateEnum,
  validateSubmittedDate,
} from "../workflow.js";

export function createApiRouter({
  repo,
  tokenSigner,
  csvPath,
  jsonPath,
  schemaPath,
  outputDir,
}) {
  const router = express.Router();
  const auth = requireDemoAuth(tokenSigner);
  let latestValidation = null;

  const refreshExports = () => exportWorkingFiles(repo, outputDir);

  // Public health & metadata endpoints
  router.get("/health", (_req, res) => {
    res.json({
      status: "ok",
      runtime: "node-express",
      synthetic_only: true,
      total_applications: repo.countAll(),
    });
  });

  router.get("/meta", (_req, res) => {
    res.json({
      demo_auth_disclaimer: DEMO_AUTH_DISCLAIMER,
      synthetic_data_notice: "All records are fictional synthetic practice data.",
      application_roles: APPLICATION_ROLES,
      reviewer_roles: REVIEWER_ROLES,
      all_actor_roles: ALL_ACTOR_ROLES,
      statuses: STATUSES,
      status_progress: STATUS_PROGRESS,
      roles: ROLE_METADATA,
      workflow_matrix: defaultEngine.exportMatrixMetadata(),
      demo_identities: Object.values(DEMO_IDENTITIES),
    });
  });

  /**
   * Simulated Demo Login: issues a server-signed HMAC token mapped to a server-side identity.
   * Never trusts role claims directly from subsequent request bodies/headers.
   */
  router.post("/auth/demo-login", (req, res, next) => {
    try {
      const { identity_id: identityIdRaw, role: requestedDemoRole } = req.body || {};
      let resolvedId = identityIdRaw;

      if (!resolvedId && requestedDemoRole) {
        const match = Object.values(DEMO_IDENTITIES).find((id) => id.role === requestedDemoRole);
        resolvedId = match?.identityId;
      }

      if (!resolvedId || !DEMO_IDENTITIES[resolvedId]) {
        throw new AppError(
          400,
          "INVALID_DEMO_IDENTITY",
          "Provide a valid simulated 'identity_id' (e.g. demo-requester, demo-recruiter, demo-viewer).",
          { available_identities: Object.keys(DEMO_IDENTITIES) }
        );
      }

      const token = tokenSigner.signIdentity(resolvedId);
      const actor = DEMO_IDENTITIES[resolvedId];
      res.json({
        token,
        actor: {
          ...actor,
          roleMetadata: ROLE_METADATA[actor.role],
        },
        simulated_identity: true,
        disclaimer: DEMO_AUTH_DISCLAIMER,
      });
    } catch (err) {
      next(err);
    }
  });

  // Protected Application CRUD & Workflow endpoints
  router.get("/applications", auth, (req, res, next) => {
    try {
      const actorRole = req.actor.role;
      const status = req.query.status ? validateEnum(req.query.status, STATUSES, "status") : undefined;
      const role = req.query.role ? validateEnum(req.query.role, APPLICATION_ROLES, "role") : undefined;
      const reviewerRole = req.query.reviewer_role
        ? validateEnum(req.query.reviewer_role, REVIEWER_ROLES, "reviewer_role")
        : undefined;
      const query = typeof req.query.q === "string" ? req.query.q : undefined;

      const scopedRole = getScopedRoleFilter(actorRole);
      const { rows, summary } = repo.list({
        status,
        role,
        reviewerRole,
        query,
        scopedRole,
      });

      res.json({
        actor_role: actorRole,
        scoped_to_role: scopedRole,
        items: rows.map((row) => formatApplication(row, actorRole)),
        filtered_count: rows.length,
        summary,
      });
    } catch (err) {
      next(err);
    }
  });

  router.get("/applications/:id", auth, (req, res, next) => {
    try {
      const actorRole = req.actor.role;
      const appId = validateApplicationId(req.params.id);
      const row = repo.findById(appId);
      if (!row) {
        throw new AppError(404, "APPLICATION_NOT_FOUND", `Application '${appId}' was not found.`);
      }
      assertCanReadApplication(actorRole, row);

      const formatted = formatApplication(row, actorRole);
      formatted.history = repo.getHistory(appId);
      res.json(formatted);
    } catch (err) {
      next(err);
    }
  });

  router.post("/applications", auth, (req, res, next) => {
    try {
      const actorRole = req.actor.role;
      const body = req.body;
      if (!body || typeof body !== "object" || Array.isArray(body) || Object.keys(body).length === 0) {
        throw new AppError(
          400,
          "EMPTY_PAYLOAD",
          "Request body cannot be empty; required fields: application_id, role, submitted_date, reviewer_role."
        );
      }

      const applicationId = validateApplicationId(body.application_id);
      const requestedRole = validateEnum(body.role, APPLICATION_ROLES, "role");
      assertCanCreateApplication(actorRole, requestedRole);

      const submittedDate = validateSubmittedDate(body.submitted_date);
      const reviewerRole = validateEnum(body.reviewer_role, REVIEWER_ROLES, "reviewer_role");

      if (body.status !== undefined) {
        const requestedStatus = validateEnum(body.status, STATUSES, "status");
        if (requestedStatus !== "pending") {
          throw new AppError(400, "INVALID_INITIAL_STATUS", "New applications must start in 'pending' status.");
        }
      }

      let notes = "";
      if (body.notes !== undefined && body.notes !== null) {
        if (typeof body.notes !== "string") {
          throw new AppError(400, "INVALID_FIELD_TYPE", "Field 'notes' must be a string.");
        }
        notes = body.notes.trim();
      }

      if (repo.findById(applicationId)) {
        throw new AppError(409, "DUPLICATE_APPLICATION_ID", `Application '${applicationId}' already exists.`);
      }

      const created = repo.insertApplication(
        {
          application_id: applicationId,
          role: requestedRole,
          submitted_date: submittedDate,
          reviewer_role: reviewerRole,
          notes,
        },
        actorRole
      );
      refreshExports();

      const formatted = formatApplication(created, actorRole);
      formatted.history = repo.getHistory(applicationId);
      res.status(201).json(formatted);
    } catch (err) {
      next(err);
    }
  });

  router.patch("/applications/:id/status", auth, (req, res, next) => {
    try {
      const actorRole = req.actor.role;
      const appId = validateApplicationId(req.params.id);
      const body = req.body;
      if (!body || typeof body !== "object" || Object.keys(body).length === 0) {
        throw new AppError(400, "EMPTY_PAYLOAD", "Request body must include 'status'.");
      }

      const existing = repo.findById(appId);
      if (!existing) {
        throw new AppError(404, "APPLICATION_NOT_FOUND", `Application '${appId}' was not found.`);
      }

      let reason = "";
      if (body.reason !== undefined && body.reason !== null) {
        if (typeof body.reason !== "string") {
          throw new AppError(400, "INVALID_FIELD_TYPE", "Field 'reason' must be a string.");
        }
        reason = body.reason.trim();
      }

      const decision = defaultEngine.evaluateTransition({
        applicationId: appId,
        currentStatus: existing.status,
        targetStatus: body.status,
        actorRole,
        reason,
      });

      if (!decision.allowed) {
        const audit = decision.auditRecord;
        repo.recordAuditEntry({
          applicationId: audit.application_id,
          actorRole: audit.acting_demo_role,
          action: audit.action,
          fromStatus: audit.previous_status,
          toStatus: audit.new_status,
          result: audit.result,
          reason: audit.reason,
          timestamp: audit.timestamp,
        });
        throw decision.error;
      }

      const updated = repo.transitionStatus(
        appId,
        existing.status,
        decision.new_status,
        actorRole,
        decision.auditRecord.reason,
        decision.auditRecord.timestamp
      );
      refreshExports();

      const formatted = formatApplication(updated, actorRole);
      formatted.history = repo.getHistory(appId);
      res.json(formatted);
    } catch (err) {
      next(err);
    }
  });

  router.patch("/applications/:id/reviewer", auth, (req, res, next) => {
    try {
      const actorRole = req.actor.role;
      assertCanManageRecord(actorRole);
      const appId = validateApplicationId(req.params.id);
      const existing = repo.findById(appId);
      if (!existing) {
        throw new AppError(404, "APPLICATION_NOT_FOUND", `Application '${appId}' was not found.`);
      }
      if (existing.status === "closed") {
        throw new AppError(400, "APPLICATION_CLOSED", "Cannot reassign reviewer_role on a closed application.");
      }

      const nextReviewer = validateEnum(req.body?.reviewer_role, REVIEWER_ROLES, "reviewer_role");
      if (existing.reviewer_role === nextReviewer) {
        throw new AppError(400, "NOOP_REASSIGNMENT", `reviewer_role is already '${nextReviewer}'.`);
      }

      const updated = repo.updateApplication(
        appId,
        { reviewer_role: nextReviewer },
        actorRole,
        "ASSIGN_REVIEWER",
        `Reviewer role changed from '${existing.reviewer_role}' to '${nextReviewer}'`
      );
      refreshExports();

      const formatted = formatApplication(updated, actorRole);
      formatted.history = repo.getHistory(appId);
      res.json(formatted);
    } catch (err) {
      next(err);
    }
  });

  router.patch("/applications/:id/notes", auth, (req, res, next) => {
    try {
      const actorRole = req.actor.role;
      assertCanManageRecord(actorRole);
      const appId = validateApplicationId(req.params.id);
      const existing = repo.findById(appId);
      if (!existing) {
        throw new AppError(404, "APPLICATION_NOT_FOUND", `Application '${appId}' was not found.`);
      }
      if (existing.status === "closed") {
        throw new AppError(400, "APPLICATION_CLOSED", "Cannot update notes on a closed application.");
      }
      if (typeof req.body?.notes !== "string") {
        throw new AppError(400, "INVALID_FIELD_TYPE", "Field 'notes' must be a string.");
      }

      const updated = repo.updateApplication(
        appId,
        { notes: req.body.notes.trim() },
        actorRole,
        "UPDATE_NOTES",
        "Updated synthetic application notes"
      );
      refreshExports();

      const formatted = formatApplication(updated, actorRole);
      formatted.history = repo.getHistory(appId);
      res.json(formatted);
    } catch (err) {
      next(err);
    }
  });

  router.delete("/applications/:id", auth, (req, res, next) => {
    try {
      const actorRole = req.actor.role;
      assertCanManageRecord(actorRole);
      const appId = validateApplicationId(req.params.id);
      const existing = repo.findById(appId);
      if (!existing) {
        throw new AppError(404, "APPLICATION_NOT_FOUND", `Application '${appId}' was not found.`);
      }
      if (existing.is_seed_record) {
        throw new AppError(
          400,
          "SEED_RECORD_PROTECTED",
          "Original synthetic seed records cannot be deleted; use demo reset instead."
        );
      }
      repo.deleteApplication(appId);
      refreshExports();
      res.json({ deleted: true, application_id: appId });
    } catch (err) {
      next(err);
    }
  });

  router.get("/applications/:id/history", auth, (req, res, next) => {
    try {
      const actorRole = req.actor.role;
      const appId = validateApplicationId(req.params.id);
      const existing = repo.findById(appId);
      if (!existing) {
        throw new AppError(404, "APPLICATION_NOT_FOUND", `Application '${appId}' was not found.`);
      }
      assertCanReadApplication(actorRole, existing);

      const history = repo.getHistory(appId);
      res.json({
        application_id: appId,
        total: history.length,
        history,
      });
    } catch (err) {
      next(err);
    }
  });

  // CSV & JSON Input Importers (recruiter-only)
  router.post("/import/csv", auth, (req, res, next) => {
    try {
      assertCanManageRecord(req.actor.role);
      let records;
      let sourceLabel = path.basename(csvPath);
      if (typeof req.body?.csv === "string") {
        const { headers, rows } = parseCsv(req.body.csv);
        for (const field of CORE_FIELDS) {
          if (!headers.includes(field)) {
            throw new AppError(400, "MISSING_CSV_COLUMN", `CSV missing column '${field}'.`);
          }
        }
        records = validateImportedRecords(rows);
        sourceLabel = "uploaded-csv";
      } else {
        records = readCsvImport(csvPath);
      }
      const imported = repo.replaceAllWithSeedRecords(records, sourceLabel);
      refreshExports();
      res.json({ imported, source: sourceLabel });
    } catch (err) {
      next(err);
    }
  });

  router.post("/import/json", auth, (req, res, next) => {
    try {
      assertCanManageRecord(req.actor.role);
      let records;
      let sourceLabel = path.basename(jsonPath);
      if (req.body?.records !== undefined) {
        records = validateImportedRecords(req.body.records);
        sourceLabel = "uploaded-json";
      } else {
        records = readJsonImport(jsonPath);
      }
      const imported = repo.replaceAllWithSeedRecords(records, sourceLabel);
      refreshExports();
      res.json({ imported, source: sourceLabel });
    } catch (err) {
      next(err);
    }
  });

  router.post("/demo/reset", auth, (_req, res, next) => {
    try {
      const records = readCsvImport(csvPath);
      const count = repo.replaceAllWithSeedRecords(records, path.basename(csvPath));
      refreshExports();
      res.json({ reset: true, total_applications: count });
    } catch (err) {
      next(err);
    }
  });

  // CSV & JSON Output Exporters (scoped by actor role)
  router.get("/export/csv", auth, (req, res, next) => {
    try {
      const scopedRole = getScopedRoleFilter(req.actor.role);
      const { rows } = repo.list({ scopedRole });
      const csvText = serializeCsv(CORE_FIELDS, rows);
      res.setHeader("Content-Type", "text/csv; charset=utf-8");
      res.setHeader("Content-Disposition", 'attachment; filename="applications-export.csv"');
      res.send(csvText);
    } catch (err) {
      next(err);
    }
  });

  router.get("/export/json", auth, (req, res, next) => {
    try {
      const scopedRole = getScopedRoleFilter(req.actor.role);
      const { rows } = repo.list({ scopedRole });
      res.setHeader("Content-Disposition", 'attachment; filename="applications-export.json"');
      res.json({
        exported_at: new Date().toISOString(),
        actor_role: req.actor.role,
        synthetic_only: true,
        total: rows.length,
        records: rows.map((row) => formatApplication(row, req.actor.role)),
      });
    } catch (err) {
      next(err);
    }
  });

  // Validation endpoints
  router.get("/validation", auth, (_req, res, next) => {
    try {
      if (!latestValidation) {
        latestValidation = runValidationSuite({
          csvPath,
          jsonPath,
          schemaPath,
          exportCsvPath: outputDir ? path.join(outputDir, "validation-results.csv") : null,
        });
      }
      res.json(latestValidation);
    } catch (err) {
      next(err);
    }
  });

  router.post("/validation/run", auth, (_req, res, next) => {
    try {
      latestValidation = runValidationSuite({
        csvPath,
        jsonPath,
        schemaPath,
        exportCsvPath: outputDir ? path.join(outputDir, "validation-results-node.csv") : null,
      });
      res.json(latestValidation);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
