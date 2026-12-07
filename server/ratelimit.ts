import { z } from "zod";
import { consume as memoryConsume, type RateResult } from "../shared/security/ratelimit";
import { IDENTITY_ENCODING, readBoundedText } from "../shared/security/bounded";
import { redactSecrets } from "../shared/security/redact";
import { blockedHostnameReason } from "../shared/security/ssrf";

const pipelineSchema = z.array(z.object({ result: z.union([z.number(), z.string(), z.null()]).optional() }));

export type KvConfig = { url: string; token: string };

export function kvConfigFromEnv(env: Record<string, string | undefined>): KvConfig | null {
  const url = env.DEVKIT_KV_REST_API_URL || env.KV_REST_API_URL;
  const token = env.DEVKIT_KV_REST_API_TOKEN || env.KV_REST_API_TOKEN;
  if (!url || !token) return null;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (parsed.protocol !== "https:" || parsed.username || parsed.password || parsed.search || parsed.hash) return null;
  if (blockedHostnameReason(parsed.hostname)) return null;
  if (token.length < 8 || token.length > 500) return null;
  return { url: parsed.origin + (parsed.pathname === "/" ? "" : parsed.pathname.replace(/\/$/, "")), token };
}

export async function consumeShared(
  config: KvConfig,
  key: string,
  limit: number,
  windowMs: number,
  fetchImpl: (input: string, init: RequestInit) => Promise<Response> = (input, init) => fetch(input, init),
): Promise<RateResult> {
  const redisKey = `devkit:rl:${key.replace(/[^\w.:-]/g, "_").slice(0, 180)}`;
  const [count, ttl] = await pipeline(config, [["INCR", redisKey], ["PTTL", redisKey]], fetchImpl);
  if (ttl < 0) await pipeline(config, [["PEXPIRE", redisKey, String(windowMs)]], fetchImpl);
  if (count > limit) {
    return {
      ok: false,
      remaining: 0,
      retryAfterSeconds: Math.max(1, Math.ceil((ttl > 0 ? ttl : windowMs) / 1000)),
    };
  }
  return { ok: true, remaining: Math.max(0, limit - count), retryAfterSeconds: 0 };
}

async function pipeline(config: KvConfig, commands: (string | number)[][], fetchImpl: (input: string, init: RequestInit) => Promise<Response>): Promise<number[]> {
  let response: Response;
  try {
    response = await fetchImpl(`${config.url}/pipeline`, {
      method: "POST",
      redirect: "manual",
      signal: AbortSignal.timeout(2_000),
      headers: {
        authorization: `Bearer ${config.token}`,
        "content-type": "application/json",
        ...IDENTITY_ENCODING,
      },
      body: JSON.stringify(commands),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "kv request failed";
    throw new Error(redactSecrets(message, [config.token]), { cause: error });
  }
  if (response.status >= 300 && response.status < 400) throw new Error("kv redirect was refused");
  const raw = await readBoundedText(response, 16 * 1024, "kv response is too large");
  if (!response.ok) throw new Error(redactSecrets(raw, [config.token]).slice(0, 180));
  const parsed = pipelineSchema.safeParse(JSON.parse(raw) as unknown);
  if (!parsed.success) throw new Error("kv response was not readable");
  return parsed.data.map((entry) => (typeof entry.result === "number" ? entry.result : Number(entry.result ?? -1)));
}

export async function takeToken(key: string, limit: number, windowMs: number, env: Record<string, string | undefined> = process.env): Promise<RateResult> {
  const config = kvConfigFromEnv(env);
  if (!config) return memoryConsume(key, limit, windowMs);
  try {
    return await consumeShared(config, key, limit, windowMs);
  } catch (error) {
    const message = error instanceof Error ? error.message : "kv unavailable";
    console.warn(`rate limit store unavailable: ${redactSecrets(message, [config.token])}`);
    return memoryConsume(key, limit, windowMs);
  }
}
