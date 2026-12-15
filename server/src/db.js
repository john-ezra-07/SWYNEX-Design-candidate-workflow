/**
 * SQLite database initialization, schema application, and repository queries.
 */

import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const PROJECT_ROOT = path.resolve(__dirname, "..", "..");
export const DEFAULT_SCHEMA_PATH = path.join(PROJECT_ROOT, "db", "schema.sql");
export const DEFAULT_CSV_PATH = path.join(PROJECT_ROOT, "data", "original", "practice-data.csv");
export const DEFAULT_JSON_PATH = path.join(PROJECT_ROOT, "data", "original", "mock-input.json");
export const DEFAULT_DICTIONARY_PATH = path.join(PROJECT_ROOT, "data", "original", "data-dictionary.csv");
export const DEFAULT_OUTPUT_DIR = path.join(PROJECT_ROOT, "data", "output");
export const DEFAULT_DB_PATH = path.join(PROJECT_ROOT, "output", "workflow-node.db");

export function utcNowIso() {
  return new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
}

/**
 * Open a SQLite database connection (built-in node:sqlite) and apply schema.sql idempotently.
 */
export function openDatabase(dbPath = DEFAULT_DB_PATH, schemaPath = DEFAULT_SCHEMA_PATH) {
  if (dbPath !== ":memory:") {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }
  const db = new DatabaseSync(dbPath);
  db.exec("PRAGMA foreign_keys = ON;");
  if (dbPath !== ":memory:") {
    db.exec("PRAGMA journal_mode = WAL;");
  }
  const schemaSql = fs.readFileSync(schemaPath, "utf8");
  db.exec(schemaSql);
  const auditCols = db.prepare("PRAGMA table_info(application_audit_logs)").all().map((c) => c.name);
  if (!auditCols.includes("result")) {
    db.exec("ALTER TABLE application_audit_logs ADD COLUMN result TEXT NOT NULL DEFAULT 'ALLOWED'");
  }
  // Provide transaction helper matching better-sqlite3 ergonomics
  db.transaction = (fn) => () => {
    db.exec("BEGIN");
    try {
      const result = fn();
      db.exec("COMMIT");
      return result;
    } catch (err) {
      db.exec("ROLLBACK");
      throw err;
    }
  };
  return db;
}

/**
 * Application repository encapsulating all SQLite CRUD and audit log persistence.
 */
export class ApplicationRepository {
  constructor(db) {
    this.db = db;
  }

  countAll() {
    const row = this.db.prepare("SELECT COUNT(*) AS cnt FROM applications").get();
    return row.cnt;
  }

  list({ status, role, reviewerRole, query, scopedRole } = {}) {
    const clauses = [];
    const params = [];

    if (scopedRole) {
      clauses.push("role = ?");
      params.push(scopedRole);
    }
    if (status) {
      clauses.push("status = ?");
      params.push(status);
    }
    if (role) {
      clauses.push("role = ?");
      params.push(role);
    }
    if (reviewerRole) {
      clauses.push("reviewer_role = ?");
      params.push(reviewerRole);
    }
    if (query && query.trim()) {
      clauses.push("LOWER(application_id) LIKE ?");
      params.push(`%${query.trim().toLowerCase()}%`);
    }

    const where = clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "";
    const rows = this.db
      .prepare(
        `SELECT application_id, role, status, submitted_date, reviewer_role,
                is_synthetic, is_seed_record, notes, created_at, updated_at
         FROM applications
         ${where}
         ORDER BY application_id ASC`
      )
      .all(...params);

    const summaryRows = scopedRole
      ? this.db
          .prepare("SELECT role, status, reviewer_role FROM applications WHERE role = ?")
          .all(scopedRole)
      : this.db.prepare("SELECT role, status, reviewer_role FROM applications").all();

    const byStatus = { pending: 0, open: 0, closed: 0 };
    const byRole = { owner: 0, agent: 0, requester: 0 };
    const byReviewerRole = { recruiter: 0, viewer: 0 };

    for (const r of summaryRows) {
      byStatus[r.status] += 1;
      byRole[r.role] += 1;
      byReviewerRole[r.reviewer_role] += 1;
    }

    return {
      rows,
      summary: {
        total: summaryRows.length,
        by_status: byStatus,
        by_role: byRole,
        by_reviewer_role: byReviewerRole,
      },
    };
  }

  findById(applicationId) {
    return (
      this.db
        .prepare(
          `SELECT application_id, role, status, submitted_date, reviewer_role,
                  is_synthetic, is_seed_record, notes, created_at, updated_at
           FROM applications
           WHERE application_id = ?`
        )
        .get(applicationId) || null
    );
  }

  getHistory(applicationId) {
    const rows = this.db
      .prepare(
        `SELECT id, application_id, actor_role, action, from_status, to_status, result, reason, created_at
         FROM application_audit_logs
         WHERE application_id = ?
         ORDER BY id ASC`
      )
      .all(applicationId);

    return rows.map((row) => ({
      ...row,
      previous_status: row.from_status,
      new_status: row.to_status,
      acting_demo_role: row.actor_role,
      timestamp: row.created_at,
    }));
  }

