import { gzipSync, brotliCompressSync, deflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { lookupChain } from "../shared/chain/lookup";
import { completeAi } from "../shared/ai/complete";
import { readBoundedBytes, readBoundedJson, readBoundedText } from "../shared/security/bounded";
import { consumeShared } from "../server/ratelimit";
import { StatusError } from "../shared/errors";

// A decompression bomb: ~1 MiB of zeros shrinks to a few hundred bytes on the wire.
const plain = Buffer.alloc(1024 * 1024, 0x61);
const encoders = { gzip: gzipSync, brotli: brotliCompressSync, deflate: deflateSync } as const;

function streamed(bytes: Uint8Array, encoding: string, chunk = 16 * 1024): Response {
  let offset = 0;
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (offset >= bytes.byteLength) return controller.close();
      controller.enqueue(bytes.subarray(offset, offset + chunk));
      offset += chunk;
    },
  });
  // The runtime hands callers decoded bytes; the encoded length is what Content-Length would show.
  return new Response(body, { headers: { "content-encoding": encoding, "content-length": "300" } });
}

describe("bounded response reads (CWE-409)", () => {
  it.each(Object.keys(encoders))("rejects a decoded %s bomb at the cap, not at Content-Length", async (name) => {
    const encoded = encoders[name as keyof typeof encoders](plain);
    expect(encoded.byteLength).toBeLessThan(5_000);
    // Simulate runtime decoding by feeding decoded bytes while keeping the small encoded Content-Length.
    await expect(readBoundedBytes(streamed(plain, name), 64 * 1024)).rejects.toMatchObject({ status: 502 });
  });

  it("cancels the stream once the cap is crossed", async () => {
    let pulls = 0;
    let cancelled = false;
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulls += 1;
        controller.enqueue(new Uint8Array(8 * 1024));
      },
      cancel() {
        cancelled = true;
      },
    });
    await expect(readBoundedText(new Response(body), 32 * 1024)).rejects.toBeInstanceOf(StatusError);
    expect(cancelled).toBe(true);
    expect(pulls).toBeLessThan(16);
  });

  it("rejects an oversize declared Content-Length without reading", async () => {
    const response = new Response("x", { headers: { "content-length": "999999999" } });
    await expect(readBoundedText(response, 1024)).rejects.toMatchObject({ status: 502 });
  });

  it("returns small bodies and maps bad JSON to a 502", async () => {
    expect(await readBoundedJson(new Response('{"a":1}'), 1024)).toEqual({ a: 1 });
    await expect(readBoundedJson(new Response("nope"), 1024)).rejects.toMatchObject({ status: 502 });
  });

  it("caps the chain RPC response and asks for an identity encoding", async () => {
    let seen: Headers | undefined;
    const fetchImpl = async (_url: string, init: RequestInit) => {
      seen = new Headers(init.headers);
      return streamed(plain, "gzip");
    };
    await expect(
      lookupChain({ chain: "ethereum", kind: "address", value: "0x" + "1".repeat(40) }, { fetchImpl, ethRpc: "https://ethereum-rpc.publicnode.com" }),
    ).rejects.toMatchObject({ status: 502 });
    expect(seen?.get("accept-encoding")).toBe("identity");
  });

  it("caps the bitcoin explorer response", async () => {
    const fetchImpl = async () => streamed(plain, "br");
    await expect(
      lookupChain({ chain: "bitcoin", kind: "address", value: "bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq" }, { fetchImpl, ethRpc: "https://ethereum-rpc.publicnode.com" }),
    ).rejects.toMatchObject({ status: 502 });
  });

  it("caps the AI provider response", async () => {
    const fetchImpl = async () => streamed(plain, "gzip");
    await expect(
      completeAi(
        { provider: "openai", model: "m", messages: [{ role: "user", content: "hi" }] },
        { fetchImpl, lookup: async () => ["1.1.1.1"], key: "mock-caller-key-123" },
      ),
    ).rejects.toMatchObject({ status: 502 });
  });

  it("caps the shared rate-limit store response", async () => {
    const fetchImpl = async () => streamed(plain, "deflate");
    await expect(consumeShared({ url: "https://kv.example.invalid", token: "mock-kv-token-123" }, "k", 5, 1000, fetchImpl)).rejects.toThrow(/too large/);
  });
});
