import React, { useCallback, useEffect, useState } from "react";
import { api } from "../api/client.js";
import {
  CheckCircleIcon,
  ClockIcon,
  DownloadIcon,
  EyeIcon,
  FileTextIcon,
  LayersIcon,
  LockIcon,
  PlusCircleIcon,
  RefreshIcon,
  SearchIcon,
} from "../components/Icons.jsx";
import { ProgressStepper } from "../components/ProgressStepper.jsx";
import { EmptyState, ErrorBanner, LoadingState, NoticeBanner } from "../components/StateFeedback.jsx";
import { StatusBadge } from "../components/StatusBadge.jsx";
import { TransitionActions } from "../components/TransitionActions.jsx";

export function CandidateDashboardPage({ actorRole, onOpenDetails }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [busyId, setBusyId] = useState(null);

  const [searchId, setSearchId] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");

  // Application creation form state
  const [applicationId, setApplicationId] = useState("");
  const [role, setRole] = useState("requester");
  const [submittedDate, setSubmittedDate] = useState("");
  const [reviewerRole, setReviewerRole] = useState("recruiter");
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [formSuccess, setFormSuccess] = useState("");

  const loadApplications = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.listApplications({
        q: searchId,
        status: statusFilter,
      });
      setData(res);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, [searchId, statusFilter]);

  useEffect(() => {
    loadApplications();
  }, [loadApplications]);

  const handleCreate = async (event) => {
    event.preventDefault();
    setSubmitting(true);
    setError(null);
    setFormSuccess("");
    try {
      const created = await api.createApplication({
        application_id: applicationId,
        role,
        submitted_date: submittedDate,
        reviewer_role: reviewerRole,
        notes,
      });
      setFormSuccess(`Created synthetic application ${created.application_id} in '${created.status}' status.`);
      setApplicationId("");
      setSubmittedDate("");
      setNotes("");
      await loadApplications();
    } catch (err) {
      setError(err);
    } finally {
      setSubmitting(false);
    }
  };

  const handleTransition = async (appId, targetStatus) => {
    setBusyId(appId);
    setError(null);
    try {
      await api.transitionStatus(appId, targetStatus, `Candidate dashboard action (${actorRole})`);
      await loadApplications();
    } catch (err) {
      setError(err);
    } finally {
      setBusyId(null);
    }
  };

  const handleExport = async (format) => {
    setError(null);
    try {
      const content = format === "csv" ? await api.exportCsv() : JSON.stringify(await api.exportJson(), null, 2);
      const blob = new Blob([content], {
        type: format === "csv" ? "text/csv;charset=utf-8" : "application/json;charset=utf-8",
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = format === "csv" ? "applications-export.csv" : "applications-export.json";
      link.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err);
    }
  };

  const items = data?.items || [];
  const summary = data?.summary;
  const canCreate = actorRole === "requester";

  return (
    <>
      <div className="page-header">
        <div>
          <h1 className="page-title">Candidate Dashboard</h1>
          <p className="page-subtitle">
            View SQLite-persisted applications scoped by the backend for <span className="mono">{actorRole}</span> and submit new synthetic applications.
          </p>
        </div>

        <div className="actions-row">
          <button type="button" className="btn btn-sm" onClick={() => handleExport("csv")}>
            <DownloadIcon size={14} />
            <span>Export CSV</span>
          </button>
          <button type="button" className="btn btn-sm" onClick={() => handleExport("json")}>
            <DownloadIcon size={14} />
            <span>Export JSON</span>
          </button>
          <button type="button" className="btn btn-sm" onClick={loadApplications} disabled={loading}>
            <RefreshIcon size={14} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      <ErrorBanner error={error} onDismiss={() => setError(null)} />
      {formSuccess && (
        <NoticeBanner variant="success" title="Created:">
          {formSuccess}
        </NoticeBanner>
      )}

      {summary && (
        <div className="stats-grid" aria-label="Application status summary">
          <div className="stat-card">
            <div className="stat-card-top">
              <div className="stat-label">Visible Records</div>
              <span className="stat-icon-badge"><LayersIcon size={16} /></span>
            </div>
            <div className="stat-value">{data.filtered_count}</div>
          </div>
          <div className="stat-card">
            <div className="stat-card-top">
              <div className="stat-label">Pending</div>
              <span className="stat-icon-badge"><ClockIcon size={16} /></span>
            </div>
            <div className="stat-value">{summary.by_status.pending}</div>
          </div>
          <div className="stat-card">
            <div className="stat-card-top">
              <div className="stat-label">Open Review</div>
              <span className="stat-icon-badge"><EyeIcon size={16} /></span>
            </div>
            <div className="stat-value">{summary.by_status.open}</div>
          </div>
          <div className="stat-card">
            <div className="stat-card-top">
              <div className="stat-label">Closed</div>
              <span className="stat-icon-badge"><CheckCircleIcon size={16} /></span>
            </div>
            <div className="stat-value">{summary.by_status.closed}</div>
          </div>
        </div>
      )}

      <div className="split-grid">
        <section className="card" aria-labelledby="candidate-apps-heading">
          <div className="card-header">
            <h2 id="candidate-apps-heading" className="card-title">
              <FileTextIcon size={18} />
              <span>Applications ({data?.filtered_count ?? 0})</span>
            </h2>
            {data?.scoped_to_role && (
              <span className="badge badge-neutral">Server-scoped: role={data.scoped_to_role}</span>
            )}
          </div>

          <div className="filters-bar" style={{ marginBottom: "1rem" }}>
            <div className="field">
              <label htmlFor="cand-search-id">Search Application ID</label>
              <div className="input-icon-wrap">
                <span className="input-icon-leading"><SearchIcon size={15} /></span>
                <input
                  id="cand-search-id"
                  type="search"
                  value={searchId}
                  onChange={(e) => setSearchId(e.target.value)}
                  placeholder="e.g. APPLICATION-0006"
                />
              </div>
            </div>
            <div className="field">
              <label htmlFor="cand-filter-status">Status</label>
              <select
                id="cand-filter-status"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
              >
                <option value="all">All statuses</option>
                <option value="pending">pending</option>
                <option value="open">open</option>
                <option value="closed">closed</option>
              </select>
            </div>
          </div>

          {loading ? (
            <LoadingState message="Fetching applications from backend API..." />
          ) : items.length === 0 ? (
            <EmptyState
              title="No applications match this view"
              description="Submit a new synthetic application or adjust the search/status filter."
            />
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Application ID</th>
                    <th>Submission Date</th>
                    <th>Status</th>
                    <th>Progress</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((app) => (
                    <tr key={app.application_id}>
                      <td>
                        <button
                          type="button"
                          className="btn btn-sm"
                          style={{ border: 0, padding: 0, background: "transparent", color: "var(--primary)" }}
                          onClick={() => onOpenDetails(app.application_id)}
                        >
                          <span className="mono">{app.application_id}</span>
                        </button>
                        <div style={{ fontSize: "0.76rem", color: "var(--text-subtle)" }}>
                          role: {app.role}
                        </div>
                      </td>
                      <td>{app.submitted_date}</td>
                      <td>
                        <StatusBadge value={app.status} />
                      </td>
                      <td>
                        <ProgressStepper status={app.status} progress={app.progress} />
                      </td>
                      <td>
                        <div className="actions-row">
                          <button
                            type="button"
                            className="btn btn-sm"
                            onClick={() => onOpenDetails(app.application_id)}
                          >
                            Details
                          </button>
                          <TransitionActions
                            application={app}
                            busyId={busyId}
                            onTransition={handleTransition}
                          />
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="card" aria-labelledby="create-app-heading">
          <div className="card-header">
            <h2 id="create-app-heading" className="card-title">
              <PlusCircleIcon size={18} />
              <span>Create Synthetic Application</span>
            </h2>
            <StatusBadge value={canCreate ? "Permitted" : "Blocked by Role"} />
          </div>

          {!canCreate && (
            <div style={{ marginBottom: "1rem" }}>
              <NoticeBanner variant="info" title="Backend Permission Check:">
                Current role <span className="mono">{actorRole}</span> cannot submit applications. Submitting will return HTTP 403 from the backend API.
              </NoticeBanner>
            </div>
          )}

          <form onSubmit={handleCreate} className="form-grid" noValidate>
            <div className="field">
              <label htmlFor="create-app-id">Application ID (synthetic text)</label>
              <input
                id="create-app-id"
                type="text"
                value={applicationId}
                onChange={(e) => setApplicationId(e.target.value)}
                placeholder="e.g. APPLICATION-0025"
                aria-describedby="create-app-id-hint"
              />
              <span id="create-app-id-hint" className="field-hint">
                Required. Must be unique and 3–64 characters.
              </span>
            </div>

            <div className="form-row">
              <div className="field">
                <label htmlFor="create-role">Applicant Role</label>
                <select id="create-role" value={role} onChange={(e) => setRole(e.target.value)}>
                  <option value="requester">requester</option>
                  <option value="owner">owner</option>
                  <option value="agent">agent</option>
                </select>
              </div>

              <div className="field">
                <label htmlFor="create-reviewer-role">Reviewer Role</label>
                <select
                  id="create-reviewer-role"
                  value={reviewerRole}
                  onChange={(e) => setReviewerRole(e.target.value)}
                >
                  <option value="recruiter">recruiter</option>
                  <option value="viewer">viewer</option>
                </select>
              </div>
            </div>

            <div className="field">
              <label htmlFor="create-submitted-date">Submission Date (ISO-8601 or synthetic label)</label>
              <input
                id="create-submitted-date"
                type="text"
                value={submittedDate}
                onChange={(e) => setSubmittedDate(e.target.value)}
                placeholder="e.g. Submitted Date 6 or 2026-12-15T10:30:00Z"
                aria-describedby="create-date-hint"
              />
              <span id="create-date-hint" className="field-hint">
                Required; empty values are rejected by the backend without silent defaults.
              </span>
            </div>

            <div className="field">
              <label htmlFor="create-notes">Notes (optional, synthetic only)</label>
              <textarea
                id="create-notes"
                rows={3}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Synthetic screening context..."
              />
            </div>

            <button type="submit" className="btn btn-primary" disabled={submitting}>
              {canCreate ? <PlusCircleIcon size={16} /> : <LockIcon size={16} />}
              <span>{submitting ? "Submitting..." : "Submit Application (Starts Pending)"}</span>
            </button>
          </form>
        </section>
      </div>
    </>
  );
}
