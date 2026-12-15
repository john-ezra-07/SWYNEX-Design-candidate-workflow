import React, { useCallback, useEffect, useState } from "react";
import { api, setAuthToken } from "./api/client.js";
import { SidebarLayout } from "./components/SidebarLayout.jsx";
import { ErrorBanner, LoadingState, NoticeBanner } from "./components/StateFeedback.jsx";
import { ApplicationDetailsPage } from "./pages/ApplicationDetailsPage.jsx";
import { CandidateDashboardPage } from "./pages/CandidateDashboardPage.jsx";
import { RecruiterDashboardPage } from "./pages/RecruiterDashboardPage.jsx";
import { RoleLoginPage } from "./pages/RoleLoginPage.jsx";
import { ValidationDashboardPage } from "./pages/ValidationDashboardPage.jsx";

export default function App() {
  const [page, setPage] = useState("login");
  const [returnPage, setReturnPage] = useState("recruiter");
  const [actorRole, setActorRole] = useState(() => localStorage.getItem("demo_actor_role") || "recruiter");
  const [authReady, setAuthReady] = useState(false);
  const [selectedAppId, setSelectedAppId] = useState(null);
  const [meta, setMeta] = useState(null);
  const [metaError, setMetaError] = useState(null);
  const [resetting, setResetting] = useState(false);
  const [resetBanner, setResetBanner] = useState("");
  const [reloadNonce, setReloadNonce] = useState(0);

  const authenticateDemoRole = useCallback(async (roleKey) => {
    setAuthReady(false);
    setMetaError(null);
    try {
      const loginRes = await api.demoLogin(roleKey);
      setAuthToken(loginRes.token);
      setActorRole(loginRes.actor.role);
      localStorage.setItem("demo_actor_role", loginRes.actor.role);
      setAuthReady(true);
      setReloadNonce((n) => n + 1);
      return loginRes.actor.role;
    } catch (err) {
      setAuthToken(null);
      setMetaError(err);
      setAuthReady(false);
      return null;
    }
  }, []);

  useEffect(() => {
    let active = true;
    Promise.all([api.getMeta(), api.demoLogin(actorRole)])
      .then(([metaRes, loginRes]) => {
        if (!active) return;
        setMeta(metaRes);
        setAuthToken(loginRes.token);
        setActorRole(loginRes.actor.role);
        setAuthReady(true);
      })
      .catch((err) => {
        if (!active) return;
        setMetaError(err);
        setAuthReady(false);
      });
    return () => {
      active = false;
    };
    // Initial simulated session bootstrap on mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleSelectRole = async (roleKey) => {
    const resolved = await authenticateDemoRole(roleKey);
    if (resolved) {
      if (resolved === "recruiter" || resolved === "viewer") {
        setPage("recruiter");
      } else {
        setPage("candidate");
      }
    }
  };

  const handleOpenDetails = (appId, sourcePage) => {
    setSelectedAppId(appId);
    setReturnPage(sourcePage || page);
    setPage("details");
  };

  const handleResetDemo = async () => {
    setResetting(true);
    setMetaError(null);
    setResetBanner("");
    try {
      const res = await api.resetDemoData();
      setResetBanner(`Working database reset to ${res.total_applications} original practice records.`);
      if (page === "details") {
        setPage(returnPage);
      }
      setReloadNonce((n) => n + 1);
    } catch (err) {
      setMetaError(err);
    } finally {
      setResetting(false);
    }
  };

  const roleInfo = meta?.roles?.[actorRole];

  return (
    <SidebarLayout
      activePage={page}
      onNavigate={setPage}
      actorRole={actorRole}
      roleInfo={roleInfo}
      onResetDemo={handleResetDemo}
      resetting={resetting}
    >
      <ErrorBanner error={metaError} onDismiss={() => setMetaError(null)} />
      {resetBanner && (
        <NoticeBanner variant="success" title="Reset Complete:">
          {resetBanner}
        </NoticeBanner>
      )}

      {page === "login" && (
        <RoleLoginPage
          meta={meta}
          actorRole={actorRole}
          onSelectRole={handleSelectRole}
        />
      )}

      {page !== "login" && !authReady ? (
        <LoadingState message="Obtaining simulated demo session token from backend..." />
      ) : (
        <>
          {page === "candidate" && (
            <CandidateDashboardPage
              key={`candidate-${actorRole}-${reloadNonce}`}
              actorRole={actorRole}
              onOpenDetails={(id) => handleOpenDetails(id, "candidate")}
            />
          )}

          {page === "recruiter" && (
            <RecruiterDashboardPage
              key={`recruiter-${actorRole}-${reloadNonce}`}
              actorRole={actorRole}
              onOpenDetails={(id) => handleOpenDetails(id, "recruiter")}
            />
          )}

          {page === "details" && (
            <ApplicationDetailsPage
              key={`details-${selectedAppId}-${actorRole}-${reloadNonce}`}
              applicationId={selectedAppId}
              actorRole={actorRole}
              onBack={() => setPage(returnPage)}
            />
          )}

          {page === "validation" && (
            <ValidationDashboardPage key={`validation-${reloadNonce}`} />
          )}
        </>
      )}
    </SidebarLayout>
  );
}
