import { acceptContract, type Contract, type Operation, type Parameter } from "../contract";
import { clip, entries, isRecord, uniqueIdent } from "../text";
import { SERVER_URL, isNonPublicServerHost } from "../security/ssrf";
import { emptyCtx, namedFrom, readSchema, registerNames, safeTitle, warn, type ReadCtx } from "./schema";
import { parseDocumentData } from "./document";

const HTTP = new Set(["get", "post", "put", "patch", "delete", "head", "options"]);

export function parseOpenApi(source: string): Contract {
  const data = parseDocumentData(source);
  if (!isRecord(data)) throw new Error("Expected an OpenAPI document.");
  const version = typeof data.openapi === "string" ? data.openapi : "";
  if (!version.startsWith("3.")) throw new Error("Devkit reads OpenAPI 3 documents.");
  return acceptContract(buildOpenApi(data));
}

function buildOpenApi(data: Record<string, unknown>): Contract {
  const ctx = emptyCtx();
  const info = isRecord(data.info) ? data.info : {};
  const components = isRecord(data.components) ? data.components : {};
  registerNames(components.schemas, ctx);
  const securityNames = securitySchemeNames(components.securitySchemes, ctx);
  const hasGlobalSecurity = Array.isArray(data.security) && data.security.length > 0;
  const servers = readServers(data.servers, ctx);
  const operations = readPaths(data.paths, ctx, hasGlobalSecurity);
  return {
    title: safeTitle(info.title, "Untitled API"),
    version: clip(info.version, 40) ?? "0.0.0",
    kind: "openapi",
    schemas: namedFrom(ctx),
    operations,
    servers,
    securityNames,
    warnings: ctx.warnings,
  };
}

function securitySchemeNames(raw: unknown, ctx: ReadCtx): string[] {
  const used = new Set<string>();
  const names: string[] = [];
  for (const [name] of entries(raw)) {
    const safe = uniqueIdent(name, "auth", used);
    if (safe !== name && !/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) warn(ctx, "A security scheme name was rewritten.");
    names.push(safe);
  }
  return names;
}

function readServers(raw: unknown, ctx: ReadCtx): string[] {
  if (!Array.isArray(raw)) return [];
  const servers: string[] = [];
  for (const item of raw) {
    const url = isRecord(item) && typeof item.url === "string" ? item.url.trim() : "";
    if (!SERVER_URL.test(url)) {
      warn(ctx, "A server URL was rejected.");
      continue;
    }
    if (isNonPublicServerHost(new URL(url).hostname)) {
      warn(ctx, "A server URL points at a non-public host.");
    }
    servers.push(url);
    if (servers.length >= 8) break;
  }
  return servers;
}

function readPaths(raw: unknown, ctx: ReadCtx, hasGlobalSecurity: boolean): Operation[] {
  const used = new Set<string>();
  const operations: Operation[] = [];
  for (const [path, value] of entries(raw)) {
    if (!/^\/[A-Za-z0-9_./{}-]{0,180}$/.test(path)) {
      warn(ctx, "A path was skipped.");
      continue;
    }
    if (!isRecord(value)) continue;
    for (const [method, operation] of entries(value)) {
      if (!HTTP.has(method) || !isRecord(operation)) continue;
      operations.push(readOperation(method, path, operation, ctx, used, hasGlobalSecurity));
      if (operations.length >= 80) return operations;
    }
  }
  return operations;
}

function readOperation(
  method: string,
  path: string,
  raw: Record<string, unknown>,
  ctx: ReadCtx,
  used: Set<string>,
  hasGlobalSecurity: boolean,
): Operation {
  const fallback = `${method}_${path.replace(/[{}/]+/g, "_")}`;
  const id = uniqueIdent(typeof raw.operationId === "string" ? raw.operationId : fallback, "operation", used);
  let security: Operation["security"] = "inherit";
  if (Array.isArray(raw.security)) security = raw.security.length === 0 ? "public" : "required";
  else if (!hasGlobalSecurity) security = "inherit";
  const parameters = readParameters(raw.parameters, ctx);
  const requestBody = isRecord(raw.requestBody) ? jsonSchema(raw.requestBody.content, ctx) : undefined;
  const responses = isRecord(raw.responses) ? raw.responses : {};
  const chosen = chooseResponse(responses, ctx);
  return {
    id,
    method: method as Operation["method"],
    path,
    summary: clip(raw.summary, 200) ?? clip(raw.operationId, 200) ?? `${method.toUpperCase()} ${path}`,
    security,
    parameters,
    requestBody,
    responseStatus: chosen.status,
    response: chosen.schema,
    hasErrorResponse: Object.keys(responses).some((code) => code.startsWith("4") || code.startsWith("5")),
  };
}

function readParameters(raw: unknown, ctx: ReadCtx): Parameter[] {
  if (!Array.isArray(raw)) return [];
  const parameters: Parameter[] = [];
  for (const item of raw) {
    if (!isRecord(item) || typeof item.name !== "string") continue;
    if (!/^[A-Za-z_][A-Za-z0-9_-]{0,64}$/.test(item.name)) {
      warn(ctx, "A parameter name was skipped.");
      continue;
    }
    const where = item.in === "path" || item.in === "query" || item.in === "header" ? item.in : null;
    if (!where) continue;
    parameters.push({
      name: item.name,
      where,
      required: where === "path" || item.required === true,
      schema: readSchema(item.schema, ctx, 0),
    });
  }
  return parameters.slice(0, 24);
}

function jsonSchema(content: unknown, ctx: ReadCtx) {
  for (const [key, value] of entries(content)) {
    if (!key.startsWith("application/json") || !isRecord(value)) continue;
    return readSchema(value.schema, ctx, 0);
  }
  return undefined;
}

function chooseResponse(responses: Record<string, unknown>, ctx: ReadCtx): { status: number; schema?: ReturnType<typeof jsonSchema> } {
  const codes = entries(responses).map(([code]) => code);
  const preferred = ["200", "201", "202", "204", "default"];
  const code = preferred.find((item) => codes.includes(item)) ?? codes.find((item) => item.startsWith("2")) ?? "200";
  const body = entries(responses).find(([key]) => key === code)?.[1];
  const status = Number(code);
  if (!isRecord(body)) return { status: Number.isInteger(status) ? status : 200 };
  return {
    status: Number.isInteger(status) ? status : 200,
    schema: jsonSchema(body.content, ctx),
  };
}
