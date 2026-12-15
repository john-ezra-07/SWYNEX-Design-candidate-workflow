/**
 * CSV and JSON input importers and output exporters.
 * Reads from data/original/* without modifying original files, and writes
 * cleaned CSV + import-report.json into data/output/.
 */

import fs from "node:fs";
import path from "node:path";
import { AppError } from "../errors.js";
import {
  APPLICATION_ROLES,
  REVIEWER_ROLES,
  STATUSES,
  requireNonEmpty,
  validateApplicationId,
  validateEnum,
  validateSubmittedDate,
} from "../workflow.js";

export const CORE_FIELDS = ["application_id", "role", "status", "submitted_date", "reviewer_role"];

/**
 * RFC-4180 compliant CSV parser for simple and quoted cells.
 */
export function parseCsv(text) {
  const lines = text.replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n").filter((l) => l.length > 0);
  if (lines.length === 0) {
    throw new AppError(400, "EMPTY_CSV", "CSV input is empty.");
  }

  const parseLine = (line) => {
    const cells = [];
    let current = "";
    let inQuotes = false;
    for (let i = 0; i < line.length; i += 1) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          current += '"';
          i += 1;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === "," && !inQuotes) {
        cells.push(current);
        current = "";
      } else {
        current += ch;
      }
    }
    cells.push(current);
    return cells;
  };

  const headers = parseLine(lines[0]).map((h) => h.trim());
  const rows = [];
  for (let i = 1; i < lines.length; i += 1) {
    const values = parseLine(lines[i]);
    if (values.length !== headers.length) {
      throw new AppError(400, "MALFORMED_CSV_ROW", `CSV row ${i + 1} column count mismatch.`);
    }
    const obj = {};
    headers.forEach((h, idx) => {
      obj[h] = values[idx];
    });
    rows.push(obj);
  }
  return { headers, rows };
}

function escapeCsvCell(value) {
  const str = String(value ?? "");
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function serializeCsv(headers, records) {
  const headerLine = headers.map(escapeCsvCell).join(",");
  const dataLines = records.map((rec) =>
    headers.map((h) => escapeCsvCell(rec[h])).join(",")
  );
  return `${[headerLine, ...dataLines].join("\n")}\n`;
}

/**
 * Validate imported rows record-by-record, collecting validation errors and duplicate IDs
 * without silently replacing missing values or modifying submitted_date placeholders.
 */
export function validateImportBatch(rawRecords) {
  if (!Array.isArray(rawRecords) || rawRecords.length === 0) {
    throw new AppError(400, "EMPTY_IMPORT", "Import data must be a non-empty array of records.");
  }

  const seenIds = new Set();
  const cleanedRecords = [];
  const validationErrors = [];
  let rejectedRecords = 0;
  let duplicateRecords = 0;

  rawRecords.forEach((raw, idx) => {
    const rowNumber = idx + 1;
    const rowErrors = [];
    const appIdRaw = raw?.application_id;
    const appIdLabel = typeof appIdRaw === "string" ? appIdRaw.trim() : "";

    for (const field of CORE_FIELDS) {
      const val = raw?.[field];
      if (val === undefined || val === null || typeof val !== "string" || !val.trim()) {
        rowErrors.push({
          row_number: rowNumber,
          application_id: appIdLabel || null,
          field,
          code: "MISSING_OR_EMPTY_FIELD",
          message: `Required field '${field}' is missing or empty; value not silently replaced.`,
        });
      }
    }

    let isDuplicate = false;
    if (rowErrors.length === 0) {
      const application_id = raw.application_id.trim();
      const role = raw.role.trim();
      const status = raw.status.trim();
      const submitted_date = raw.submitted_date; // Preserve verbatim as supplied
      const reviewer_role = raw.reviewer_role.trim();

      if (!APPLICATION_ROLES.includes(role)) {
        rowErrors.push({
          row_number: rowNumber,
          application_id,
          field: "role",
          code: "INVALID_ROLE",
          message: `Invalid role '${role}'. Allowed: ${APPLICATION_ROLES.join(", ")}.`,
        });
      }
      if (!STATUSES.includes(status)) {
        rowErrors.push({
          row_number: rowNumber,
          application_id,
          field: "status",
          code: "INVALID_STATUS",
          message: `Invalid status '${status}'. Allowed: ${STATUSES.join(", ")}.`,
        });
      }
      if (!REVIEWER_ROLES.includes(reviewer_role)) {
        rowErrors.push({
          row_number: rowNumber,
          application_id,
          field: "reviewer_role",
          code: "INVALID_REVIEWER_ROLE",
          message: `Invalid reviewer_role '${reviewer_role}'. Allowed: ${REVIEWER_ROLES.join(", ")}.`,
        });
      }
      if (seenIds.has(application_id)) {
        isDuplicate = true;
        rowErrors.push({
          row_number: rowNumber,
          application_id,
          field: "application_id",
          code: "DUPLICATE_APPLICATION_ID",
          message: `Duplicate application_id '${application_id}' detected.`,
        });
      }

      if (rowErrors.length === 0) {
        seenIds.add(application_id);
        cleanedRecords.push({
          application_id,
          role,
          status,
          submitted_date,
          reviewer_role,
        });
      }
    }

    if (rowErrors.length > 0) {
      rejectedRecords += 1;
      if (isDuplicate) duplicateRecords += 1;
      validationErrors.push(...rowErrors);
    }
  });

  return {
    total_input_records: rawRecords.length,
    successfully_imported_records: cleanedRecords.length,
    rejected_records: rejectedRecords,
    duplicate_records: duplicateRecords,
    validation_errors: validationErrors,
    cleanedRecords,
  };
}

export function validateImportedRecords(rawRecords) {
  const result = validateImportBatch(rawRecords);
  if (result.rejected_records > 0) {
    throw new AppError(400, "IMPORT_VALIDATION_FAILED", "Import contains invalid or duplicate records.", {
      validation_errors: result.validation_errors,
    });
  }
  return result.cleanedRecords.map((rec) => ({
    application_id: validateApplicationId(rec.application_id),
    role: validateEnum(rec.role, APPLICATION_ROLES, "role"),
    status: validateEnum(rec.status, STATUSES, "status"),
    submitted_date: validateSubmittedDate(requireNonEmpty(rec.submitted_date, "submitted_date")),
    reviewer_role: validateEnum(rec.reviewer_role, REVIEWER_ROLES, "reviewer_role"),
  }));
}

export function readCsvImport(csvPath) {
  const text = fs.readFileSync(csvPath, "utf8");
  const { headers, rows } = parseCsv(text);
  for (const field of CORE_FIELDS) {
    if (!headers.includes(field)) {
      throw new AppError(400, "MISSING_CSV_COLUMN", `CSV is missing required column '${field}'.`);
    }
  }
  return validateImportedRecords(rows);
}

export function readJsonImport(jsonPath) {
  const text = fs.readFileSync(jsonPath, "utf8");
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new AppError(400, "INVALID_JSON_INPUT", "JSON import file is not valid JSON.");
  }
  return validateImportedRecords(parsed);
}

