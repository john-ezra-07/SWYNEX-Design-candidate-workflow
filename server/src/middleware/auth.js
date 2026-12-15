/**
 * Simulated Demo Identity & Server-Side RBAC Middleware.
 *
 * IMPORTANT:
 * - This is a SIMULATED IDENTITY mechanism for prototype demonstration only,
 *   NOT production authentication.
 * - Role authorization is NEVER trusted from arbitrary frontend request fields
 *   (such as req.body.actor_role or unverified role headers). Instead, clients
 *   authenticate against POST /api/auth/demo-login and receive an HMAC-SHA256
 *   server-signed token verified here.
 */

import crypto from "node:crypto";
import { AppError } from "../errors.js";
import { ROLE_METADATA } from "../workflow.js";

export const DEMO_AUTH_DISCLAIMER =
  "Simulated demo identity only (server-signed prototype token). Not secure production authentication.";

/**
 * Server-side registry of simulated demo identities.
 */
export const DEMO_IDENTITIES = {
  "demo-requester": {
    identityId: "demo-requester",
    displayName: "Demo Candidate (Requester)",
    role: "requester",
    isSimulated: true,
  },
  "demo-recruiter": {
    identityId: "demo-recruiter",
    displayName: "Demo Recruiter (Reviewer)",
    role: "recruiter",
    isSimulated: true,
  },
  "demo-viewer": {
    identityId: "demo-viewer",
    displayName: "Demo Viewer (Read-Only)",
    role: "viewer",
    isSimulated: true,
  },
  "demo-owner": {
    identityId: "demo-owner",
    displayName: "Demo Owner (Unconfirmed Role)",
    role: "owner",
    isSimulated: true,
  },
  "demo-agent": {
    identityId: "demo-agent",
    displayName: "Demo Agent (Unconfirmed Role)",
    role: "agent",
    isSimulated: true,
  },
};

export function createTokenSigner(secret = process.env.DEMO_AUTH_SECRET || crypto.randomBytes(32).toString("hex")) {
  function signIdentity(identityId) {
    const identity = DEMO_IDENTITIES[identityId];
    if (!identity) {
      throw new AppError(400, "UNKNOWN_DEMO_IDENTITY", `Unknown demo identity '${identityId}'.`);
    }
    const payload = Buffer.from(
      JSON.stringify({
        sub: identity.identityId,
        simulated: true,
        iat: Date.now(),
      })
    ).toString("base64url");
    const sig = crypto.createHmac("sha256", secret).update(payload).digest("base64url");
    return `${payload}.${sig}`;
  }

  function verifyToken(token) {
    if (!token || typeof token !== "string") {
      throw new AppError(
        401,
        "MISSING_AUTH_TOKEN",
        "Demo session token required (POST /api/auth/demo-login and pass Authorization: Bearer <token>)."
      );
    }
    const parts = token.split(".");
    if (parts.length !== 2) {
      throw new AppError(401, "INVALID_AUTH_TOKEN", "Malformed demo session token.");
    }
    const [payloadB64, providedSig] = parts;
    const expectedSig = crypto.createHmac("sha256", secret).update(payloadB64).digest("base64url");

    const a = Buffer.from(providedSig);
    const b = Buffer.from(expectedSig);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      throw new AppError(401, "INVALID_AUTH_SIGNATURE", "Demo session token signature verification failed.");
    }

    let decoded;
    try {
      decoded = JSON.parse(Buffer.from(payloadB64, "base64url").toString("utf8"));
    } catch {
      throw new AppError(401, "INVALID_AUTH_TOKEN", "Unreadable demo session token payload.");
    }

    const identity = DEMO_IDENTITIES[decoded?.sub];
    if (!identity) {
      throw new AppError(401, "UNKNOWN_DEMO_IDENTITY", "Token references an unknown simulated identity.");
    }

    // Authoritative role always comes from server-side DEMO_IDENTITIES, never client payloads.
    return {
      ...identity,
      roleMetadata: ROLE_METADATA[identity.role],
    };
  }

  return { signIdentity, verifyToken };
}

export function requireDemoAuth(tokenSigner) {
  return (req, _res, next) => {
    const authHeader = req.get("Authorization") || "";
    const match = authHeader.match(/^Bearer\s+(.+)$/i);
    if (!match) {
      return next(
        new AppError(
          401,
          "MISSING_AUTH_TOKEN",
          "Missing Authorization: Bearer <demo-token>. Obtain one from POST /api/auth/demo-login."
        )
      );
    }
    try {
      req.actor = tokenSigner.verifyToken(match[1].trim());
      return next();
    } catch (err) {
      return next(err);
    }
  };
}
