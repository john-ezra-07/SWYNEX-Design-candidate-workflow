import React, { useCallback, useEffect, useState } from "react";
import { api } from "../api/client.js";
import {
  ArrowLeftIcon,
  ClockIcon,
  FileTextIcon,
  LockIcon,
  SlidersIcon,
} from "../components/Icons.jsx";
import { ProgressStepper } from "../components/ProgressStepper.jsx";
import { EmptyState, ErrorBanner, LoadingState, NoticeBanner } from "../components/StateFeedback.jsx";
import { StatusBadge } from "../components/StatusBadge.jsx";
import { TransitionActions } from "../components/TransitionActions.jsx";

export function ApplicationDetailsPage({ applicationId, actorRole, onBack }) {
  const [app, setApp] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [reason, setReason] = useState("");
  const [notesDraft, setNotesDraft] = useState("");
  const [successMsg, setSuccessMsg] = useState("");

  const loadDetail = useCallback(async () => {
    if (!applicationId) return;
    setLoading(true);
    setError(null);
    try {
      const res = await api.getApplication(applicationId);
      setApp(res);
      setNotesDraft(res.notes || "");
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, [applicationId]);

  useEffect(() => {
    loadDetail();
  }, [loadDetail]);

  const handleTransition = async (_id, targetStatus) => {
    setBusy(true);
    setError(null);
    setSuccessMsg("");
    try {
      const updated = await api.transitionStatus(applicationId, targetStatus, reason);
      setApp(updated);
      setReason("");
      setSuccessMsg(`Transitioned status to '${updated.status}'.`);
    } catch (err) {
      setError(err);
      try {
        const refreshed = await api.getApplication(applicationId);
        setApp(refreshed);
      } catch {
        // ignore secondary refresh failure
      }
    } finally {
      setBusy(false);
    }
  };

  const handleSaveNotes = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setSuccessMsg("");
    try {
      const updated = await api.updateNotes(applicationId, notesDraft);
      setApp(updated);
      setSuccessMsg("Saved synthetic notes.");
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  const handleReassign = async (newReviewer) => {
    setBusy(true);
    setError(null);
    setSuccessMsg("");
    try {
      const updated = await api.reassignReviewer(applicationId, newReviewer);
      setApp(updated);
      setSuccessMsg(`Reassigned reviewer_role to '${updated.reviewer_role}'.`);
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  if (!applicationId) {
    return (
      <EmptyState
        title="No application selected"
        description="Select an application from the Candidate or Recruiter Dashboard."
        action={
          <button type="button" className="btn btn-primary" onClick={onBack}>
            Back to Queue
          </button>
        }
      />
    );
  }

  return (
    <>
      <div className="page-header">
        <div>
          <button type="button" className="btn btn-sm btn-secondary" onClick={onBack} style={{ marginBottom: "10px" }}>
            <ArrowLeftIcon size={14} />
            <span>Back to Queue</span>
          </button>
          <h1 className="page-title">
            Application Details: <span className="mono">{applicationId}</span>
          </h1>
          <p className="page-subtitle">
            Displays all five original schema fields, immutable audit status history, and server-computed permitted actions.
          </p>
        </div>
      </div>

      <ErrorBanner error={error} onDismiss={() => setError(null)} />
      {successMsg && (
        <NoticeBanner variant="success" title="Updated:">
          {successMsg}
        </NoticeBanner>
      )}

      {loading ? (
        <LoadingState message={`Loading ${applicationId}...`} />
      ) : !app ? (
        <EmptyState title="Application not found" />
      ) : (
        <>
          <section className="card" aria-labelledby="five-fields-heading">
            <div className="card-header">
              <h2 id="five-fields-heading" className="card-title">
                <span className="card-title-icon"><FileTextIcon size={17} /></span>
                <span>Five Original Fields</span>
              </h2>
              <ProgressStepper status={app.status} progress={app.progress} />
            </div>

            <div className="details-grid">
              <div className="detail-item">
                <div className="detail-label">application_id</div>
                <div className="detail-value mono">{app.application_id}</div>
              </div>
              <div className="detail-item">
                <div className="detail-label">role</div>
                <div className="detail-value">
                  <StatusBadge value={app.role} showDot={false} />
                </div>
              </div>
              <div className="detail-item">
                <div className="detail-label">status</div>
                <div className="detail-value">
                  <StatusBadge value={app.status} />
                </div>
              </div>
              <div className="detail-item">
                <div className="detail-label">submitted_date</div>
                <div className="detail-value">{app.submitted_date}</div>
              </div>
              <div className="detail-item">
                <div className="detail-label">reviewer_role</div>
                <div className="detail-value">
                  <StatusBadge value={app.reviewer_role} showDot={false} />
                </div>
              </div>
            </div>
          </section>

          <div className="details-split-grid">
            <section className="card" aria-labelledby="history-heading">
              <div className="card-header">
                <h2 id="history-heading" className="card-title">
                  <span className="card-title-icon"><ClockIcon size={17} /></span>
                  <span>Status & Audit History ({app.history?.length || 0})</span>
                </h2>
              </div>

              {!app.history || app.history.length === 0 ? (
                <EmptyState title="No history recorded" />
              ) : (
                <ol className="timeline">
                  {app.history.map((entry) => {
                    const prevStatus = entry.previous_status ?? entry.from_status ?? "init";
                    const nextStatus = entry.new_status ?? entry.to_status ?? "same";
                    const actingRole = entry.acting_demo_role ?? entry.actor_role;
                    const ts = entry.timestamp ?? entry.created_at;
                    const resultVal = entry.result || "ALLOWED";
                    return (
                      <li
                        key={entry.id}
                        className={`timeline-item ${resultVal === "ALLOWED" ? "allowed" : "rejected"}`}
                      >
                        <div className="timeline-head">
                          <div style={{ fontWeight: 600, fontSize: "13.5px" }}>
                            {entry.action}{" "}
                            <span className="mono">
                              ({prevStatus} → {nextStatus})
                            </span>
                          </div>
                          <StatusBadge value={resultVal === "ALLOWED" ? "PASS" : "FAIL"} />
                        </div>
                        <div className="timeline-reason">{entry.reason}</div>
                        <div className="timeline-meta">
                          <span>acting_demo_role: <strong>{actingRole}</strong></span>
                          <span>•</span>
                          <span>result: <strong>{resultVal}</strong></span>
                          <span>•</span>
                          <span>{ts}</span>
                        </div>
                      </li>
                    );
                  })}
                </ol>
              )}
            </section>

            <section className="card" aria-labelledby="permitted-actions-heading">
              <div className="card-header">
                <h2 id="permitted-actions-heading" className="card-title">
                  <span className="card-title-icon"><SlidersIcon size={17} /></span>
                  <span>Permitted Actions ({actorRole})</span>
                </h2>
              </div>

              <div className="form-grid">
                <div className="form-section">
                  <div className="form-section-title">Workflow Transitions</div>
                  <div className="field">
                    <label htmlFor="transition-reason">Transition Reason (optional)</label>
                    <input
                      id="transition-reason"
                      type="text"
                      value={reason}
                      onChange={(e) => setReason(e.target.value)}
                      placeholder="e.g. Screening completed or candidate withdrew"
                      disabled={(app.permitted_actions?.allowed_transitions || []).length === 0}
                    />
                  </div>

                  <div>
                    <TransitionActions
                      application={app}
                      busyId={busy ? app.application_id : null}
                      onTransition={handleTransition}
                      reason={reason}
                      showEmptyLabel
                    />
                  </div>

                  {(app.permitted_actions?.allowed_transitions || []).length === 0 && (
                    <div className="detail-item" style={{ marginTop: "4px" }}>
                      <div className="detail-label">Verify Backend Guard</div>
                      <p style={{ margin: "4px 0 8px", fontSize: "12.5px", color: "var(--text-secondary)" }}>
                        Test server-side RBAC enforcement by attempting a restricted status change as{" "}
                        <span className="mono">{actorRole}</span>.
                      </p>
                      <button
                        type="button"
                        className="btn btn-sm btn-danger"
                        disabled={busy}
                        onClick={() => handleTransition(app.application_id, app.status === "pending" ? "open" : "pending")}
                      >
                        <LockIcon size={13} />
                        <span>Attempt Restricted Transition ({app.status} → {app.status === "pending" ? "open" : "pending"})</span>
                      </button>
                    </div>
                  )}
                </div>

                {app.permitted_actions?.can_reassign_reviewer && (
                  <div className="form-section">
                    <div className="form-section-title">Reassign Reviewer Role</div>
                    <div className="actions-row">
                      <button
                        type="button"
                        className="btn btn-sm"
                        disabled={busy || app.reviewer_role === "recruiter"}
                        onClick={() => handleReassign("recruiter")}
                      >
                        Assign recruiter
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm"
                        disabled={busy || app.reviewer_role === "viewer"}
                        onClick={() => handleReassign("viewer")}
                      >
                        Assign viewer
                      </button>
                    </div>
                  </div>
                )}

                <form onSubmit={handleSaveNotes} className="form-section">
                  <div className="form-section-title">Review Notes</div>
                  <div className="field">
                    <label htmlFor="detail-notes">Synthetic Notes</label>
                    <textarea
                      id="detail-notes"
                      rows={3}
                      value={notesDraft}
                      onChange={(e) => setNotesDraft(e.target.value)}
                      disabled={!app.permitted_actions?.can_edit_notes}
                      placeholder="No notes yet"
                    />
                  </div>
                  {app.permitted_actions?.can_edit_notes && (
                    <div>
                      <button type="submit" className="btn btn-primary btn-sm" disabled={busy}>
                        Save Notes
                      </button>
                    </div>
                  )}
                </form>
              </div>
            </section>
          </div>
        </>
      )}
    </>
  );
}
