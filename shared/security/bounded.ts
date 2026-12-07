import { StatusError } from "../errors";

/**
 * Read a fetch response body with a hard cap on the DECODED size.
 *
 * `fetch` transparently inflates gzip, deflate and brotli bodies, so Content-Length (the
 * encoded size) says nothing about how much memory a hostile upstream can make us allocate.
 * This reads the decoded stream chunk by chunk and cancels it the moment the cap is passed,
 * so a decompression bomb costs at most `maxBytes` plus one chunk.
 */
export async function readBoundedBytes(response: Response, maxBytes: number, tooLarge = "Upstream response is too large."): Promise<Uint8Array> {
  const declared = Number(response.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) {
    void response.body?.cancel().catch(() => {});
    throw new StatusError(502, tooLarge);
  }
  if (!response.body) return new Uint8Array(0);
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        void reader.cancel().catch(() => {});
        throw new StatusError(502, tooLarge);
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

export async function readBoundedText(response: Response, maxBytes: number, tooLarge?: string): Promise<string> {
  return new TextDecoder().decode(await readBoundedBytes(response, maxBytes, tooLarge));
}

export async function readBoundedJson(response: Response, maxBytes: number, tooLarge?: string): Promise<unknown> {
  const text = await readBoundedText(response, maxBytes, tooLarge);
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new StatusError(502, "Upstream response was not readable.");
  }
}

/** Ask upstreams for an uncompressed body. The decoded-size cap above still applies if they ignore it. */
export const IDENTITY_ENCODING = { "accept-encoding": "identity" } as const;