export function importPracticeDataOnStartup(repo, csvPath, jsonPath, outputDir) {
  if (repo.countAll() > 0) {
    return repo.countAll();
  }
  const csvText = fs.readFileSync(csvPath, "utf8");
  const { headers, rows } = parseCsv(csvText);
  for (const field of CORE_FIELDS) {
    if (!headers.includes(field)) {
      throw new AppError(400, "MISSING_CSV_COLUMN", `CSV is missing required column '${field}'.`);
    }
  }
  const batch = validateImportBatch(rows);

  let jsonParity = null;
  if (jsonPath && fs.existsSync(jsonPath)) {
    const jsonRecords = readJsonImport(jsonPath);
    jsonParity = JSON.stringify(batch.cleanedRecords) === JSON.stringify(jsonRecords);
  }

  const count = repo.replaceAllWithSeedRecords(batch.cleanedRecords, path.basename(csvPath));

  if (outputDir) {
    fs.mkdirSync(outputDir, { recursive: true });
    fs.writeFileSync(
      path.join(outputDir, "applications-cleaned.csv"),
      serializeCsv(CORE_FIELDS, batch.cleanedRecords),
      "utf8"
    );
    const report = {
      imported_at: new Date().toISOString().replace(/\.\d{3}Z$/, "Z"),
      source_files: { csv: csvPath, json: jsonPath },
      preserved_fields: CORE_FIELDS,
      total_input_records: batch.total_input_records,
      successfully_imported_records: batch.successfully_imported_records,
      rejected_records: batch.rejected_records,
      duplicate_records: batch.duplicate_records,
      validation_errors: batch.validation_errors,
      json_parity_matches: jsonParity,
    };
    fs.writeFileSync(
      path.join(outputDir, "import-report.json"),
      `${JSON.stringify(report, null, 2)}\n`,
      "utf8"
    );
  }

  return count;
}

export function exportWorkingFiles(repo, outputDir) {
  if (!outputDir) return;
  fs.mkdirSync(outputDir, { recursive: true });
  const { rows } = repo.list({});
  const exportHeaders = [
    "application_id",
    "role",
    "status",
    "submitted_date",
    "reviewer_role",
    "is_synthetic",
    "is_seed_record",
    "notes",
    "created_at",
    "updated_at",
  ];
  fs.writeFileSync(path.join(outputDir, "working-applications.csv"), serializeCsv(exportHeaders, rows), "utf8");
  fs.writeFileSync(
    path.join(outputDir, "working-applications.json"),
    `${JSON.stringify(rows, null, 2)}\n`,
    "utf8"
  );
}
