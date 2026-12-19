import React, { useCallback, useEffect, useState } from "react";
import { api } from "../api/client.js";
import {
  BriefcaseIcon,
  CheckCircleIcon,
  ClockIcon,
  DownloadIcon,
  EyeIcon,
  LayersIcon,
  RefreshIcon,
  SearchIcon,
  SwitchIcon,
  UserCheckIcon,
} from "../components/Icons.jsx";
import { EmptyState, ErrorBanner, LoadingState, NoticeBanner } from "../components/StateFeedback.jsx";
import { StatusBadge } from "../components/StatusBadge.jsx";
import { TransitionActions } from "../components/TransitionActions.jsx";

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
  }, [actorRole, searchId, statusFilter, roleFilter]);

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
            Review all synthetic applications, filter by status or role, inspect reviewer assignments, and execute server-permitted transitions.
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
          <button type="button" className="btn" onClick={loadApplications} disabled={loading}>
            <RefreshIcon size={15} />
            <span>Refresh Queue</span>
          </button>
        </div>
      </div>

      {actorRole === "viewer" && (
        <NoticeBanner variant="info" title="Read-Only Mode:">
          You are acting as <span className="mono">viewer</span>. Permitted transition buttons are empty per backend RBAC rules.
        </NoticeBanner>
      )}

      <ErrorBanner error={error} onDismiss={() => setError(null)} />

      {summary && (
        <div className="stats-grid" aria-label="Pipeline metrics">
          <div className="stat-card">
            <div className="stat-card-top">
              <div className="stat-label">Total Applications</div>
              <span className="stat-icon-badge"><LayersIcon size={16} /></span>
            </div>
            <div className="stat-value">{summary.total}</div>
          </div>
          <div className="stat-card">
            <div className="stat-card-top">
              <div className="stat-label">Pending Triage</div>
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
          <div className="stat-card">
            <div className="stat-card-top">
              <div className="stat-label">Recruiter Assigned</div>
              <span className="stat-icon-badge"><UserCheckIcon size={16} /></span>
            </div>
            <div className="stat-value">{summary.by_reviewer_role.recruiter}</div>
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
              className="btn"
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
            <BriefcaseIcon size={18} />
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
                className="btn btn-sm"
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
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Application ID</th>
                  <th>Role</th>
                  <th>Status</th>
                  <th>Submitted Date</th>
                  <th>Reviewer Role</th>
                  <th>Permitted Transitions</th>
                  <th>Details</th>
                </tr>
              </thead>
              <tbody>
                {items.map((app) => (
                  <tr key={app.application_id}>
                    <td className="mono">{app.application_id}</td>
                    <td>
                      <StatusBadge value={app.role} />
                    </td>
                    <td>
                      <StatusBadge value={app.status} />
                    </td>
                    <td>{app.submitted_date}</td>
                    <td>
                      <div className="actions-row">
                        <StatusBadge value={app.reviewer_role} />
                        {app.permitted_actions?.can_reassign_reviewer && (
                          <button
                            type="button"
                            className="btn btn-sm"
                            disabled={busyId === app.application_id}
                            onClick={() => handleReviewerToggle(app)}
                            title="Switch reviewer_role between recruiter and viewer"
                          >
                            <SwitchIcon size={13} />
                            <span>Switch</span>
                          </button>
                        )}
                      </div>
                    </td>
                    <td>
                      <TransitionActions
                        application={app}
                        busyId={busyId}
                        onTransition={handleTransition}
                        showEmptyLabel
                      />
                    </td>
                    <td>
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => onOpenDetails(app.application_id)}
                      >
                        View Details
                      </button>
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