  insertApplication(record, actorRole, reason = "Synthetic application created") {
    const now = utcNowIso();
    const insertApp = this.db.prepare(
      `INSERT INTO applications (
         application_id, role, status, submitted_date, reviewer_role,
         is_synthetic, is_seed_record, notes, created_at, updated_at
       ) VALUES (?, ?, 'pending', ?, ?, 1, 0, ?, ?, ?)`
    );
    const insertLog = this.db.prepare(
      `INSERT INTO application_audit_logs (
         application_id, actor_role, action, from_status, to_status, reason, created_at
       ) VALUES (?, ?, 'CREATE', NULL, 'pending', ?, ?)`
    );

    const tx = this.db.transaction(() => {
      insertApp.run(
        record.application_id,
        record.role,
        record.submitted_date,
        record.reviewer_role,
        record.notes || "",
        now,
        now
      );
      insertLog.run(record.application_id, actorRole, reason, now);
    });
    tx();
    return this.findById(record.application_id);
  }

  updateApplication(applicationId, updates, actorRole, actionLabel = "UPDATE_NOTES", reason = "Updated record") {
    const now = utcNowIso();
    const fields = [];
    const values = [];

    if (updates.reviewer_role !== undefined) {
      fields.push("reviewer_role = ?");
      values.push(updates.reviewer_role);
    }
    if (updates.notes !== undefined) {
      fields.push("notes = ?");
      values.push(updates.notes);
    }
    fields.push("updated_at = ?");
    values.push(now, applicationId);

    const current = this.findById(applicationId);
    const updateStmt = this.db.prepare(
      `UPDATE applications SET ${fields.join(", ")} WHERE application_id = ?`
    );
    const insertLog = this.db.prepare(
      `INSERT INTO application_audit_logs (
         application_id, actor_role, action, from_status, to_status, reason, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?)`
    );

    const tx = this.db.transaction(() => {
      updateStmt.run(...values);
      insertLog.run(applicationId, actorRole, actionLabel, current.status, current.status, reason, now);
    });
    tx();
    return this.findById(applicationId);
  }

  recordAuditEntry({
    applicationId,
    actorRole,
    action = "STATUS_TRANSITION",
    fromStatus = null,
    toStatus = null,
    result = "ALLOWED",
    reason = "",
    timestamp = utcNowIso(),
  }) {
    this.db
      .prepare(
        `INSERT INTO application_audit_logs (
           application_id, actor_role, action, from_status, to_status, result, reason, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(applicationId, actorRole, action, fromStatus, toStatus, result, reason, timestamp);
  }

  transitionStatus(applicationId, fromStatus, toStatus, actorRole, reason, timestamp = utcNowIso()) {
    const updateStmt = this.db.prepare(
      "UPDATE applications SET status = ?, updated_at = ? WHERE application_id = ?"
    );
    const insertLog = this.db.prepare(
      `INSERT INTO application_audit_logs (
         application_id, actor_role, action, from_status, to_status, result, reason, created_at
       ) VALUES (?, ?, 'STATUS_TRANSITION', ?, ?, 'ALLOWED', ?, ?)`
    );

    const tx = this.db.transaction(() => {
      updateStmt.run(toStatus, timestamp, applicationId);
      insertLog.run(
        applicationId,
        actorRole,
        fromStatus,
        toStatus,
        reason || `Transitioned from ${fromStatus} to ${toStatus}`,
        timestamp
      );
    });
    tx();
    return this.findById(applicationId);
  }

  deleteApplication(applicationId) {
    const stmt = this.db.prepare("DELETE FROM applications WHERE application_id = ?");
    const info = stmt.run(applicationId);
    return info.changes > 0;
  }

  replaceAllWithSeedRecords(records, sourceName = "practice-data.csv") {
    const now = utcNowIso();
    const insertApp = this.db.prepare(
      `INSERT INTO applications (
         application_id, role, status, submitted_date, reviewer_role,
         is_synthetic, is_seed_record, notes, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, 1, 1, '', ?, ?)`
    );
    const insertLog = this.db.prepare(
      `INSERT INTO application_audit_logs (
         application_id, actor_role, action, from_status, to_status, reason, created_at
       ) VALUES (?, 'system', 'IMPORT', NULL, ?, ?, ?)`
    );

    const tx = this.db.transaction(() => {
      this.db.prepare("DELETE FROM application_audit_logs").run();
      this.db.prepare("DELETE FROM applications").run();
      for (const rec of records) {
        insertApp.run(
          rec.application_id,
          rec.role,
          rec.status,
          rec.submitted_date,
          rec.reviewer_role,
          now,
          now
        );
        insertLog.run(
          rec.application_id,
          rec.status,
          `Imported synthetic practice record from ${sourceName}`,
          now
        );
      }
    });
    tx();
    return records.length;
  }
}
