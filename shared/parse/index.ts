import type { Contract } from "../contract";
import { LIMITS } from "../text";
import { parseJsonSchema } from "./json-schema";
import { parseOpenApi } from "./openapi";

export type SourceKind = "auto" | "openapi" | "json-schema" | "zod";

export function looksLikeZod(source: string): boolean {
  if (/from\s+["']zod["']/.test(source)) return true;
  const trimmed = source.trim();
  if (trimmed.startsWith("{") || trimmed.startsWith("[") || trimmed.startsWith("openapi:") || trimmed.startsWith("---")) {
    return false;
  }
  return /\bz\.(object|string|number|boolean|enum|array|literal)\s*\(/.test(source);
}

export async function parseContract(source: string, kind: SourceKind = "auto"): Promise<Contract> {
  if (source.trim().length === 0) throw new Error("Paste a contract first.");
  if (source.length > LIMITS.source) throw new Error("The document exceeds the size limit.");
  const resolved = kind === "auto" ? (looksLikeZod(source) ? "zod" : detectData(source)) : kind;
  if (resolved === "zod") {
    const { parseZodModule } = await import("./zod-ast");
    return parseZodModule(source);
  }
  if (resolved === "openapi") return parseOpenApi(source);
  return parseJsonSchema(source);
}

function detectData(source: string): "openapi" | "json-schema" {
  const trimmed = source.trim();
  if (/^openapi:\s*['"]?3/m.test(trimmed) || /"openapi"\s*:\s*"3/.test(trimmed)) return "openapi";
  if (/"swagger"\s*:/.test(trimmed) || /^swagger:/m.test(trimmed)) return "openapi";
  return "json-schema";
}
