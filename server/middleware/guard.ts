import { defineEventHandler, getRequestIP, HTTPError, setResponseHeader } from "h3";
import { securityHeaders, type HeaderMode } from "../../shared/security/headers";
import { consume, policyForPath } from "../../shared/security/ratelimit";

export default defineEventHandler((event) => {
  const mode: HeaderMode = process.env.NODE_ENV === "production" ? "production" : "development";
  for (const [name, value] of Object.entries(securityHeaders(mode))) {
    setResponseHeader(event, name, value);
  }
  const path = event.url.pathname;
  if (!path.startsWith("/api/")) return;
  const policy = policyForPath(path);
  const ip = getRequestIP(event) ?? "unknown";
  const result = consume(`${ip}:${policy.name}`, policy.limit, policy.windowMs);
  setResponseHeader(event, "X-RateLimit-Limit", String(policy.limit));
  setResponseHeader(event, "X-RateLimit-Remaining", String(result.remaining));
  if (!result.ok) {
    setResponseHeader(event, "Retry-After", String(result.retryAfterSeconds));
    throw HTTPError.status(429, "Too Many Requests", { message: "rate limit exceeded" });
  }
});
