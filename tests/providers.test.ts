import { describe, expect, it } from "vitest";
import { completeAi, providers, stripFences } from "../shared/ai/complete";
import { StatusError } from "../shared/errors";

const key = "sk-test-value-not-real";
const customRequest = {
  provider: "custom",
  model: "local",
  host: "llm.public.test",
  messages: [{ role: "user", content: "Refine the client." }],
};
const publicLookup = async () => ["1.1.1.1"];

describe("completion fences", () => {
  it.each([
    ["  const value = 1;  ", "const value = 1;"],
    ["\r\n```typescript\r\n const value = 1; \r\n```\r\n", "const value = 1;"],
    ["```tsconst value = 1;```", "const value = 1;"],
    ["```\n```\ntext\n```", "```\ntext"],
    ["```json\n{}```", "json\n{}"],
    ["``````", ""],
    ["```", "```"],
    ["```ts\n const value = 1; \n", "```ts\n const value = 1;"],
  ])("preserves the fence handling for %j", (input, expected) => {
    expect(stripFences(input)).toBe(expected);
  });
});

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

  it("accepts a response at the byte limit with UTF-8 split across chunks", async () => {
    const payload = JSON.stringify({ choices: [{ message: { content: "café" } }] });
    const bytes = new TextEncoder().encode(payload.padEnd(512 * 1024 - 1));
    const split = bytes.indexOf(0xc3) + 1;
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(bytes.subarray(0, split));
        controller.enqueue(bytes.subarray(split));
        controller.close();
      },
    });
    await expect(
      completeAi(customRequest, { fetchImpl: async () => new Response(body), lookup: publicLookup, key }),
    ).resolves.toEqual({ text: "café" });
  });

  it("redacts and unwraps a long completion before applying the output cap", async () => {
    const prefix = "a".repeat(31_990) + " ";
    const content = `\`\`\`ts\n${prefix}${key}\n${"b".repeat(32_000)}\n\`\`\``;
    const fetchImpl = async () => new Response(JSON.stringify({ choices: [{ message: { content } }] }));
    await expect(completeAi(customRequest, { fetchImpl, lookup: publicLookup, key })).resolves.toEqual({
      text: prefix + "[redacted",
    });
  });

  it.each([200, 429])("cancels an oversized response with status %i before reading to EOF", async (status) => {
    let pulls = 0;
    let cancelled = false;
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulls += 1;
        if (pulls === 3) controller.close();
        else controller.enqueue(new Uint8Array(256 * 1024 + (pulls === 2 ? 1 : 0)));
      },
      cancel() {
        cancelled = true;
      },
    }, { highWaterMark: 0 });
    const fetchImpl = async () => new Response(body, { status, headers: { "content-length": "1024" } });
    await expect(completeAi(customRequest, { fetchImpl, lookup: publicLookup, key })).rejects.toMatchObject({
      status: 502,
      message: "Provider response is too large.",
    });
    expect(pulls).toBe(2);
    expect(cancelled).toBe(true);
  });
});
