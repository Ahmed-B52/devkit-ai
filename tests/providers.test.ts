import { describe, expect, it } from "vitest";
import { completeAi, providers } from "../shared/ai/complete";
import { StatusError } from "../shared/errors";

const key = "sk-test-value-not-real";

describe("mocked providers", () => {
  it("matches each provider request and redacts the key from the reply", async () => {
    for (const provider of providers) {
      const seen: { url?: string; headers?: Record<string, string>; body?: Record<string, unknown> } = {};
      const fetchImpl = async (url: string, init: RequestInit) => {
        seen.url = url;
        seen.headers = init.headers as Record<string, string>;
        seen.body = JSON.parse(String(init.body)) as Record<string, unknown>;
        if (provider.style === "anthropic") {
          return new Response(JSON.stringify({ content: [{ type: "text", text: `refined ${key}` }] }), { status: 200 });
        }
        return new Response(JSON.stringify({ choices: [{ message: { content: `refined ${key}` } }] }), { status: 200 });
      };
      const result = await completeAi(
        {
          provider: provider.id,
          model: provider.model,
          host: provider.id === "custom" ? "llm.public.test" : undefined,
          messages: [{ role: "user", content: "Refine the client." }],
        },
        { fetchImpl, lookup: async () => ["1.1.1.1"], key },
      );
      expect(result.text, provider.id).not.toContain(key);
      expect(result.text, provider.id).toContain("refined");
      expect(seen.url, provider.id).toBe(provider.origin ? `${provider.origin}${provider.path}` : `https://llm.public.test${provider.path}`);
      if (provider.style === "anthropic") {
        expect(seen.headers?.["x-api-key"]).toBe(key);
        expect(seen.body?.system).toEqual(expect.any(String));
        expect(Array.isArray(seen.body?.messages)).toBe(true);
      } else {
        expect(seen.headers?.authorization).toBe(`Bearer ${key}`);
        const messages = seen.body?.messages as { role: string }[];
        expect(messages[0]?.role).toBe("system");
        expect(messages[1]?.role).toBe("user");
      }
    }
  });

  it("redacts the key when every provider returns an error", async () => {
    for (const provider of providers) {
      const fetchImpl = async () => new Response(`denied ${key}`, { status: 401 });
      try {
        await completeAi(
          {
            provider: provider.id,
            model: provider.model,
            host: provider.id === "custom" ? "llm.public.test" : undefined,
            messages: [{ role: "user", content: "hi" }],
          },
          { fetchImpl, lookup: async () => ["1.1.1.1"], key },
        );
        throw new Error("should have failed");
      } catch (error) {
        expect(error, provider.id).toBeInstanceOf(StatusError);
        expect((error as Error).message, provider.id).not.toContain(key);
      }
    }
  });
});
