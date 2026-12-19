import React from "react";

const VARIANT_CLASS = {
  pending: "badge-pending",
  open: "badge-open",
  closed: "badge-closed",
  PASS: "badge-pass",
  FAIL: "badge-fail",
};

export function StatusBadge({ value, showDot = true }) {
  const cls = VARIANT_CLASS[value] || "badge-neutral";
  const isDotCandidate = showDot && Boolean(VARIANT_CLASS[value]);
  return (
    <span className={`badge ${cls}`}>
      {isDotCandidate && <span className="badge-dot" aria-hidden="true" />}
      <span>{value}</span>
    </span>
  );
}
