const API_BASE = import.meta.env.VITE_API_BASE_URL || "";

export class ApiError extends Error {
  constructor(message, status, code, details = {}) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

let authToken = null;

export function setAuthToken(token) {
  authToken = token || null;
}

export function getAuthToken() {
  return authToken;
}

async function request(path, { method = "GET", body, requireAuth = true, rawText = false } = {}) {
  const headers = {
    Accept: rawText ? "text/csv, application/json" : "application/json",
  };
  if (requireAuth && authToken) {
    headers.Authorization = `Bearer ${authToken}`;
  }
  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
  }

  let response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch (networkErr) {
    throw new ApiError(
      "Unable to reach the backend API. Confirm the Node.js Express server is running on port 8000.",
      0,
      "NETWORK_ERROR",
      { cause: String(networkErr) }
    );
  }

  const text = await response.text();
  if (rawText && response.ok) {
    return text;
  }

  let data = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }

  if (!response.ok) {
    const errPayload = data?.error;
    throw new ApiError(
      errPayload?.message || `Request failed with HTTP ${response.status}`,
      response.status,
      errPayload?.code || "HTTP_ERROR",
      errPayload?.details || {}
    );
  }

  return data;
}

export const api = {
  getMeta() {
    return request("/api/meta", { requireAuth: false });
  },
  demoLogin(roleOrIdentity) {
    const payload = roleOrIdentity.startsWith("demo-")
      ? { identity_id: roleOrIdentity }
      : { role: roleOrIdentity };
    return request("/api/auth/demo-login", {
      method: "POST",
      body: payload,
      requireAuth: false,
    });
  },
  listApplications(filters = {}) {
    const params = new URLSearchParams();
    if (filters.status && filters.status !== "all") params.set("status", filters.status);
    if (filters.role && filters.role !== "all") params.set("role", filters.role);
    if (filters.reviewer_role && filters.reviewer_role !== "all") {
      params.set("reviewer_role", filters.reviewer_role);
    }
    if (filters.q && filters.q.trim()) params.set("q", filters.q.trim());
    const qs = params.toString();
    return request(`/api/applications${qs ? `?${qs}` : ""}`);
  },
  getApplication(applicationId) {
    return request(`/api/applications/${encodeURIComponent(applicationId)}`);
  },
  getApplicationHistory(applicationId) {
    return request(`/api/applications/${encodeURIComponent(applicationId)}/history`);
  },
  createApplication(payload) {
    return request("/api/applications", {
      method: "POST",
      body: payload,
    });
  },
  transitionStatus(applicationId, status, reason) {
    return request(`/api/applications/${encodeURIComponent(applicationId)}/status`, {
      method: "PATCH",
      body: { status, reason },
    });
  },
  reassignReviewer(applicationId, reviewerRole) {
    return request(`/api/applications/${encodeURIComponent(applicationId)}/reviewer`, {
      method: "PATCH",
      body: { reviewer_role: reviewerRole },
    });
  },
  updateNotes(applicationId, notes) {
    return request(`/api/applications/${encodeURIComponent(applicationId)}/notes`, {
      method: "PATCH",
      body: { notes },
    });
  },
  exportCsv() {
    return request("/api/export/csv", { rawText: true });
  },
  exportJson() {
    return request("/api/export/json");
  },
  getValidation() {
    return request("/api/validation");
  },
  runValidation() {
    return request("/api/validation/run", { method: "POST" });
  },
  resetDemoData() {
    return request("/api/demo/reset", { method: "POST" });
  },
};
