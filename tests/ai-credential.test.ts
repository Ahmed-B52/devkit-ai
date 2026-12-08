import { mockEvent } from "h3";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LookupAddress, LookupAllOptions } from "node:dns";
import { lookup } from "node:dns/promises";
import { Socket } from "node:net";
import tls from "node:tls";
import complete from "../server/api/ai/complete.post";
import status from "../server/api/ai/status.get";

vi.mock("node:dns/promises", () => ({
  lookup: vi.fn(async () => [{ address: "1.1.1.1", family: 4 }]),
}));

const lookupAll: (host: string, options: LookupAllOptions) => Promise<LookupAddress[]> = lookup;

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

  it("passes only the checked DNS results to the TLS socket lookup", async () => {
    vi.unstubAllGlobals();
    const approved = [{ address: "1.1.1.1", family: 4 }, { address: "2606:4700:4700::1111", family: 6 }];
    vi.mocked(lookupAll).mockResolvedValueOnce(approved);
    const connect = vi.spyOn(tls, "connect").mockImplementation(() => {
      const socket = new tls.TLSSocket(new Socket());
      queueMicrotask(() => socket.destroy(new Error("Test stops before opening a socket")));
      return socket;
    });
    try {
      await expect(complete(request("custom", "models.example.net", callerKey))).rejects.toMatchObject({ status: 502 });
      expect(lookup).toHaveBeenCalledTimes(1);
      expect(connect).toHaveBeenCalledTimes(1);
      const options = connect.mock.calls[0]?.[0] as unknown as tls.ConnectionOptions;
      expect(options).toMatchObject({ host: "models.example.net", servername: "models.example.net", port: 443 });
      const all = vi.fn();
      const single = vi.fn();
      options.lookup?.("models.example.net", { all: true }, all);
      options.lookup?.("models.example.net", { family: 6 }, single);
      expect(all).toHaveBeenCalledWith(null, approved);
      expect(single).toHaveBeenCalledWith(null, approved[1]?.address, 6);
    } finally {
      connect.mockRestore();
    }
  });

  it("refuses a custom provider with any non-public DNS result before fetch", async () => {
    vi.mocked(lookupAll).mockResolvedValueOnce([{ address: "1.1.1.1", family: 4 }, { address: "::1", family: 6 }]);
    await expect(complete(request("custom", "models.example.net", callerKey))).rejects.toMatchObject({ status: 400 });
    expect(fetchProvider).not.toHaveBeenCalled();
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
