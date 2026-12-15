import React from "react";

const VARIANT_CLASS = {
  pending: "badge-pending",
  open: "badge-open",
  closed: "badge-closed",
  PASS: "badge-pass",
  FAIL: "badge-fail",
};

export function StatusBadge({ value }) {
  const cls = VARIANT_CLASS[value] || "badge-neutral";
  return <span className={`badge ${cls}`}>{value}</span>;
}
