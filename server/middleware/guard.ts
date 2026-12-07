import { defineEventHandler, getRequestIP, HTTPError, setResponseHeader } from "h3";
import { isPersistenceWorkerPath, securityHeaders, workerSecurityHeaders, type HeaderMode } from "../../shared/security/headers";
import { policyForPath } from "../../shared/security/ratelimit";
import { takeToken } from "../ratelimit";

export default defineEventHandler(async (event) => {
  const path = event.url.pathname;
  const mode: HeaderMode = process.env.NODE_ENV === "production" ? "production" : "development";
  const headers = isPersistenceWorkerPath(path) ? workerSecurityHeaders() : securityHeaders(mode);
  for (const [name, value] of Object.entries(headers)) {
    setResponseHeader(event, name, value);
  }
  if (!path.startsWith("/api/")) return;
  // API responses can carry user-derived text; never let a shared cache keep them.
  setResponseHeader(event, "Cache-Control", "no-store");
  const policy = policyForPath(path);
  const ip = getRequestIP(event) ?? "unknown";
  const result = await takeToken(`${ip}:${policy.name}`, policy.limit, policy.windowMs);
  setResponseHeader(event, "X-RateLimit-Limit", String(policy.limit));
  setResponseHeader(event, "X-RateLimit-Remaining", String(result.remaining));
  if (!result.ok) {
    setResponseHeader(event, "Retry-After", String(result.retryAfterSeconds));
    throw HTTPError.status(429, "Too Many Requests", { message: "rate limit exceeded" });
  }
});
