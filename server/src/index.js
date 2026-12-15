/**
 * HTTP server entrypoint for the Node.js + Express Candidate Workflow backend.
 */

import { createApp } from "./app.js";

const HOST = process.env.HOST || "127.0.0.1";
const PORT = Number(process.env.PORT || 8000);

const { app, db } = createApp();

const server = app.listen(PORT, HOST, () => {
  console.log(`Candidate Workflow Express API listening on http://${HOST}:${PORT} (synthetic practice data)`);
});

function shutdown() {
  console.log("\nShutting down Express API...");
  server.close(() => {
    db.close();
    process.exit(0);
  });
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
