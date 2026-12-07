import type { Contract, SchemaNode } from "../contract";
import { StatusError } from "../errors";

export type MockResult = {
  status: number;
  body: unknown;
  note: string;
};

const MAX_VISITS = 4_096;
const MAX_BODY_BYTES = 256 * 1024;
const utf8 = new TextEncoder();

type Budget = { visits: number; bytes: number };

function limitExceeded(): never {
  throw new StatusError(400, "This mock exceeds the generation limit. Choose a smaller schema or operation.");
}

function chargeBytes(budget: Budget, bytes: number): void {
  budget.bytes -= bytes;
  if (budget.bytes < 0) limitExceeded();
}

function jsonBytes(value: string | number | boolean | null): number {
  return utf8.encode(JSON.stringify(value)).byteLength;
}

export function mockContract(contract: Contract, target: { operationId?: string; schemaName?: string }, seed = 1): MockResult {
  const schemas = new Map(contract.schemas.map((schema) => [schema.name, schema.schema]));
  const random = mulberry32(seed >>> 0);
  const budget: Budget = { visits: MAX_VISITS, bytes: MAX_BODY_BYTES };
  if (target.operationId) {
    const operation = contract.operations.find((item) => item.id === target.operationId);
    if (!operation) throw new StatusError(404, "That operation is not in the contract.");
    return {
      status: operation.responseStatus,
      body: operation.response ? mockValue(operation.response, schemas, random, 0, [], "response", budget) : null,
      note: "Derived by walking the schema. No contract code was executed.",
    };
  }
  const schema = schemas.get(target.schemaName ?? "");
  if (!schema) throw new StatusError(404, "That schema is not in the contract.");
  return {
    status: 200,
    body: mockValue(schema, schemas, random, 0, [], target.schemaName ?? "schema", budget),
    note: "Derived by walking the schema. No contract code was executed.",
  };
}

function mockValue(
  node: SchemaNode,
  schemas: Map<string, SchemaNode>,
  random: () => number,
  depth: number,
  stack: string[],
  name: string,
  budget: Budget,
): unknown {
  if (--budget.visits < 0) limitExceeded();
  const scalar = (value: string | number | boolean | null) => {
    chargeBytes(budget, jsonBytes(value));
    return value;
  };
  if (node.oneOf && node.oneOf.length > 0) {
    const index = Math.min(node.oneOf.length - 1, Math.floor(random() * node.oneOf.length));
    const choice = node.oneOf[index] ?? node.oneOf[0];
    if (!choice) return scalar(null);
    return mockValue(choice, schemas, random, depth + 1, stack, name, budget);
  }
  if (node.ref) {
    if (stack.includes(node.ref) || depth > 8) return scalar(null);
    const target = schemas.get(node.ref);
    if (!target) return scalar(null);
    return mockValue(target, schemas, random, depth + 1, [...stack, node.ref], name, budget);
  }
  if (depth > 8) return scalar(null);
  if (node.example !== undefined && node.enumValues === undefined) return scalar(node.example);
  if (node.enumValues && node.enumValues.length > 0) {
    return scalar(node.enumValues[Math.floor(random() * node.enumValues.length) % node.enumValues.length]);
  }
  switch (node.type) {
    case "string":
      return scalar(stringExample(node.format, name, random));
    case "number":
      return scalar(numberExample(name, random, false));
    case "integer":
      return scalar(numberExample(name, random, true));
    case "boolean":
      return scalar(random() > 0.5);
    case "null":
      return scalar(null);
    case "array":
      chargeBytes(budget, 3); // Brackets and the comma between the two items.
      return [0, 1].map((index) => mockValue(node.items ?? { type: "string" }, schemas, random, depth + 1, stack, `${name}_${index}`, budget));
    case "object": {
      chargeBytes(budget, 2); // Braces.
      const body: Record<string, unknown> = {};
      let separatorBytes = 1; // Colon; add a comma for each subsequent property.
      for (const [key, child] of Object.entries(node.properties ?? {}).slice(0, 40)) {
        if (key === "__proto__" || key === "constructor" || key === "prototype") continue;
        chargeBytes(budget, jsonBytes(key) + separatorBytes);
        Object.defineProperty(body, key, {
          value: mockValue(child, schemas, random, depth + 1, stack, key, budget),
          enumerable: true,
          writable: true,
          configurable: true,
        });
        separatorBytes = 2;
      }
      return body;
    }
    default:
      return scalar(null);
  }
}

const NAMES = ["Avery Quinn", "Mina Cho", "Leah Okonkwo", "Jonah Adler", "Noor Hassan"];
const MEMOS = [
  "Settlement due on receipt.",
  "Hold for the Thursday ledger.",
  "Payer confirmed the address.",
  "Void if unpaid after thirty days.",
];

function stringExample(format: string | undefined, name: string, random: () => number): string {
  const key = name.toLowerCase();
  if (format === "uuid" || key === "id" || key.endsWith("id")) return uuid(random);
  if (format === "email" || key.includes("email")) return `payer.${1 + Math.floor(random() * 40)}@example.com`;
  if (format === "url" || format === "uri" || key.includes("url")) return "https://example.com/invoices/1842";
  if (format === "date-time") return `2026-04-${String(1 + Math.floor(random() * 27)).padStart(2, "0")}T15:04:00.000Z`;
  if (format === "date") return `2026-04-${String(1 + Math.floor(random() * 27)).padStart(2, "0")}`;
  if (key.includes("address")) return `0x${hex(random, 40)}`;
  if (key.includes("name")) return NAMES[Math.floor(random() * NAMES.length)] ?? NAMES[0];
  if (key.includes("memo") || key.includes("detail") || key.includes("description")) {
    return MEMOS[Math.floor(random() * MEMOS.length)] ?? MEMOS[0];
  }
  return `harbor-${key.replace(/[^a-z0-9]+/g, "") || "field"}-${1 + Math.floor(random() * 90)}`;
}

function numberExample(name: string, random: () => number, integer: boolean): number {
  const key = name.toLowerCase();
  if (key.includes("amount") || key.includes("price") || key.includes("total")) {
    return 2500 + Math.floor(random() * 18000);
  }
  const value = Math.floor(random() * 1000);
  return integer ? value : value + Math.round(random() * 100) / 100;
}

function hex(random: () => number, length: number): string {
  return Array.from({ length }, () => Math.floor(random() * 16).toString(16)).join("");
}

function uuid(random: () => number): string {
  const value = hex(random, 32);
  return `${value.slice(0, 8)}-${value.slice(8, 12)}-4${value.slice(13, 16)}-a${value.slice(17, 20)}-${value.slice(20, 32)}`;
}

function mulberry32(seed: number): () => number {
  let state = seed || 1;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let next = Math.imul(state ^ (state >>> 15), 1 | state);
    next = (next + Math.imul(next ^ (next >>> 7), 61 | next)) ^ next;
    return ((next ^ (next >>> 14)) >>> 0) / 4294967296;
  };
}
