export type HeaderMode = "production" | "development";

export function contentSecurityPolicy(mode: HeaderMode = "production"): string {
  const scriptSrc =
    mode === "development"
      ? "script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'"
      : "script-src 'self' 'wasm-unsafe-eval'";
  return [
    "default-src 'self'",
    scriptSrc,
    "script-src-attr 'none'",
    "style-src 'self'",
    "style-src-elem 'self'",
    "style-src-attr 'unsafe-inline'",
    "img-src 'self' data:",
    "font-src 'self'",
    "connect-src 'self'",
    "worker-src 'self' blob:",
    "manifest-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    "upgrade-insecure-requests",
  ].join("; ");
}

export function pageHeaderRouteExcludesWorker(src: string): string {
  if (src.startsWith("^(?!/pglite-worker\\.js)")) return src;
  if (src.startsWith("^")) return `^(?!/pglite-worker\\.js)${src.slice(1)}`;
  return src;
}

export function isPersistenceWorkerPath(pathname: string): boolean {
  return pathname === "/assets/pglite-worker.js" || pathname.includes("/src/workers/pglite");
}

export function workerContentSecurityPolicy(): string {
  return [
    "default-src 'self'",
    "script-src 'self' 'unsafe-eval' 'wasm-unsafe-eval'",
    "script-src-attr 'none'",
    "connect-src 'self'",
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'none'",
    "frame-ancestors 'none'",
  ].join("; ");
}

export function workerSecurityHeaders(): Record<string, string> {
  return {
    ...securityHeaders("production"),
    "Content-Security-Policy": workerContentSecurityPolicy(),
  };
}

export function securityHeaders(mode: HeaderMode = "production"): Record<string, string> {
  return {
    "Content-Security-Policy": contentSecurityPolicy(mode),
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "X-Frame-Options": "DENY",
    "Permissions-Policy":
      "accelerometer=(), camera=(), geolocation=(), gyroscope=(), magnetometer=(), microphone=(), payment=(), usb=(), interest-cohort=()",
    "Strict-Transport-Security": "max-age=63072000; includeSubDomains; preload",
    "X-DNS-Prefetch-Control": "off",
    "X-Permitted-Cross-Domain-Policies": "none",
    "Cross-Origin-Opener-Policy": "same-origin",
    "Cross-Origin-Resource-Policy": "same-origin",
  };
}

export function cspDirective(policy: string, name: string): string[] {
  const part = policy
    .split(";")
    .map((item) => item.trim())
    .find((item) => item === name || item.startsWith(`${name} `));
  if (!part) return [];
  return part.split(/\s+/).slice(1);
}
