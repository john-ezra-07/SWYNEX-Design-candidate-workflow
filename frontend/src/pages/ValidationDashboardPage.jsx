import React, { useCallback, useEffect, useState } from "react";
import { api } from "../api/client.js";
import {
  CheckCircleIcon,
  CheckShieldIcon,
  LayersIcon,
  RefreshIcon,
  XCircleIcon,
} from "../components/Icons.jsx";
import { EmptyState, ErrorBanner, LoadingState, NoticeBanner } from "../components/StateFeedback.jsx";
import { StatusBadge } from "../components/StatusBadge.jsx";

export function ValidationDashboardPage() {
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState(null);

  const fetchValidation = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getValidation();
      setReport(res);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchValidation();
  }, [fetchValidation]);

  const handleRunSuite = async () => {
    setRunning(true);
    setError(null);
    try {
      const res = await api.runValidation();
      setReport(res);
    } catch (err) {
      setError(err);
    } finally {
      setRunning(false);
    }
  };

  const results = report?.results || [];

  return (
    <>
      <div className="page-header">
        <div>
          <h1 className="page-title">Validation Dashboard</h1>
          <p className="page-subtitle">
            Automated QA verification aligned with <span className="mono">validation-template.csv</span> across T01, T02, and T03.
          </p>
        </div>

        <button type="button" className="btn btn-primary" onClick={handleRunSuite} disabled={running || loading}>
          <RefreshIcon size={15} />
          <span>{running ? "Running Validation Suite..." : "Re-Run Validation Suite"}</span>
        </button>
      </div>

      <ErrorBanner error={error} onDismiss={() => setError(null)} />

      {report && (
        <>
          <NoticeBanner variant="info" title="Evidence Export:">
            Executed against an isolated SQLite database and exported to{" "}
            <span className="mono">data/output/validation-results.csv</span> (last run:{" "}
            <span className="mono">{report.run_at}</span>).
          </NoticeBanner>

          <div className="stats-grid" aria-label="Validation summary">
            <div className="stat-card">
              <div className="stat-card-top">
                <div className="stat-label">Total Test Cases</div>
                <span className="stat-icon-badge"><LayersIcon size={15} /></span>
              </div>
              <div className="stat-value-row">
                <div className="stat-value">{report.total}</div>
                <span className="stat-indicator" aria-hidden="true" />
              </div>
            </div>

            <div className="stat-card">
              <div className="stat-card-top">
                <div className="stat-label">Passed Tests</div>
                <span className="stat-icon-badge pass"><CheckCircleIcon size={15} /></span>
              </div>
              <div className="stat-value-row">
                <div className="stat-value pass">{report.passed}</div>
                <span className="stat-indicator closed" aria-hidden="true" />
              </div>
            </div>

            <div className="stat-card">
              <div className="stat-card-top">
                <div className="stat-label">Failed Tests</div>
                <span className={`stat-icon-badge ${report.failed ? "fail" : ""}`}>
                  <XCircleIcon size={15} />
                </span>
              </div>
              <div className="stat-value-row">
                <div className={`stat-value ${report.failed ? "fail" : ""}`}>{report.failed}</div>
                <span className={`stat-indicator ${report.failed ? "fail" : ""}`} aria-hidden="true" />
              </div>
            </div>
          </div>
        </>
      )}

      <section className="card" aria-labelledby="validation-table-heading">
        <div className="card-header">
          <h2 id="validation-table-heading" className="card-title">
            <span className="card-title-icon"><CheckShieldIcon size={17} /></span>
            <span>Validation Results</span>
          </h2>
          {report && (
            <span className={`badge ${report.failed === 0 ? "badge-pass" : "badge-fail"}`}>
              <span className="badge-dot" aria-hidden="true" />
              <span>{report.failed === 0 ? "All Checks Passing" : `${report.failed} Failed`}</span>
            </span>
          )}
        </div>

        {loading ? (
          <LoadingState message="Executing validation suite..." />
        ) : results.length === 0 ? (
          <EmptyState title="No validation results yet" />
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Test ID</th>
                  <th>Test Case</th>
                  <th>Expected Result</th>
                  <th>Observed Result</th>
                  <th>Status</th>
                  <th>Evidence</th>
                </tr>
              </thead>
              <tbody>
                {results.map((row) => (
                  <tr key={row.test_id}>
                    <td className="mono" style={{ fontWeight: 600, whiteSpace: "nowrap" }}>
                      {row.test_id}
                    </td>
                    <td style={{ fontWeight: 600, whiteSpace: "nowrap" }}>{row.test_case}</td>
                    <td className="td-wrap">{row.expected}</td>
                    <td className="td-wrap">{row.observed}</td>
                    <td>
                      <StatusBadge value={row.pass_fail} />
                    </td>
                    <td className="td-wrap" style={{ fontSize: "12.5px", color: "var(--text-secondary)" }}>
                      {row.evidence}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
