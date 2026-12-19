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
            Live verification results matching <span className="mono">validation-template.csv</span> (T01, T02, and T03).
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
            Results are dynamically executed against an isolated SQLite database and exported to{" "}
            <span className="mono">data/output/validation-results.csv</span> (last run: {report.run_at}).
          </NoticeBanner>

          <div className="stats-grid" aria-label="Validation summary">
            <div className="stat-card">
              <div className="stat-card-top">
                <div className="stat-label">Total Test Cases</div>
                <span className="stat-icon-badge"><LayersIcon size={16} /></span>
              </div>
              <div className="stat-value">{report.total}</div>
            </div>
            <div className="stat-card">
              <div className="stat-card-top">
                <div className="stat-label">Passed</div>
                <span className="stat-icon-badge"><CheckCircleIcon size={16} /></span>
              </div>
              <div className="stat-value" style={{ color: "var(--success-text)" }}>
                {report.passed}
              </div>
            </div>
            <div className="stat-card">
              <div className="stat-card-top">
                <div className="stat-label">Failed</div>
                <span className="stat-icon-badge"><XCircleIcon size={16} /></span>
              </div>
              <div className="stat-value" style={{ color: report.failed ? "var(--danger-text)" : "var(--text)" }}>
                {report.failed}
              </div>
            </div>
          </div>
        </>
      )}

      <section className="card" aria-labelledby="validation-table-heading">
        <div className="card-header">
          <h2 id="validation-table-heading" className="card-title">
            <CheckShieldIcon size={18} />
            <span>Validation Test Results</span>
          </h2>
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
                  <th>Pass / Fail</th>
                  <th>Evidence</th>
                </tr>
              </thead>
              <tbody>
                {results.map((row) => (
                  <tr key={row.test_id}>
                    <td className="mono" style={{ fontWeight: 700 }}>{row.test_id}</td>
                    <td style={{ fontWeight: 600 }}>{row.test_case}</td>
                    <td>{row.expected}</td>
                    <td>{row.observed}</td>
                    <td>
                      <StatusBadge value={row.pass_fail} />
                    </td>
                    <td style={{ fontSize: "0.84rem", color: "var(--text-muted)" }}>{row.evidence}</td>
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
