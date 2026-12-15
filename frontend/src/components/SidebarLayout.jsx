import React, { useState } from "react";
import {
  BriefcaseIcon,
  CheckShieldIcon,
  KeyIcon,
  MenuIcon,
  PortalIcon,
  UserIcon,
} from "./Icons.jsx";

const NAV_ITEMS = [
  { id: "login", label: "Demo Role Login", Icon: KeyIcon },
  { id: "candidate", label: "Candidate Dashboard", Icon: UserIcon },
  { id: "recruiter", label: "Recruiter Dashboard", Icon: BriefcaseIcon },
  { id: "validation", label: "Validation Dashboard", Icon: CheckShieldIcon },
];

export function SidebarLayout({
  activePage,
  onNavigate,
  actorRole,
  roleInfo,
  onResetDemo,
  resetting,
  children,
}) {
  const [mobileOpen, setMobileOpen] = useState(false);

  const handleNav = (pageId) => {
    onNavigate(pageId);
    setMobileOpen(false);
  };

  return (
    <div className="app-shell">
      <div
        className={`sidebar-backdrop ${mobileOpen ? "open" : ""}`}
        onClick={() => setMobileOpen(false)}
        aria-hidden="true"
      />

      <aside className={`sidebar ${mobileOpen ? "open" : ""}`} aria-label="Primary Navigation">
        <div className="brand">
          <div className="brand-mark">
            <PortalIcon size={20} />
          </div>
          <div>
            <div className="brand-title">TalentFlow Portal</div>
            <div className="brand-subtitle">Synthetic Workflow Demo</div>
          </div>
        </div>

        <nav className="nav-list">
          {NAV_ITEMS.map(({ id, label, Icon }) => {
            const isCurrent = activePage === id || (activePage === "details" && id === "recruiter");
            return (
              <button
                key={id}
                type="button"
                className={`nav-item ${activePage === id ? "active" : ""}`}
                aria-current={isCurrent ? "page" : undefined}
                onClick={() => handleNav(id)}
              >
                <Icon size={18} />
                <span>{label}</span>
              </button>
            );
          })}
        </nav>

        <div className="sidebar-footer">
          <div className="active-role-box">
            <div className="active-role-label">Simulated Demo Role</div>
            <div className="active-role-value">{roleInfo?.label || actorRole}</div>
            <div style={{ fontSize: "0.75rem", color: "#94a3b8", marginTop: "0.2rem" }}>
              Header: <span className="mono">{actorRole}</span>
            </div>
          </div>

          <button
            type="button"
            className="btn btn-sm btn-dark"
            onClick={() => handleNav("login")}
          >
            Switch Demo Role
          </button>

          <button
            type="button"
            className="btn btn-sm btn-dark"
            onClick={onResetDemo}
            disabled={resetting}
          >
            {resetting ? "Resetting..." : "Reset to 24 Seed Records"}
          </button>
        </div>
      </aside>

      <div className="main-column">
        <header className="topbar">
          <div className="topbar-left">
            <button
              type="button"
              className="menu-toggle"
              aria-label="Toggle navigation menu"
              aria-expanded={mobileOpen}
              onClick={() => setMobileOpen((prev) => !prev)}
            >
              <MenuIcon size={20} />
            </button>
            <span className="demo-pill">
              DEMO AUTH ONLY • SYNTHETIC DATA • SERVER-ENFORCED RBAC
            </span>
          </div>
          <div style={{ fontSize: "0.84rem", color: "var(--text-muted)" }}>
            Active role: <strong className="mono">{actorRole}</strong>
          </div>
        </header>

        <main className="page-content">{children}</main>
      </div>
    </div>
  );
}
