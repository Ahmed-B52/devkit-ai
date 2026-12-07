import type { Contract, Operation } from "../contract";
import { stripControls } from "../text";
import { mockContract, type MockResult } from "./generate";

export const faultStatuses = [400, 401, 403, 404, 409, 422, 429, 500, 503] as const;
export type FaultStatus = (typeof faultStatuses)[number];

export type RequestView = {
  method: string;
  url: string;
  headers: { name: string; value: string }[];
  body: string | null;
  curl: string;
};

const FAULTS: Record<FaultStatus, string> = {
  400: "The request did not match the contract.",
  401: "Authentication is required for this operation.",
  403: "The caller is not allowed to perform this operation.",
  404: "No resource matched that path.",
  409: "The resource conflicts with the current ledger.",
  422: "A field failed validation.",
  429: "The rehearsal is pretending the client was rate limited.",
  500: "The rehearsal is pretending the upstream failed.",
  503: "The rehearsal is pretending the upstream is unavailable.",
};

export function shellSingle(value: string): string {
  const clean = stripControls(value).replace(/[\r\n\u0085\u2028\u2029]+/g, " ");
  return `'${clean.split("'").join(`'"'"'`)}'`;
}

export function problemDocument(status: FaultStatus): { title: string; status: number; detail: string } {
  return {
    title: status >= 500 ? "Server error" : "Request rejected",
    status,
    detail: FAULTS[status],
  };
}

export function requestView(contract: Contract, operation: Operation, seed: number): RequestView {
  const path = fillPath(operation.path, operation, seed);
  const query = operation.parameters
    .filter((parameter) => parameter.where === "query")
    .map((parameter) => ({ name: parameter.name, value: queryValue(parameter.schema, parameter.name, seed) }));
  const base = contract.servers[0] ?? "https://api.example";
  const url = joinUrl(base, path, query);
  const headers = [{ name: "accept", value: "application/json" }];
  if (operation.security !== "public") headers.push({ name: "authorization", value: "Bearer example" });
  let body: string | null = null;
  if (operation.requestBody && operation.method !== "get" && operation.method !== "head") {
    body = JSON.stringify(sampleRequestBody(contract, operation, seed), null, 2);
    headers.push({ name: "content-type", value: "application/json" });
  }
  return {
    method: operation.method.toUpperCase(),
    url,
    headers,
    body,
    curl: toCurl(operation.method.toUpperCase(), url, headers, body),
  };
}

export function deskCurl(
  origin: string,
  input: { operationId?: string; schemaName?: string; seed: number; contract: Contract },
): string {
  if (!/^https?:\/\/[A-Za-z0-9.:-]+$/.test(origin)) {
    throw new Error("Origin is not a usable HTTP origin.");
  }
  const payload = JSON.stringify({
    contract: input.contract,
    operationId: input.operationId,
    schemaName: input.schemaName,
    seed: input.seed,
  });
  const data = payload.length <= 48_000
    ? payload
    : JSON.stringify({
        operationId: input.operationId,
        schemaName: input.schemaName,
        seed: input.seed,
        contract: { note: "Contract omitted because the curl body would exceed 48 KB. Replay it from the desk." },
      });
  return [`curl -sS -X POST ${shellSingle(`${origin}/api/mock/invoke`)}`, `  -H ${shellSingle("content-type: application/json")}`, `  --data ${shellSingle(data)}`].join(" \\\n");
}

function sampleRequestBody(contract: Contract, operation: Operation, seed: number): unknown {
  if (!operation.requestBody) return null;
  if (operation.requestBody.ref) {
    const named = contract.schemas.find((schema) => schema.name === operation.requestBody?.ref);
    if (!named) return {};
    return mockContract({ ...contract, operations: [], schemas: [named] }, { schemaName: named.name }, seed).body;
  }
  return mockContract(
    {
      ...contract,
      operations: [],
      schemas: [{ name: "RequestBody", schema: operation.requestBody }],
    },
    { schemaName: "RequestBody" },
    seed,
  ).body;
}

function queryValue(schema: Operation["parameters"][number]["schema"], name: string, seed: number): string {
  if (schema.enumValues && schema.enumValues.length > 0) {
    return schema.enumValues[seed % schema.enumValues.length] ?? schema.enumValues[0] ?? "";
  }
  if (schema.example !== undefined && schema.example !== null) return String(schema.example);
  if (schema.format === "uuid" || name.toLowerCase().endsWith("id")) return "1842c4e0-7b11-4c0a-a111-9d0e1842c4e0";
  return name;
}

function fillPath(path: string, operation: Operation, seed: number): string {
  return path.replace(/\{([A-Za-z_][A-Za-z0-9_-]*)\}/g, (_match, name: string) => {
    const parameter = operation.parameters.find((item) => item.where === "path" && item.name === name);
    const raw = parameter ? queryValue(parameter.schema, name, seed) : name;
    return encodeURIComponent(raw);
  });
}

function joinUrl(base: string, path: string, query: { name: string; value: string }[]): string {
  const root = base.replace(/\/$/, "");
  const params = new URLSearchParams();
  for (const item of query) params.set(item.name, item.value);
  const search = params.toString();
  return `${root}${path}${search ? `?${search}` : ""}`;
}

function toCurl(method: string, url: string, headers: { name: string; value: string }[], body: string | null): string {
  const lines = [`curl -sS -X ${method} ${shellSingle(url)}`];
  for (const header of headers) {
    lines.push(`  -H ${shellSingle(`${header.name}: ${header.value}`)}`);
  }
  if (body) lines.push(`  --data ${shellSingle(body)}`);
  return lines.join(" \\\n");
}

export function instantProof(contract: Contract, operationId: string, seed: number): MockResult {
  return mockContract(contract, { operationId }, seed);
}
