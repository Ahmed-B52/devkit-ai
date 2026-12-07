import type { Contract, SchemaNode } from "../contract";
import { StatusError } from "../errors";

export type MockResult = {
  status: number;
  body: unknown;
  note: string;
};

export function mockContract(contract: Contract, target: { operationId?: string; schemaName?: string }, seed = 1): MockResult {
  const schemas = new Map(contract.schemas.map((schema) => [schema.name, schema.schema]));
  const random = mulberry32(seed >>> 0);
  if (target.operationId) {
    const operation = contract.operations.find((item) => item.id === target.operationId);
    if (!operation) throw new StatusError(404, "That operation is not in the contract.");
    return {
      status: operation.responseStatus,
      body: operation.response ? mockValue(operation.response, schemas, random, 0, [], "response") : null,
      note: "Derived by walking the schema. No contract code was executed.",
    };
  }
  const schema = schemas.get(target.schemaName ?? "");
  if (!schema) throw new StatusError(404, "That schema is not in the contract.");
  return {
    status: 200,
    body: mockValue(schema, schemas, random, 0, [], target.schemaName ?? "schema"),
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
): unknown {
  if (node.oneOf && node.oneOf.length > 0) {
    const index = Math.min(node.oneOf.length - 1, Math.floor(random() * node.oneOf.length));
    const choice = node.oneOf[index] ?? node.oneOf[0];
    if (!choice) return null;
    return mockValue(choice, schemas, random, depth + 1, stack, name);
  }
  if (node.ref) {
    if (stack.includes(node.ref) || depth > 8) return null;
    const target = schemas.get(node.ref);
    if (!target) return null;
    return mockValue(target, schemas, random, depth + 1, [...stack, node.ref], name);
  }
  if (depth > 8) return null;
  if (node.example !== undefined && node.enumValues === undefined) return node.example;
  if (node.enumValues && node.enumValues.length > 0) {
    return node.enumValues[Math.floor(random() * node.enumValues.length) % node.enumValues.length];
  }
  switch (node.type) {
    case "string":
      return stringExample(node.format, name, random);
    case "number":
      return numberExample(name, random, false);
    case "integer":
      return numberExample(name, random, true);
    case "boolean":
      return random() > 0.5;
    case "null":
      return null;
    case "array":
      return [0, 1].map((index) => mockValue(node.items ?? { type: "string" }, schemas, random, depth + 1, stack, `${name}_${index}`));
    case "object": {
      const body: Record<string, unknown> = {};
      for (const [key, child] of Object.entries(node.properties ?? {}).slice(0, 40)) {
        if (key === "__proto__" || key === "constructor" || key === "prototype") continue;
        Object.defineProperty(body, key, {
          value: mockValue(child, schemas, random, depth + 1, stack, key),
          enumerable: true,
          writable: true,
          configurable: true,
        });
      }
      return body;
    }
    default:
      return null;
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
