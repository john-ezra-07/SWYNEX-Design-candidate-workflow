import React, { useState } from "react";
import {
  BriefcaseIcon,
  CheckShieldIcon,
  ChevronLeftIcon,
  KeyIcon,
  MenuIcon,
  PanelLeftIcon,
  PortalIcon,
  RefreshIcon,
  SwitchIcon,
  UserIcon,
} from "./Icons.jsx";

const NAV_ITEMS = [
  { id: "login", label: "Demo Role Login", Icon: KeyIcon },
  { id: "candidate", label: "Candidate Dashboard", Icon: UserIcon },
  { id: "recruiter", label: "Recruiter Dashboard", Icon: BriefcaseIcon },
  { id: "validation", label: "Validation Dashboard", Icon: CheckShieldIcon },
];

const PAGE_LABELS = {
  login: "Demo Role Login",
  candidate: "Candidate Dashboard",
  recruiter: "Recruiter Dashboard",
  details: "Application Details",
  validation: "Validation Dashboard",
};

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
  const [collapsed, setCollapsed] = useState(false);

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

      <aside
        className={`sidebar ${mobileOpen ? "open" : ""} ${collapsed ? "collapsed" : ""}`}
        aria-label="Primary Navigation"
      >
        <div className="sidebar-top">
          <div className="brand">
            <div className="brand-mark">
              <PortalIcon size={18} />
            </div>
            <div className="brand-text">
              <div className="brand-title">TalentFlow</div>
              <div className="brand-subtitle">Candidate Workflow</div>
            </div>
          </div>

          <button
            type="button"
            className="sidebar-collapse-btn"
            aria-label="Collapse sidebar"
            title="Collapse sidebar"
            onClick={() => setCollapsed(true)}
          >
            <ChevronLeftIcon size={15} />
          </button>
        </div>

        <div className="sidebar-nav-wrap">
          <div className="nav-section-label">Workspace</div>
          <nav className="nav-list">
            {NAV_ITEMS.map(({ id, label, Icon }) => {
              const isCurrent = activePage === id || (activePage === "details" && id === "recruiter");
              return (
                <button
                  key={id}
                  type="button"
                  title={collapsed ? label : undefined}
                  className={`nav-item ${activePage === id ? "active" : ""}`}
                  aria-current={isCurrent ? "page" : undefined}
                  onClick={() => handleNav(id)}
                >
                  <Icon size={18} />
                  <span className="nav-item-label">{label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        <div className="sidebar-footer">
          <div className="sidebar-footer-expanded" style={{ display: collapsed ? "none" : "flex", flexDirection: "column", gap: "8px" }}>
            <div className="active-role-box">
              <div className="active-role-label">Current Simulated Role</div>
              <div className="active-role-value">{roleInfo?.label || actorRole}</div>
              <div className="active-role-slug">
                Role: <span className="mono">{actorRole}</span>
              </div>
            </div>

            <button
              type="button"
              className="btn btn-sm btn-dark"
              onClick={() => handleNav("login")}
            >
              <SwitchIcon size={14} />
              <span>Switch Demo Role</span>
            </button>

            <button
              type="button"
              className="btn btn-sm btn-dark"
              onClick={onResetDemo}
              disabled={resetting}
            >
              <RefreshIcon size={14} />
              <span>{resetting ? "Resetting..." : "Reset Seed Records"}</span>
            </button>
          </div>

          <div className="sidebar-collapsed-actions">
            <button
              type="button"
              className="btn btn-icon btn-dark"
              title="Switch Demo Role"
              aria-label="Switch Demo Role"
              onClick={() => handleNav("login")}
            >
              <SwitchIcon size={15} />
            </button>
            <button
              type="button"
              className="btn btn-icon btn-dark"
              title="Reset Seed Records"
              aria-label="Reset Seed Records"
              onClick={onResetDemo}
              disabled={resetting}
            >
              <RefreshIcon size={15} />
            </button>
          </div>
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
              <MenuIcon size={18} />
            </button>

            {collapsed && (
              <button
                type="button"
                className="desktop-expand-btn"
                aria-label="Expand sidebar"
                title="Expand sidebar"
                onClick={() => setCollapsed(false)}
              >
                <PanelLeftIcon size={16} />
              </button>
            )}

            <div className="topbar-context">
              <span>TalentFlow Portal</span>
              <span className="topbar-context-divider">/</span>
              <span className="topbar-context-page">{PAGE_LABELS[activePage] || "Workspace"}</span>
            </div>
          </div>

          <div className="topbar-right">
            <span className="demo-pill">
              <CheckShieldIcon size={13} />
              <span>Demo Auth • Synthetic Data</span>
            </span>

            <div className="topbar-role-chip">
              <UserIcon size={13} />
              <span>Role:</span>
              <strong className="mono">{actorRole}</strong>
            </div>
          </div>
        </header>

        <main className="page-content">{children}</main>
      </div>
    </div>
  );
}
