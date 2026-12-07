import { HTTPError, type H3Event } from "h3";
import { StatusError } from "../shared/errors";
import { parseJsonLimited } from "../shared/security/json";

export async function readJson(event: H3Event, maxBytes: number): Promise<unknown> {
  const type = event.req.headers.get("content-type") ?? "";
  if (!type.toLowerCase().includes("application/json")) {
    throw new StatusError(415, "content-type must be application/json");
  }
  const declared = event.req.headers.get("content-length");
  if (declared && Number(declared) > maxBytes) throw new StatusError(413, "payload too large");
  const text = await readLimited(event.req, maxBytes);
  if (!text.trim()) throw new StatusError(400, "expected a JSON object");
  try {
    return parseJsonLimited(text, 24);
  } catch {
    throw new StatusError(400, "malformed JSON");
  }
}

async function readLimited(request: Request, maxBytes: number): Promise<string> {
  if (!request.body) return "";
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      throw new StatusError(413, "payload too large");
    }
    chunks.push(value);
  }
  const buffer = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    buffer.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(buffer);
}

export function toHttp(error: unknown): HTTPError {
  if (HTTPError.isError(error)) return error;
  if (error instanceof StatusError) {
    return HTTPError.status(error.status, statusText(error.status), { message: error.message.slice(0, 300) });
  }
  return HTTPError.status(500, "Internal Server Error", { message: "The request could not be completed." });
}

function statusText(status: number): string {
  if (status === 400) return "Bad Request";
  if (status === 404) return "Not Found";
  if (status === 413) return "Payload Too Large";
  if (status === 415) return "Unsupported Media Type";
  if (status === 429) return "Too Many Requests";
  if (status === 502) return "Bad Gateway";
  if (status === 504) return "Gateway Timeout";
  return "Error";
}
