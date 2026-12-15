import React from "react";

export function LoadingState({ message = "Loading workflow data..." }) {
  return (
    <div className="loading-state" role="status" aria-live="polite">
      <p>{message}</p>
    </div>
  );
}

export function ErrorBanner({ error, onDismiss }) {
  if (!error) return null;
  const text = typeof error === "string" ? error : error.message;
  return (
    <div className="alert alert-error" role="alert">
      <div>
        <strong>Action Error:</strong> {text}
      </div>
      {onDismiss && (
        <button type="button" className="btn btn-sm" onClick={onDismiss}>
          Dismiss
        </button>
      )}
    </div>
  );
}

export function NoticeBanner({ variant = "info", title, children }) {
  return (
    <div className={`alert alert-${variant}`} role="status">
      <div>
        {title && <strong>{title} </strong>}
        {children}
      </div>
    </div>
  );
}

export function EmptyState({ title = "No matching records", description, action }) {
  return (
    <div className="empty-state">
      <strong>{title}</strong>
      {description && <p style={{ margin: "0.35rem 0 0.75rem" }}>{description}</p>}
      {action}
    </div>
  );
}
