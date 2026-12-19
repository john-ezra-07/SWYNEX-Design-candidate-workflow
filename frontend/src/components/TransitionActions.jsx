import React from "react";
import { ArrowRightIcon, LockIcon } from "./Icons.jsx";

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
      <span
        style={{
          color: "var(--text-secondary)",
          fontSize: "12px",
          display: "inline-flex",
          alignItems: "center",
          gap: "4px",
        }}
      >
        <LockIcon size={12} />
        <span>No transitions permitted</span>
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
          <span>{isBusy ? "Updating..." : action.label}</span>
          <ArrowRightIcon size={13} />
        </button>
      ))}
    </div>
  );
}
