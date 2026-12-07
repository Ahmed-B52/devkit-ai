import { parseDocument } from "yaml";
import { parseJsonLimited } from "../security/json";
import { LIMITS } from "../text";

export function parseDocumentData(source: string): unknown {
  const trimmed = source.trim();
  if (trimmed.length > LIMITS.source) throw new Error("The document exceeds the size limit.");
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    const value = parseJsonLimited(trimmed, LIMITS.jsonDepth);
    if (typeof value !== "object" || value === null) throw new Error("Expected a JSON object.");
    return value;
  }
  const doc = parseDocument(trimmed, { schema: "core", uniqueKeys: true });
  if (doc.errors.length > 0) {
    throw new Error(doc.errors[0]?.message?.slice(0, 180) || "The YAML could not be parsed.");
  }
  return doc.toJS({ maxAliasCount: 20 });
}
