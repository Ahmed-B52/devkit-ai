import type { SchemaNode } from "../contract";
import { clip, entries, isRecord, toIdent, uniqueIdent } from "../text";

/** Hard ceilings on how much work one document may cause, however small its text is. */
export const SCHEMA_BUDGET = { nodes: 20_000, expansions: 200 } as const;

export type ReadCtx = {
  raw: Map<string, unknown>;
  names: Map<string, string>;
  warnings: string[];
  /** Schema nodes read so far, across the whole document. */
  nodes: number;
  /** allOf reference expansions so far, across the whole document. */
  expansions: number;
  /** Named schemas currently being expanded; a repeat is a cycle. */
  expanding: Set<string>;
};

export function warn(ctx: ReadCtx, message: string): void {
  if (ctx.warnings.length >= 40) return;
  ctx.warnings.push(message.slice(0, 200));
}

export function localRef(ref: string): string | null {
  const match =
    /^#\/components\/schemas\/([A-Za-z_][A-Za-z0-9_]{0,80})$/.exec(ref) ??
    /^#\/\$defs\/([A-Za-z_][A-Za-z0-9_]{0,80})$/.exec(ref);
  return match?.[1] ?? null;
}

export function registerNames(raw: unknown, ctx: ReadCtx): void {
  const used = new Set<string>();
  for (const [name, value] of entries(raw)) {
    if (name === "__proto__" || name === "constructor" || name === "prototype") {
      warn(ctx, "A schema name was skipped.");
      continue;
    }
    const safe = uniqueIdent(name, "Schema", used);
    ctx.names.set(name, safe);
    ctx.raw.set(name, value);
  }
}

function scalarExample(value: unknown): SchemaNode["example"] {
  if (typeof value === "string") return value.slice(0, 200);
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "boolean" || value === null) return value;
  return undefined;
}

export function readSchema(input: unknown, ctx: ReadCtx, depth: number): SchemaNode {
  if (depth > 8) {
    warn(ctx, "A nested schema was truncated.");
    return { type: "object" };
  }
  ctx.nodes += 1;
  if (ctx.nodes > SCHEMA_BUDGET.nodes) {
    warn(ctx, "The document is too large to expand fully; some schemas were truncated.");
    return { type: "object" };
  }
  if (Array.isArray(input)) {
    warn(ctx, "A schema array was not expanded.");
    return { type: "object" };
  }
  if (!isRecord(input)) return { type: "object" };

  if (typeof input.$ref === "string") {
    const original = localRef(input.$ref);
    if (!original) {
      warn(ctx, "Remote references are not fetched.");
      return { type: "object", description: "Remote references are not fetched." };
    }
    const safe = ctx.names.get(original);
    if (!safe) {
      warn(ctx, "A reference did not match a local schema.");
      return { type: "object" };
    }
    return { type: "object", ref: safe };
  }

  if (Array.isArray(input.allOf)) {
    return readAllOf(input.allOf, ctx, depth);
  }
  if (Array.isArray(input.oneOf) || Array.isArray(input.anyOf)) {
    const branches = (Array.isArray(input.oneOf) ? input.oneOf : Array.isArray(input.anyOf) ? input.anyOf : []).slice(0, 8);
    const oneOf = branches.map((branch) => readSchema(branch, ctx, depth + 1));
    const first = oneOf[0] ?? { type: "object" as const };
    return { ...first, oneOf, nullable: input.nullable === true || first.nullable };
  }

  const types = Array.isArray(input.type) ? input.type.filter((item) => item !== "null") : [input.type];
  const nullable = input.nullable === true || (Array.isArray(input.type) && input.type.includes("null"));
  let typeName = types.find((item) => typeof item === "string") as string | undefined;
  if (!typeName && entries(input.properties).length > 0) typeName = "object";
  if (!typeName && input.items) typeName = "array";
  if (!typeName && Array.isArray(input.enum)) typeName = "string";

  const node: SchemaNode = { type: asType(typeName) };
  if (nullable) node.nullable = true;
  const description = clip(input.description, 400);
  if (description) node.description = description;
  const format = clip(input.format, 40);
  if (format && node.type === "string") node.format = format;
  if (Array.isArray(input.enum)) {
    const values = input.enum.filter((item): item is string => typeof item === "string").map((item) => item.slice(0, 80)).slice(0, 30);
    if (values.length > 0 && (node.type === "string" || typeName === undefined)) {
      node.type = "string";
      node.enumValues = values;
    }
  }
  const example = scalarExample(input.example);
  if (example !== undefined) node.example = example;

  if (node.type === "object") {
    const properties: Record<string, SchemaNode> = {};
    const required: string[] = [];
    const requiredNames = new Set(
      Array.isArray(input.required) ? input.required.filter((item): item is string => typeof item === "string") : [],
    );
    for (const [key, value] of entries(input.properties).slice(0, 40)) {
      if (!/^[A-Za-z_][A-Za-z0-9_-]{0,64}$/.test(key)) {
        warn(ctx, "A property name was skipped.");
        continue;
      }
      properties[key] = readSchema(value, ctx, depth + 1);
      if (requiredNames.has(key)) required.push(key);
    }
    node.properties = properties;
    if (required.length > 0) node.required = required;
  }

  if (node.type === "array") {
    node.items = readSchema(input.items, ctx, depth + 1);
  }
  return node;
}

