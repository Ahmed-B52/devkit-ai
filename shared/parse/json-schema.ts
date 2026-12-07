import { acceptContract, type Contract } from "../contract";
import { isRecord, uniqueIdent } from "../text";
import { parseDocumentData } from "./document";
import { emptyCtx, namedFrom, readSchema, registerNames, safeTitle } from "./schema";

export function parseJsonSchema(source: string): Contract {
  const data = parseDocumentData(source);
  if (!isRecord(data)) throw new Error("Expected a JSON Schema document.");
  if (typeof data.openapi === "string" || typeof data.swagger === "string") {
    throw new Error("This looks like an API document, not a standalone JSON Schema.");
  }
  const ctx = emptyCtx();
  registerNames(data.$defs ?? data.definitions, ctx);
  const title = safeTitle(data.title, "Schema");
  const used = new Set(ctx.names.values());
  const rootName = uniqueIdent(title.replace(/[^A-Za-z0-9_]+/g, "_"), "Schema", used);
  return acceptContract({
    title,
    version: "0.0.0",
    kind: "json-schema",
    schemas: [{ name: rootName, schema: readSchema(data, ctx, 0) }, ...namedFrom(ctx)],
    operations: [],
    servers: [],
    securityNames: [],
    warnings: ctx.warnings,
  });
}
