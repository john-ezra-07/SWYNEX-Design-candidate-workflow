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
            Select a simulated candidate, recruiter, or read-only viewer identity to evaluate server-enforced workflow permissions.
          </p>
        </div>
      </div>

      <NoticeBanner variant="info" title="Simulated Identity Notice:">
        {disclaimer} Sign-in invokes <span className="mono">POST /api/auth/demo-login</span> and attaches a server-signed{" "}
        <span className="mono">Authorization: Bearer</span> token validated against the backend RBAC policy.
      </NoticeBanner>

      <section className="card" aria-labelledby="role-selection-heading">
        <div className="card-header">
          <h2 id="role-selection-heading" className="card-title">
            <span className="card-title-icon"><KeyIcon size={17} /></span>
            <span>Available Demo Personas</span>
          </h2>
          <span className="badge badge-neutral">Synthetic Practice Dataset</span>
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
                <div className="role-card-header">
                  <div className="role-card-identity">
                    <div className="role-icon-box">
                      <RoleIcon size={17} />
                    </div>
                    <strong className="role-card-title">{info.label}</strong>
                  </div>
                  <StatusBadge value={info.is_read_only ? "Read-Only" : info.category} showDot={false} />
                </div>

                <div className="mono" style={{ color: "var(--pro-blue)" }}>
                  role = "{roleKey}"
                </div>

                <p className="role-card-desc">{info.description}</p>

                <span className="role-card-cta">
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
