/**
 * Express application factory wiring SQLite, seed import, simulated auth, routes, and error handlers.
 */

import cors from "cors";
import express from "express";
import {
  ApplicationRepository,
  DEFAULT_CSV_PATH,
  DEFAULT_DB_PATH,
  DEFAULT_JSON_PATH,
  DEFAULT_OUTPUT_DIR,
  DEFAULT_SCHEMA_PATH,
  openDatabase,
} from "./db.js";
import { errorHandler, notFoundHandler } from "./errors.js";
import { exportWorkingFiles, importPracticeDataOnStartup } from "./importers/importData.js";
import { createTokenSigner } from "./middleware/auth.js";
import { createApiRouter } from "./routes/api.js";

export function createApp({
  dbPath = DEFAULT_DB_PATH,
  schemaPath = DEFAULT_SCHEMA_PATH,
  csvPath = DEFAULT_CSV_PATH,
  jsonPath = DEFAULT_JSON_PATH,
  outputDir = DEFAULT_OUTPUT_DIR,
  authSecret,
} = {}) {
  const db = openDatabase(dbPath, schemaPath);
  const repo = new ApplicationRepository(db);
  importPracticeDataOnStartup(repo, csvPath, jsonPath, outputDir);
  exportWorkingFiles(repo, outputDir);

  const tokenSigner = createTokenSigner(authSecret);
  const app = express();

  app.use(cors());
  app.use(express.json({ limit: "1mb" }));

  app.use(
    "/api",
    createApiRouter({
      repo,
      tokenSigner,
      csvPath,
      jsonPath,
      schemaPath,
      outputDir,
    })
  );

  app.use(notFoundHandler);
  app.use(errorHandler);

  return { app, db, repo, tokenSigner };
}
