import { z } from "zod";
import { formatIssues } from "./errors";
import { SERVER_URL } from "./security/ssrf";
import { BLOCKED_KEYS, LIMITS, isIdent } from "./text";

export const methods = ["get", "post", "put", "patch", "delete", "head", "options"] as const;
export type HttpMethod = (typeof methods)[number];

export type SchemaNode = {
  type: "string" | "number" | "integer" | "boolean" | "object" | "array" | "null";
  format?: string;
  enumValues?: string[];
  description?: string;
  example?: string | number | boolean | null;
  properties?: Record<string, SchemaNode>;
  required?: string[];
  items?: SchemaNode;
  nullable?: boolean;
  ref?: string;
  minLength?: number;
  maxLength?: number;
  minimum?: number;
  maximum?: number;
  pattern?: string;
  oneOf?: SchemaNode[];
};

export const schemaNodeSchema: z.ZodType<SchemaNode> = z.lazy(() =>
  z
    .strictObject({
      type: z.enum(["string", "number", "integer", "boolean", "object", "array", "null"]),
      format: z.string().max(40).optional(),
      enumValues: z.array(z.string().max(80)).max(30).optional(),
      description: z.string().max(LIMITS.description).optional(),
      example: z.union([z.string().max(200), z.number(), z.boolean(), z.null()]).optional(),
      properties: z.record(z.string().max(80), schemaNodeSchema).optional(),
      required: z.array(z.string().max(80)).max(LIMITS.properties).optional(),
      items: schemaNodeSchema.optional(),
      nullable: z.boolean().optional(),
      ref: z.string().refine(isIdent, "identifier is not allowed").optional(),
      minLength: z.number().int().min(0).max(100_000).optional(),
      maxLength: z.number().int().min(0).max(100_000).optional(),
      minimum: z.number().min(-1_000_000_000).max(1_000_000_000).optional(),
      maximum: z.number().min(-1_000_000_000).max(1_000_000_000).optional(),
      pattern: z.string().max(80).optional(),
      oneOf: z.array(schemaNodeSchema).max(8).optional(),
    })
    .superRefine((node, ctx) => {
      const names = node.properties ? Object.keys(node.properties) : [];
      if (names.length > LIMITS.properties) {
        ctx.addIssue({ code: "custom", message: "too many properties" });
      }
      for (const name of names) {
        if (BLOCKED_KEYS.has(name)) {
          ctx.addIssue({ code: "custom", message: "property name is not allowed" });
        }
      }
    }),
);

const identSchema = z.string().refine(isIdent, "identifier is not allowed");

export const parameterSchema = z.strictObject({
  name: z.string().regex(/^[A-Za-z_][A-Za-z0-9_-]{0,64}$/),
  where: z.enum(["path", "query", "header"]),
  required: z.boolean(),
  schema: schemaNodeSchema,
});

export const operationSchema = z.strictObject({
  id: identSchema,
  method: z.enum(methods),
  path: z.string().regex(/^\/[A-Za-z0-9_./{}-]{0,180}$/),
  summary: z.string().max(200),
  security: z.enum(["inherit", "required", "public"]),
  parameters: z.array(parameterSchema).max(LIMITS.parameters),
  requestBody: schemaNodeSchema.optional(),
  responseStatus: z.number().int().min(100).max(599),
  response: schemaNodeSchema.optional(),
  hasErrorResponse: z.boolean(),
});

export const namedSchema = z.strictObject({
  name: identSchema,
  schema: schemaNodeSchema,
});

export const contractSchema = z.strictObject({
  title: z.string().min(1).max(120),
  version: z.string().min(1).max(40),
  kind: z.enum(["openapi", "json-schema", "zod"]),
  schemas: z.array(namedSchema).max(LIMITS.schemas),
  operations: z.array(operationSchema).max(LIMITS.operations),
  servers: z.array(z.string().regex(SERVER_URL)).max(LIMITS.servers),
  securityNames: z.array(identSchema).max(20),
  warnings: z.array(z.string().max(200)).max(LIMITS.warnings),
});

export type Parameter = z.infer<typeof parameterSchema>;
export type Operation = z.infer<typeof operationSchema>;
export type NamedSchema = z.infer<typeof namedSchema>;
export type Contract = z.infer<typeof contractSchema>;

function walk(node: SchemaNode, depth: number): void {
  if (depth > LIMITS.schemaDepth) throw new Error("schema nesting limit");
  const properties = node.properties ?? {};
  if (Object.keys(properties).length > LIMITS.properties) throw new Error("too many properties");
  for (const [key, child] of Object.entries(properties)) {
    if (BLOCKED_KEYS.has(key)) throw new Error("property name is not allowed");
    if (child) walk(child, depth + 1);
  }
  if (node.items) walk(node.items, depth + 1);
  for (const option of node.oneOf ?? []) walk(option, depth + 1);
}

export function acceptContract(input: unknown): Contract {
  const parsed = contractSchema.safeParse(input);
  if (!parsed.success) {
    throw new Error(formatIssues(parsed.error.issues));
  }
  for (const named of parsed.data.schemas) walk(named.schema, 0);
  for (const operation of parsed.data.operations) {
    if (operation.requestBody) walk(operation.requestBody, 0);
    if (operation.response) walk(operation.response, 0);
    for (const parameter of operation.parameters) walk(parameter.schema, 0);
  }
  return parsed.data;
}
