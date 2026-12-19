import React from "react";
import {
  ArrowRightIcon,
  BriefcaseIcon,
  EyeIcon,
  KeyIcon,
  LockIcon,
  UserCheckIcon,
  UserIcon,
} from "../components/Icons.jsx";
import { NoticeBanner } from "../components/StateFeedback.jsx";
import { StatusBadge } from "../components/StatusBadge.jsx";

const ROLE_ORDER = ["requester", "recruiter", "viewer", "owner", "agent"];

const ROLE_ICONS = {
  requester: UserIcon,
  recruiter: UserCheckIcon,
  viewer: EyeIcon,
  owner: LockIcon,
  agent: BriefcaseIcon,
};

export function RoleLoginPage({ meta, actorRole, onSelectRole }) {
  const roles = meta?.roles || {};
  const disclaimer =
    meta?.demo_auth_disclaimer ||
    "Simulated demo identity only (server-signed prototype token). This role switcher is NOT secure production authentication.";

  return (
    <>
      <div className="page-header">
        <div>
          <h1 className="page-title">Demo Role Selection</h1>
          <p className="page-subtitle">
            Choose a simulated candidate, reviewer, or read-only viewer persona to test backend-enforced workflow permissions.
          </p>
        </div>
      </div>

      <NoticeBanner variant="warning" title="Demo Authentication Notice:">
        {disclaimer} Sign-in calls <span className="mono">POST /api/auth/demo-login</span> and attaches a server-signed{" "}
        <span className="mono">Authorization: Bearer</span> token validated against the backend RBAC matrix.
      </NoticeBanner>

      <section className="card" aria-labelledby="role-selection-heading">
        <div className="card-header">
          <h2 id="role-selection-heading" className="card-title">
            <KeyIcon size={18} />
            <span>Select Simulated Role</span>
          </h2>
          <span className="badge badge-neutral">All records are synthetic</span>
        </div>

        <div className="role-grid">
          {ROLE_ORDER.map((roleKey) => {
            const info = roles[roleKey] || {
              label: roleKey,
              category: roleKey === "recruiter" || roleKey === "viewer" ? "reviewer" : "candidate",
              description: "Simulated workflow role.",
              is_read_only: roleKey === "viewer",
            };
            const selected = actorRole === roleKey;
            const RoleIcon = ROLE_ICONS[roleKey] || UserIcon;
            return (
              <button
                key={roleKey}
                type="button"
                className={`role-card ${selected ? "selected" : ""}`}
                onClick={() => onSelectRole(roleKey)}
                aria-pressed={selected}
              >
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "0.65rem" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: "0.65rem" }}>
                    <div className="role-icon-box">
                      <RoleIcon size={18} />
                    </div>
                    <strong style={{ fontSize: "0.98rem", fontFamily: "var(--font-display)" }}>{info.label}</strong>
                  </div>
                  <StatusBadge value={info.is_read_only ? "Read-Only" : info.category} />
                </div>

                <div className="mono" style={{ color: "var(--primary)", fontWeight: 600 }}>
                  role = "{roleKey}"
                </div>

                <p style={{ margin: 0, fontSize: "0.86rem", color: "var(--text-muted)" }}>
                  {info.description}
                </p>

                <span
                  style={{
                    fontSize: "0.82rem",
                    fontWeight: 600,
                    color: "var(--primary)",
                    marginTop: "auto",
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "0.35rem",
                  }}
                >
                  <span>{selected ? "Active Role — Open Workspace" : "Enter Workspace"}</span>
                  <ArrowRightIcon size={14} />
                </span>
              </button>
            );
          })}
        </div>
      </section>
    </>
  );
}
