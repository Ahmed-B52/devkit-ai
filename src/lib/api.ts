import { z } from "zod";
import { readBoundedText } from "../../shared/security/bounded";
import { redactSecrets } from "../../shared/security/redact";

export const mockResponseSchema = z.strictObject({
  status: z.number(),
  body: z.unknown(),
  note: z.string(),
});

export const domainResponseSchema = z.strictObject({
  host: z.string(),
  mx: z.array(z.strictObject({ exchange: z.string(), priority: z.number() })),
  spf: z.strictObject({ present: z.boolean(), records: z.array(z.string()) }),
  dmarc: z.strictObject({ present: z.boolean(), record: z.string().nullable(), policy: z.string().nullable() }),
  dkim: z.array(z.strictObject({ selector: z.string(), present: z.boolean(), record: z.string().nullable() })),
  notes: z.array(z.string()),
});

export const chainResponseSchema = z.strictObject({
  chain: z.enum(["ethereum", "bitcoin"]),
  kind: z.enum(["address", "transaction"]),
  value: z.string(),
  summary: z.record(z.string(), z.union([z.string(), z.number(), z.null()])),
  note: z.string(),
});

export const aiResponseSchema = z.strictObject({ text: z.string().max(32_000) });

export const aiStatusSchema = z.strictObject({
  serverKey: z.boolean(),
  providers: z.array(z.strictObject({ id: z.string(), label: z.string(), model: z.string() })),
});

export async function postJson<T>(path: string, body: unknown, schema: z.ZodType<T>, key?: string | null): Promise<T> {
  const headers: Record<string, string> = { accept: "application/json", "content-type": "application/json" };
  if (key) headers["x-devkit-key"] = key;
  const response = await fetch(path, { method: "POST", headers, body: JSON.stringify(body) });
  return readResponse(response, schema, key);
}

export async function getJson<T>(path: string, schema: z.ZodType<T>): Promise<T> {
  const response = await fetch(path, { headers: { accept: "application/json" } });
  return readResponse(response, schema, null);
}

async function readResponse<T>(response: Response, schema: z.ZodType<T>, key?: string | null): Promise<T> {
  const secrets = key ? [key] : [];
  const text = await readBoundedText(response, 1_000_000, "The response was too large.");
  const redacted = redactSecrets(text, secrets);
  let data: unknown;
  try {
    data = JSON.parse(redacted) as unknown;
  } catch {
    data = { message: redacted.slice(0, 400) };
  }
  if (!response.ok) {
    const message = data && typeof data === "object" && "message" in data ? String((data as { message: unknown }).message) : "Request failed.";
    throw new Error(redactSecrets(message, secrets));
  }
  const parsed = schema.safeParse(data);
  if (!parsed.success) throw new Error("The response did not match the expected shape.");
  return parsed.data;
}
