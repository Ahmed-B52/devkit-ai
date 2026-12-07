import { z } from "zod";
import { StatusError, formatIssues } from "../errors";
import { redactSecrets } from "../security/redact";
import { assertPublicAddresses, blockedHostnameReason, normalizeHost } from "../security/ssrf";

export const providers = [
  { id: "openai", label: "OpenAI", style: "openai", origin: "https://api.openai.com", path: "/v1/chat/completions", model: "gpt-4.1-mini" },
  { id: "anthropic", label: "Anthropic", style: "anthropic", origin: "https://api.anthropic.com", path: "/v1/messages", model: "claude-sonnet-4-5" },
  { id: "groq", label: "Groq", style: "openai", origin: "https://api.groq.com", path: "/openai/v1/chat/completions", model: "llama-3.3-70b-versatile" },
  { id: "openrouter", label: "OpenRouter", style: "openai", origin: "https://openrouter.ai", path: "/api/v1/chat/completions", model: "openai/gpt-4.1-mini" },
  { id: "custom", label: "Custom HTTPS host", style: "openai", origin: null, path: "/v1/chat/completions", model: "local-model" },
] as const;

export type ProviderId = (typeof providers)[number]["id"];

const messageSchema = z.strictObject({
  role: z.enum(["system", "user", "assistant"]),
  content: z.string().max(16_000),
});

export const aiRequestSchema = z
  .strictObject({
    provider: z.enum(["openai", "anthropic", "groq", "openrouter", "custom"]),
    model: z.string().regex(/^[A-Za-z0-9._:/+-]{1,80}$/),
    messages: z.array(messageSchema).min(1).max(8),
    host: z.string().min(1).max(253).optional(),
    useServerKey: z.boolean().optional(),
  })
  .superRefine((value, ctx) => {
    if (value.provider === "custom" && !value.host) {
      ctx.addIssue({ code: "custom", message: "A public host is required.", path: ["host"] });
    }
  });

export const SYSTEM_PROMPT =
  "You refine a TypeScript client that was already generated from an API contract. Return TypeScript source only. Do not wrap it in HTML or markdown fences. Do not invent credentials. Do not instruct the reader to execute untrusted input.";

type FetchLike = (input: string, init: RequestInit) => Promise<Response>;
// Leave room for JSON escaping and metadata around the 32,000-character result.
const MAX_PROVIDER_RESPONSE_BYTES = 512 * 1024;

export async function completeAi(
  input: unknown,
  deps: {
    fetchImpl: FetchLike;
    lookup: (host: string) => Promise<string[]>;
    key?: string;
    serverCredential?: { key: string; origin: string };
  },
): Promise<{ text: string }> {
  const parsed = aiRequestSchema.safeParse(input);
  if (!parsed.success) throw new StatusError(400, formatIssues(parsed.error.issues));
  const provider = providers.find((item) => item.id === parsed.data.provider);
  if (!provider) throw new StatusError(400, "Unknown provider.");
  const keyFromCaller = deps.key?.trim();
  const serverCredential = parsed.data.useServerKey ? deps.serverCredential : undefined;
  const key = keyFromCaller || serverCredential?.key || "";
  if (key.length < 8) throw new StatusError(400, "Add a provider key, or use the local fair copy.");

  const url = providerUrl(provider, parsed.data.host);
  const destination = new URL(url);
  if (!keyFromCaller && destination.origin !== serverCredential?.origin) {
    throw new StatusError(400, "The server key is unavailable for this host. Add a provider key, or use the local fair copy.");
  }
  const addresses = await deps.lookup(destination.hostname).catch(() => {
    throw new StatusError(502, "Provider host could not be resolved.");
  });
  try {
    assertPublicAddresses(addresses);
  } catch {
    if (provider.origin) throw new StatusError(502, "Provider host is not a public address.");
    throw new StatusError(400, "That hostname is not a public address.");
  }
  const messages = parsed.data.messages.filter((message) => message.role !== "system");
  const userMessages = messages.length > 0 ? messages : [{ role: "user" as const, content: "Refine the client." }];
  try {
    const response = await deps.fetchImpl(url, {
      method: "POST",
      redirect: "manual",
      signal: AbortSignal.timeout(20_000),
      headers: provider.style === "anthropic"
        ? {
            accept: "application/json",
            "content-type": "application/json",
            "x-api-key": key,
            "anthropic-version": "2023-06-01",
          }
        : {
            accept: "application/json",
            "content-type": "application/json",
            authorization: `Bearer ${key}`,
          },
      body: JSON.stringify(
        provider.style === "anthropic"
          ? { model: parsed.data.model, max_tokens: 2000, temperature: 0.2, system: SYSTEM_PROMPT, messages: userMessages }
          : {
              model: parsed.data.model,
              temperature: 0.2,
              messages: [{ role: "system", content: SYSTEM_PROMPT }, ...userMessages],
            },
      ),
    });
    if (response.status >= 300 && response.status < 400) {
      void response.body?.cancel().catch(() => {});
      throw new StatusError(502, "Provider redirect was refused.");
    }
    const raw = await readProviderResponse(response);
    if (!response.ok) {
      throw new StatusError(502, `Provider request failed (${response.status}). ${redactSecrets(raw, [key]).slice(0, 180)}`);
    }
    const payload = JSON.parse(raw) as unknown;
    return { text: stripFences(redactSecrets(extractText(provider.style, payload), [key])).slice(0, 32_000) };
  } catch (error) {
    if (error instanceof StatusError) {
      throw new StatusError(error.status, redactSecrets(error.message, [key]));
    }
    const message = error instanceof Error ? error.message : "Provider request failed.";
    throw new StatusError(502, redactSecrets(message, [key]));
  }
}

