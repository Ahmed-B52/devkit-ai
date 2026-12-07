export type RatePolicy = {
  name: "api" | "domain" | "chain" | "ai" | "mock";
  limit: number;
  windowMs: number;
};

const POLICIES: Record<RatePolicy["name"], RatePolicy> = {
  api: { name: "api", limit: 60, windowMs: 60_000 },
  domain: { name: "domain", limit: 10, windowMs: 60_000 },
  chain: { name: "chain", limit: 20, windowMs: 60_000 },
  ai: { name: "ai", limit: 20, windowMs: 60_000 },
  mock: { name: "mock", limit: 60, windowMs: 60_000 },
};

type Bucket = { count: number; reset: number };

const buckets = new Map<string, Bucket>();

export function policyForPath(path: string): RatePolicy {
  if (path.startsWith("/api/domain")) return POLICIES.domain;
  if (path.startsWith("/api/chain")) return POLICIES.chain;
  if (path.startsWith("/api/ai")) return POLICIES.ai;
  if (path.startsWith("/api/mock")) return POLICIES.mock;
  return POLICIES.api;
}

export type RateResult = {
  ok: boolean;
  remaining: number;
  retryAfterSeconds: number;
};

export function consume(
  key: string,
  limit: number,
  windowMs: number,
  now = Date.now(),
): RateResult {
  const current = buckets.get(key);
  if (!current || now >= current.reset) {
    buckets.set(key, { count: 1, reset: now + windowMs });
    return { ok: true, remaining: Math.max(0, limit - 1), retryAfterSeconds: 0 };
  }
  if (current.count >= limit) {
    return {
      ok: false,
      remaining: 0,
      retryAfterSeconds: Math.max(1, Math.ceil((current.reset - now) / 1000)),
    };
  }
  current.count += 1;
  return { ok: true, remaining: Math.max(0, limit - current.count), retryAfterSeconds: 0 };
}

export function resetLimits(): void {
  buckets.clear();
}
