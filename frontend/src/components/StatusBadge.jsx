import React from "react";
import { CheckCircleIcon, ClockIcon, EyeIcon, LockIcon, XCircleIcon } from "./Icons.jsx";

const VARIANT_CLASS = {
  pending: "badge-pending",
  open: "badge-open",
  closed: "badge-closed",
  PASS: "badge-pass",
  FAIL: "badge-fail",
};

const ICON_MAP = {
  pending: ClockIcon,
  open: EyeIcon,
  closed: LockIcon,
  PASS: CheckCircleIcon,
  FAIL: XCircleIcon,
};

export function StatusBadge({ value }) {
  const cls = VARIANT_CLASS[value] || "badge-neutral";
  const Icon = ICON_MAP[value];
  return (
    <span className={`badge ${cls}`}>
      {Icon && <Icon size={12} />}
      <span>{value}</span>
    </span>
  );
}
