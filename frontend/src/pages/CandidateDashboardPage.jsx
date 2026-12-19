import React, { useCallback, useEffect, useState } from "react";
import { api } from "../api/client.js";
import { ApplicationsTable } from "../components/ApplicationsTable.jsx";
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
import { EmptyState, ErrorBanner, LoadingState, NoticeBanner } from "../components/StateFeedback.jsx";
import { StatusBadge } from "../components/StatusBadge.jsx";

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
            Monitor SQLite-persisted application progress scoped by the backend for <span className="mono">{actorRole}</span> and submit new applications.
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
          <button type="button" className="btn btn-sm btn-secondary" onClick={loadApplications} disabled={loading}>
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
              <div className="stat-label">Total Applications</div>
              <span className="stat-icon-badge"><LayersIcon size={15} /></span>
            </div>
            <div className="stat-value-row">
              <div className="stat-value">{data.filtered_count}</div>
              <span className="stat-indicator" aria-hidden="true" />
            </div>
          </div>

          <div className="stat-card">
            <div className="stat-card-top">
              <div className="stat-label">Pending Applications</div>
              <span className="stat-icon-badge pending"><ClockIcon size={15} /></span>
            </div>
            <div className="stat-value-row">
              <div className="stat-value">{summary.by_status.pending}</div>
              <span className="stat-indicator pending" aria-hidden="true" />
            </div>
          </div>

          <div className="stat-card">
            <div className="stat-card-top">
              <div className="stat-label">Open Review</div>
              <span className="stat-icon-badge open"><EyeIcon size={15} /></span>
            </div>
            <div className="stat-value-row">
              <div className="stat-value">{summary.by_status.open}</div>
              <span className="stat-indicator open" aria-hidden="true" />
            </div>
          </div>

          <div className="stat-card">
            <div className="stat-card-top">
              <div className="stat-label">Closed Applications</div>
              <span className="stat-icon-badge closed"><CheckCircleIcon size={15} /></span>
            </div>
            <div className="stat-value-row">
              <div className="stat-value">{summary.by_status.closed}</div>
              <span className="stat-indicator closed" aria-hidden="true" />
            </div>
          </div>
        </div>
      )}

      <div className="split-grid">
        <section className="card" aria-labelledby="candidate-apps-heading">
          <div className="card-header">
            <h2 id="candidate-apps-heading" className="card-title">
              <span className="card-title-icon"><FileTextIcon size={17} /></span>
              <span>Applications ({data?.filtered_count ?? 0})</span>
            </h2>
            {data?.scoped_to_role && (
              <span className="badge badge-neutral">Server-scoped: role={data.scoped_to_role}</span>
            )}
          </div>

          <div className="filters-bar" style={{ marginBottom: "16px" }}>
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
            <div className="field" style={{ maxWidth: "200px" }}>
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
            <ApplicationsTable
              items={items}
              busyId={busyId}
              onOpenDetails={onOpenDetails}
              onTransition={handleTransition}
            />
          )}
        </section>

        <section className="card" aria-labelledby="create-app-heading">
          <div className="card-header">
            <h2 id="create-app-heading" className="card-title">
              <span className="card-title-icon"><PlusCircleIcon size={17} /></span>
              <span>Create Synthetic Application</span>
            </h2>
            <StatusBadge value={canCreate ? "Permitted" : "Restricted"} showDot={false} />
          </div>

          {!canCreate && (
            <div style={{ marginBottom: "14px" }}>
              <NoticeBanner variant="info" title="Backend Permission Check:">
                Current role <span className="mono">{actorRole}</span> cannot submit applications. Submitting returns HTTP 403 from the backend API.
              </NoticeBanner>
            </div>
          )}

          <form onSubmit={handleCreate} className="form-grid" noValidate>
            <div className="form-section">
              <div className="form-section-title">Application Identity</div>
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
            </div>

            <div className="form-section">
              <div className="form-section-title">Submission Metadata</div>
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
            </div>

            <button type="submit" className="btn btn-primary" disabled={submitting}>
              {canCreate ? <PlusCircleIcon size={16} /> : <LockIcon size={15} />}
              <span>{submitting ? "Submitting..." : "Submit Application (Starts Pending)"}</span>
            </button>
          </form>
        </section>
      </div>
    </>
  );
}
