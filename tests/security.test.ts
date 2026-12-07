import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, beforeEach } from "vitest";
import { mockEvent } from "h3";
import guard from "../server/middleware/guard";
import { contentSecurityPolicy, cspDirective, pageHeaderRouteExcludesWorker, securityHeaders, workerContentSecurityPolicy } from "../shared/security/headers";
import { parseJsonLimited } from "../shared/security/json";
import { consume, policyForPath, resetLimits } from "../shared/security/ratelimit";
import { redactSecrets } from "../shared/security/redact";
import { blockedHostnameReason, isPrivateIp } from "../shared/security/ssrf";

describe("headers", () => {
  it("locks a strict production policy", () => {
    const headers = securityHeaders("production");
    const script = cspDirective(headers["Content-Security-Policy"] ?? "", "script-src");
    expect(script).toContain("'self'");
    expect(script).toContain("'wasm-unsafe-eval'");
    expect(script).not.toContain("'unsafe-eval'");
    expect(script).not.toContain("'unsafe-inline'");
    expect(cspDirective(headers["Content-Security-Policy"] ?? "", "script-src-attr")).toEqual(["'none'"]);
    expect(headers["Content-Security-Policy"]).toContain("frame-ancestors 'none'");
    expect(headers["Content-Security-Policy"]).toContain("object-src 'none'");
    expect(headers["Content-Security-Policy"]).toContain("base-uri 'self'");
    expect(headers["X-Content-Type-Options"]).toBe("nosniff");
    expect(headers["Referrer-Policy"]).toBe("strict-origin-when-cross-origin");
    expect(headers["X-Frame-Options"]).toBe("DENY");
    expect(headers["Permissions-Policy"]).toContain("camera=()");
    expect(headers["Strict-Transport-Security"]).toContain("max-age=63072000");
    expect(headers["Cross-Origin-Opener-Policy"]).toBe("same-origin");
    const pageScript = cspDirective(contentSecurityPolicy("production"), "script-src");
    const workerScript = cspDirective(workerContentSecurityPolicy(), "script-src");
    expect(pageScript).not.toContain("'unsafe-eval'");
    expect(workerScript).toContain("'unsafe-eval'");
    expect(workerScript).toContain("'wasm-unsafe-eval'");
    const excluded = pageHeaderRouteExcludesWorker("^/assets/(.*)");
    expect(new RegExp(excluded).test("/pglite-worker.js")).toBe(false);
    expect(new RegExp(excluded).test("/assets/app.js")).toBe(true);
  });
});

describe("redaction", () => {
  it("removes the exact key and recognizable tokens", () => {
    const key = "sk-test-value-not-real";
    const text = `failed for ${key} and Bearer abcdefghijklmnop`;
    const redacted = redactSecrets(text, [key]);
    expect(redacted).not.toContain(key);
    expect(redacted).not.toContain("abcdefghijklmnop");
    expect(redacted).toContain("[redacted]");
  });
});

describe("rate limit", () => {
  beforeEach(() => resetLimits());

  it("trips inside the window and recovers after it", () => {
    expect(consume("a", 2, 1_000, 0).ok).toBe(true);
    expect(consume("a", 2, 1_000, 10).ok).toBe(true);
    const blocked = consume("a", 2, 1_000, 20);
    expect(blocked.ok).toBe(false);
    expect(blocked.retryAfterSeconds).toBeGreaterThan(0);
    expect(consume("a", 2, 1_000, 1_001).ok).toBe(true);
  });

  it("classifies sensitive routes separately", () => {
    expect(policyForPath("/api/domain/check").name).toBe("domain");
    expect(policyForPath("/api/chain/lookup").limit).toBe(20);
    expect(policyForPath("/api/ai/complete").name).toBe("ai");
    expect(policyForPath("/api/mock/invoke").name).toBe("mock");
    expect(policyForPath("/api/health").name).toBe("api");
  });

  it("rejects the eleventh domain request", async () => {
    let blocked = false;
    for (let i = 0; i < 11; i += 1) {
      const event = mockEvent("http://127.0.0.1/api/domain/check", { method: "POST" });
      try {
        await guard(event);
      } catch (error) {
        blocked = true;
        expect(error).toMatchObject({ status: 429 });
      }
    }
    expect(blocked).toBe(true);
  });
});

describe("ssrf", () => {
  it("blocks private, loopback, link-local, and documentation hosts", () => {
    for (const ip of ["127.0.0.1", "10.1.2.3", "192.168.0.4", "172.16.0.1", "169.254.169.254", "0.0.0.0", "::1", "fe80::1", "fc00::1", "fd00::1", "::ffff:127.0.0.1"]) {
      expect(isPrivateIp(ip), ip).toBe(true);
    }
    expect(isPrivateIp("8.8.8.8")).toBe(false);
    expect(isPrivateIp("172.32.0.1")).toBe(false);
    expect(isPrivateIp("2001:4860:4860::8888")).toBe(false);
    expect(blockedHostnameReason("localhost")).toBeTruthy();
    expect(blockedHostnameReason("db.internal")).toBeTruthy();
    expect(blockedHostnameReason("metadata.google.internal")).toBeTruthy();
    expect(blockedHostnameReason("api.harbor.example")).toBeTruthy();
    expect(blockedHostnameReason("github.com")).toBeNull();
    expect(blockedHostnameReason("http://github.com")).toBeTruthy();
    expect(blockedHostnameReason("0177.0.0.1")).toBeTruthy();
  });
});

describe("json limits", () => {
  it("rejects deep nesting", () => {
    const raw = `${"[".repeat(40)}${"]".repeat(40)}`;
    expect(() => parseJsonLimited(raw, 8)).toThrow(/nesting/);
  });
});

describe("source scan", () => {
  it("does not execute user input or inject HTML", () => {
    const forbidden = [
      { re: /\beval\s*\(/, label: "eval(" },
      { re: /\bnew\s+Function\s*\(/, label: "new Function" },
      { re: /dangerouslySetInnerHTML/, label: "dangerouslySetInnerHTML" },
      { re: /document\.write/, label: "document.write" },
      { re: /child_process/, label: "child_process" },
      { re: /\.innerHTML\s*=/, label: "innerHTML assignment" },
    ];
    const files = walk("src").concat(walk("server"), walk("shared"));
    const hits: string[] = [];
    for (const file of files) {
      const text = readFileSync(file, "utf8");
      for (const rule of forbidden) {
        if (rule.re.test(text)) hits.push(`${file}: ${rule.label}`);
      }
    }
    expect(hits).toEqual([]);
  });
});

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    const stat = statSync(path);
    if (stat.isDirectory()) out.push(...walk(path));
    else if (/\.(ts|tsx)$/.test(entry)) out.push(path);
  }
  return out;
}