async function readProviderResponse(response: Response): Promise<string> {
  if (!response.body) return "";
  const reader = response.body.getReader();
  let buffer = new Uint8Array(0);
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      // Fetch exposes decoded bytes; Content-Length can describe the encoded body.
      const nextTotal = total + value.byteLength;
      if (nextTotal > MAX_PROVIDER_RESPONSE_BYTES) {
        void reader.cancel().catch(() => {});
        throw new StatusError(502, "Provider response is too large.");
      }
      if (nextTotal > buffer.byteLength) {
        const grown = new Uint8Array(Math.min(MAX_PROVIDER_RESPONSE_BYTES, Math.max(nextTotal, buffer.byteLength * 2)));
        grown.set(buffer);
        buffer = grown;
      }
      buffer.set(value, total);
      total = nextTotal;
    }
  } finally {
    reader.releaseLock();
  }
  return new TextDecoder().decode(buffer.subarray(0, total));
}

function providerUrl(provider: (typeof providers)[number], host: string | undefined): string {
  if (provider.origin) return `${provider.origin}${provider.path}`;
  const name = normalizeHost(host ?? "");
  const reason = blockedHostnameReason(name);
  if (reason) throw new StatusError(400, reason);
  return `https://${name}${provider.path}`;
}

function extractText(style: string, payload: unknown): string {
  if (!payload || typeof payload !== "object") throw new StatusError(502, "Provider response was not readable.");
  const record = payload as Record<string, unknown>;
  if (style === "anthropic") {
    const text = contentText(record.content);
    if (!text) throw new StatusError(502, "Provider response was empty.");
    return text;
  }
  const choices = record.choices;
  const first = Array.isArray(choices) ? choices[0] : undefined;
  const message = first && typeof first === "object" ? (first as { message?: { content?: unknown } }).message : undefined;
  const text = contentText(message?.content);
  if (!text) throw new StatusError(502, "Provider response was empty.");
  return text;
}

function contentText(content: unknown): string | null {
  if (typeof content === "string" && content.trim()) return content;
  if (!Array.isArray(content)) return null;
  const text = content
    .map((part) => (part && typeof part === "object" && typeof (part as { text?: unknown }).text === "string" ? (part as { text: string }).text : ""))
    .join("");
  return text.trim() ? text : null;
}

export function stripFences(text: string): string {
  const trimmed = text.trim();
  const match = /^```(?:typescript|ts)?\s*([\s\S]*?)```$/.exec(trimmed);
  return match?.[1]?.trim() ?? trimmed;
}

export function buildRefineMessages(summary: string, draft: string): { role: "user"; content: string }[] {
  return [
    {
      role: "user",
      content: `Contract summary:\n${summary.slice(0, 4000)}\n\nDeterministic draft:\n${draft.slice(0, 12_000)}`,
    },
  ];
}
