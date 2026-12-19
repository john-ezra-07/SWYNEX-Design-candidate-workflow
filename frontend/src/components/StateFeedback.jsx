import React from "react";
import { AlertTriangleIcon, CheckCircleIcon, InfoIcon, XCircleIcon } from "./Icons.jsx";

export function LoadingState({ message = "Loading workflow data..." }) {
  return (
    <div className="loading-state" role="status" aria-live="polite">
      <p style={{ margin: 0 }}>{message}</p>
    </div>
  );
}

export function ErrorBanner({ error, onDismiss }) {
  if (!error) return null;
  const text = typeof error === "string" ? error : error.message;
  return (
    <div className="alert alert-error" role="alert">
      <div className="alert-body">
        <span className="alert-icon">
          <XCircleIcon size={17} />
        </span>
        <div>
          <strong>Action Error:</strong> {text}
        </div>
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
  const Icon =
    variant === "success"
      ? CheckCircleIcon
      : variant === "warning"
      ? AlertTriangleIcon
      : InfoIcon;

  return (
    <div className={`alert alert-${variant}`} role="status">
      <div className="alert-body">
        <span className="alert-icon">
          <Icon size={17} />
        </span>
        <div>
          {title && <strong>{title} </strong>}
          {children}
        </div>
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
