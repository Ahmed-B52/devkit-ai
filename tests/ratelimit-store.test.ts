import { describe, expect, it } from "vitest";
import { consumeShared, kvConfigFromEnv } from "../server/ratelimit";

describe("shared rate limit store", () => {
  it("ignores missing and unsafe configuration", () => {
    expect(kvConfigFromEnv({})).toBeNull();
    expect(kvConfigFromEnv({ KV_REST_API_URL: "http://127.0.0.1:8079", KV_REST_API_TOKEN: "tokentoken" })).toBeNull();
    expect(kvConfigFromEnv({ DEVKIT_KV_REST_API_URL: "https://example.upstash.io", DEVKIT_KV_REST_API_TOKEN: "tokentoken" })?.url).toBe(
      "https://example.upstash.io",
    );
  });

  it("counts in the remote store and redacts the token", async () => {
    let count = 0;
    const token = "tokentoken";
    const fetchImpl = async (_url: string, init: RequestInit) => {
      const commands = JSON.parse(String(init.body)) as string[][];
      if (commands[0]?.[0] === "INCR") {
        count += 1;
        return new Response(JSON.stringify([{ result: count }, { result: count === 1 ? -1 : 1000 }]), { status: 200 });
      }
      return new Response(JSON.stringify([{ result: 1 }]), { status: 200 });
    };
    const config = { url: "https://example.upstash.io", token };
    expect((await consumeShared(config, "203.0.113.8:domain", 1, 60_000, fetchImpl)).ok).toBe(true);
    expect((await consumeShared(config, "203.0.113.8:domain", 1, 60_000, fetchImpl)).ok).toBe(false);
    const failing = async () => {
      throw new Error(`socket ${token}`);
    };
    await expect(consumeShared(config, "203.0.113.8:domain", 2, 60_000, failing)).rejects.toThrow(/\[redacted\]/);
  });
});