function readAllOf(branches: unknown[], ctx: ReadCtx, depth: number): SchemaNode {
  const properties: Record<string, SchemaNode> = {};
  const required: string[] = [];
  let nullable = false;
  for (const branch of branches.slice(0, 8)) {
    const read = materialize(readSchema(branch, ctx, depth + 1), ctx, depth + 1);
    if (read.nullable) nullable = true;
    for (const [key, value] of Object.entries(read.properties ?? {})) properties[key] = value;
    for (const name of read.required ?? []) {
      if (!required.includes(name)) required.push(name);
    }
  }
  return {
    type: "object",
    properties,
    required: required.length > 0 ? required : undefined,
    nullable: nullable || undefined,
  };
}

function materialize(node: SchemaNode, ctx: ReadCtx, depth: number): SchemaNode {
  if (!node.ref || depth > 8) return node;
  const original = [...ctx.names.entries()].find((entry) => entry[1] === node.ref)?.[0];
  if (!original) return node;
  const raw = ctx.raw.get(original);
  if (!isRecord(raw) || typeof raw.$ref === "string") return node;
  if (ctx.expanding.has(original)) {
    warn(ctx, "A circular allOf reference was not expanded.");
    return node;
  }
  ctx.expansions += 1;
  if (ctx.expansions > SCHEMA_BUDGET.expansions) {
    warn(ctx, "Too many allOf references; the rest were not expanded.");
    return node;
  }
  ctx.expanding.add(original);
  try {
    return readSchema({ ...raw, $ref: undefined }, ctx, depth + 1);
  } finally {
    ctx.expanding.delete(original);
  }
}

function asType(value: string | undefined): SchemaNode["type"] {
  switch (value) {
    case "string":
    case "number":
    case "integer":
    case "boolean":
    case "object":
    case "array":
    case "null":
      return value;
    default:
      return "object";
  }
}

export function namedFrom(ctx: ReadCtx): { name: string; schema: SchemaNode }[] {
  const out: { name: string; schema: SchemaNode }[] = [];
  for (const [original, safe] of ctx.names) {
    ctx.expanding.add(original);
    try {
      out.push({ name: safe, schema: readSchema(ctx.raw.get(original), ctx, 0) });
    } finally {
      ctx.expanding.delete(original);
    }
  }
  return out;
}

export function emptyCtx(): ReadCtx {
  return { raw: new Map(), names: new Map(), warnings: [], nodes: 0, expansions: 0, expanding: new Set() };
}

export function safeTitle(value: unknown, fallback: string): string {
  const title = clip(value, 120);
  if (!title) return fallback;
  return title;
}

export function unusedName(value: string): string {
  return toIdent(value, "Schema");
}
