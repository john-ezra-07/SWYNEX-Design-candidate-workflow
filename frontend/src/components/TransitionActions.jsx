import React from "react";

export function TransitionActions({
  application,
  busyId,
  onTransition,
  showEmptyLabel = false,
  reason = "",
}) {
  const transitions = application?.permitted_actions?.allowed_transitions || [];
  const isBusy = busyId === application?.application_id;

  if (transitions.length === 0) {
    return showEmptyLabel ? (
      <span style={{ color: "var(--text-subtle)", fontSize: "0.82rem" }}>
        No transitions permitted for current role/status
      </span>
    ) : null;
  }

  return (
    <div className="actions-row">
      {transitions.map((action) => (
        <button
          key={action.to_status}
          type="button"
          disabled={isBusy}
          className={`btn btn-sm ${action.to_status === "open" ? "btn-primary" : "btn-danger"}`}
          onClick={() => onTransition(application.application_id, action.to_status, reason)}
        >
          {isBusy ? "Updating..." : action.label}
        </button>
      ))}
    </div>
  );
}
