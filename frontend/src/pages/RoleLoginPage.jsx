import React from "react";
import { NoticeBanner } from "../components/StateFeedback.jsx";
import { StatusBadge } from "../components/StatusBadge.jsx";

const ROLE_ORDER = ["requester", "recruiter", "viewer", "owner", "agent"];

export function RoleLoginPage({ meta, actorRole, onSelectRole }) {
  const roles = meta?.roles || {};
  const disclaimer =
    meta?.demo_auth_disclaimer ||
    "Simulated demo identity only (server-signed prototype token). This role switcher is NOT secure production authentication.";

  const handleContinue = (roleKey) => {
    onSelectRole(roleKey);
  };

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
        {disclaimer} All API requests send <span className="mono">X-Actor-Role</span> and are validated server-side against the workflow RBAC matrix.
      </NoticeBanner>

      <section className="card" aria-labelledby="role-selection-heading">
        <div className="card-header">
          <h2 id="role-selection-heading" className="card-title">
            Select Simulated Role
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
            return (
              <button
                key={roleKey}
                type="button"
                className={`role-card ${selected ? "selected" : ""}`}
                onClick={() => handleContinue(roleKey)}
                aria-pressed={selected}
              >
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.5rem" }}>
                  <strong style={{ fontSize: "1rem" }}>{info.label}</strong>
                  <StatusBadge value={info.is_read_only ? "Read-Only" : info.category} />
                </div>
                <div className="mono" style={{ color: "var(--primary)", fontWeight: 600 }}>
                  role = "{roleKey}"
                </div>
                <p style={{ margin: 0, fontSize: "0.86rem", color: "var(--text-muted)" }}>
                  {info.description}
                </p>
                <span style={{ fontSize: "0.82rem", fontWeight: 600, color: "var(--primary)", marginTop: "auto" }}>
                  {selected ? "Active Role — Open Workspace →" : "Enter Workspace →"}
                </span>
              </button>
            );
          })}
        </div>
      </section>
    </>
  );
}
