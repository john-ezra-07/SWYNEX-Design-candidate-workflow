import React, { useCallback, useEffect, useState } from "react";
import { api } from "../api/client.js";
import { ApplicationsTable } from "../components/ApplicationsTable.jsx";
import {
  BriefcaseIcon,
  CheckCircleIcon,
  ClockIcon,
  DownloadIcon,
  EyeIcon,
  LayersIcon,
  RefreshIcon,
  SearchIcon,
  UserCheckIcon,
} from "../components/Icons.jsx";
import { EmptyState, ErrorBanner, LoadingState, NoticeBanner } from "../components/StateFeedback.jsx";

export function RecruiterDashboardPage({ actorRole, onOpenDetails }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [busyId, setBusyId] = useState(null);

  const [searchId, setSearchId] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [roleFilter, setRoleFilter] = useState("all");

  const loadApplications = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.listApplications({
        q: searchId,
        status: statusFilter,
        role: roleFilter,
      });
      setData(res);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, [searchId, statusFilter, roleFilter]);

  useEffect(() => {
    loadApplications();
  }, [loadApplications]);

  const handleTransition = async (appId, targetStatus) => {
    setBusyId(appId);
    setError(null);
    try {
      await api.transitionStatus(appId, targetStatus, `Updated from Recruiter Dashboard by ${actorRole}`);
      await loadApplications();
    } catch (err) {
      setError(err);
    } finally {
      setBusyId(null);
    }
  };

  const handleReviewerToggle = async (app) => {
    const nextReviewer = app.reviewer_role === "recruiter" ? "viewer" : "recruiter";
    setBusyId(app.application_id);
    setError(null);
    try {
      await api.reassignReviewer(app.application_id, nextReviewer);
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

  return (
    <>
      <div className="page-header">
        <div>
          <h1 className="page-title">Recruiter Dashboard</h1>
          <p className="page-subtitle">
            Review all synthetic applications, filter by status or role, manage reviewer assignments, and execute permitted transitions.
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
            <span>Refresh Queue</span>
          </button>
        </div>
      </div>

      {actorRole === "viewer" && (
        <NoticeBanner variant="info" title="Read-Only Mode:">
          You are acting as <span className="mono">viewer</span>. Permitted transition controls are disabled per backend RBAC policy.
        </NoticeBanner>
      )}

      <ErrorBanner error={error} onDismiss={() => setError(null)} />

      {summary && (
        <div className="stats-grid" aria-label="Pipeline metrics">
          <div className="stat-card">
            <div className="stat-card-top">
              <div className="stat-label">Total Applications</div>
              <span className="stat-icon-badge"><LayersIcon size={15} /></span>
            </div>
            <div className="stat-value-row">
              <div className="stat-value">{summary.total}</div>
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

          <div className="stat-card">
            <div className="stat-card-top">
              <div className="stat-label">Recruiter Assigned</div>
              <span className="stat-icon-badge"><UserCheckIcon size={15} /></span>
            </div>
            <div className="stat-value-row">
              <div className="stat-value">{summary.by_reviewer_role.recruiter}</div>
              <span className="stat-indicator" aria-hidden="true" />
            </div>
          </div>
        </div>
      )}

      <section className="card" aria-label="Search and filters">
        <div className="filters-bar">
          <div className="field">
            <label htmlFor="search-app-id">Search by Application ID</label>
            <div className="input-icon-wrap">
              <span className="input-icon-leading"><SearchIcon size={15} /></span>
              <input
                id="search-app-id"
                type="search"
                value={searchId}
                onChange={(e) => setSearchId(e.target.value)}
                placeholder="e.g. APPLICATION-0001"
              />
            </div>
          </div>

          <div className="field">
            <label htmlFor="filter-status">Filter by Status</label>
            <select
              id="filter-status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
            >
              <option value="all">All statuses</option>
              <option value="pending">pending</option>
              <option value="open">open</option>
              <option value="closed">closed</option>
            </select>
          </div>

          <div className="field">
            <label htmlFor="filter-role">Filter by Role</label>
            <select
              id="filter-role"
              value={roleFilter}
              onChange={(e) => setRoleFilter(e.target.value)}
            >
              <option value="all">All roles</option>
              <option value="owner">owner</option>
              <option value="agent">agent</option>
              <option value="requester">requester</option>
            </select>
          </div>

          {(searchId || statusFilter !== "all" || roleFilter !== "all") && (
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => {
                setSearchId("");
                setStatusFilter("all");
                setRoleFilter("all");
              }}
            >
              Clear Filters
            </button>
          )}
        </div>
      </section>

      <section className="card" aria-labelledby="recruiter-table-heading">
        <div className="card-header">
          <h2 id="recruiter-table-heading" className="card-title">
            <span className="card-title-icon"><BriefcaseIcon size={17} /></span>
            <span>Applications ({data?.filtered_count ?? 0})</span>
          </h2>
        </div>

        {loading ? (
          <LoadingState message="Loading recruiter queue..." />
        ) : items.length === 0 ? (
          <EmptyState
            title="No matching applications"
            description="Adjust your search ID, status, or role filter."
            action={
              <button
                type="button"
                className="btn btn-sm btn-secondary"
                onClick={() => {
                  setSearchId("");
                  setStatusFilter("all");
                  setRoleFilter("all");
                }}
              >
                Reset Filters
              </button>
            }
          />
        ) : (
          <ApplicationsTable
            items={items}
            busyId={busyId}
            onOpenDetails={onOpenDetails}
            onTransition={handleTransition}
            onReassignReviewer={handleReviewerToggle}
          />
        )}
      </section>
    </>
  );
}
