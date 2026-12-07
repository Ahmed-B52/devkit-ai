import { mockEvent } from "h3";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { lookup } from "node:dns/promises";
import complete from "../server/api/ai/complete.post";
import status from "../server/api/ai/status.get";

vi.mock("node:dns/promises", () => ({
  lookup: vi.fn(async () => [{ address: "1.1.1.1", family: 4 }]),
}));

const serverKey = "mock-server-provider-key";
const callerKey = "mock-caller-provider-key";
const fetchProvider = vi.fn(async () =>
  new Response(JSON.stringify({ choices: [{ message: { content: "refined" } }] })),
);

function request(provider: string, host?: string, key?: string, useServerKey = true) {
  const headers = new Headers({ "content-type": "application/json" });
  if (key) headers.set("x-devkit-key", key);
  return mockEvent("http://localhost/api/ai/complete", {
    method: "POST",
    headers,
    body: JSON.stringify({ provider, host, useServerKey, model: "model", messages: [{ role: "user", content: "hi" }] }),
  });
}

describe("server AI credential binding", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("DEVKIT_PROVIDER_KEY", serverKey);
    vi.stubEnv("DEVKIT_PROVIDER_HOST", "api.openai.com");
    vi.stubGlobal("fetch", fetchProvider);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it.each([undefined, "https://api.openai.com/path"])("fails closed with an absent or invalid binding (%s)", async (host) => {
    vi.stubEnv("DEVKIT_PROVIDER_HOST", host);
    expect(await status(mockEvent("http://localhost/api/ai/status"))).toMatchObject({ serverKey: false });
    await expect(complete(request("openai"))).rejects.toMatchObject({ status: 400 });
    expect(lookup).not.toHaveBeenCalled();
    expect(fetchProvider).not.toHaveBeenCalled();
  });

  it("refuses unbound custom and built-in providers before DNS or fetch", async () => {
    await expect(complete(request("custom", "other-provider.test"))).rejects.toMatchObject({ status: 400 });
    await expect(complete(request("groq"))).rejects.toMatchObject({ status: 400 });
    expect(lookup).not.toHaveBeenCalled();
    expect(fetchProvider).not.toHaveBeenCalled();
  });

  it("uses the server key only for an opted-in request to the configured built-in host", async () => {
    expect(await status(mockEvent("http://localhost/api/ai/status"))).toMatchObject({ serverKey: true });
    await expect(complete(request("openai", undefined, undefined, false))).rejects.toMatchObject({ status: 400 });
    expect(fetchProvider).not.toHaveBeenCalled();
    await expect(complete(request("openai"))).resolves.toEqual({ text: "refined" });
    expect(fetchProvider).toHaveBeenCalledWith("https://api.openai.com/v1/chat/completions", expect.objectContaining({
      redirect: "manual",
      headers: expect.objectContaining({ authorization: `Bearer ${serverKey}` }),
    }));
  });

  it("can bind the server key to a custom host and still prefers a caller key on other hosts", async () => {
    vi.stubEnv("DEVKIT_PROVIDER_HOST", "models.example.net");
    await expect(complete(request("custom", "MODELS.example.net."))).resolves.toEqual({ text: "refined" });
    await expect(complete(request("custom", "other-provider.test", callerKey))).resolves.toEqual({ text: "refined" });
    expect(fetchProvider).toHaveBeenNthCalledWith(1, "https://models.example.net/v1/chat/completions", expect.objectContaining({
      headers: expect.objectContaining({ authorization: `Bearer ${serverKey}` }),
    }));
    expect(fetchProvider).toHaveBeenNthCalledWith(2, "https://other-provider.test/v1/chat/completions", expect.objectContaining({
      headers: expect.objectContaining({ authorization: `Bearer ${callerKey}` }),
    }));
  });
});
