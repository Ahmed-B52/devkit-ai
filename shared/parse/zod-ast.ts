import { parse } from "@babel/parser";
import { acceptContract, type Contract, type SchemaNode } from "../contract";
import { LIMITS, isRecord, uniqueIdent } from "../text";

type Ast = { type: string; [key: string]: unknown };

function isAst(value: unknown): value is Ast {
  return isRecord(value) && typeof value.type === "string";
}

function asList(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

export function parseZodModule(source: string): Contract {
  if (source.length > LIMITS.zodSource) throw new Error("Zod source exceeds the size limit.");
  let ast: Ast;
  try {
    ast = parse(source, {
      sourceType: "module",
      plugins: ["typescript"],
      errorRecovery: false,
      strictMode: true,
    }) as unknown as Ast;
  } catch (error) {
    const message = error instanceof Error ? error.message : "parse error";
    throw new Error(`Could not parse Zod source. ${message.slice(0, 180)}`, { cause: error });
  }
  const program = isAst(ast.program) ? ast.program : null;
  const body = asList(program?.body);
  let zName = "z";
  for (const statement of body) {
    const imported = importedZodName(statement);
    if (imported) zName = imported;
  }
  const used = new Set<string>();
  const schemas: { name: string; schema: SchemaNode }[] = [];
  let visits = 0;
  for (const statement of body) {
    const declaration = exportedDeclaration(statement);
    if (!declaration || declaration.type !== "VariableDeclaration") continue;
    for (const declarator of asList(declaration.declarations)) {
      if (!isAst(declarator) || declarator.type !== "VariableDeclarator") continue;
      if (!isAst(declarator.id) || declarator.id.type !== "Identifier" || typeof declarator.id.name !== "string") continue;
      if (!isAst(declarator.init)) continue;
      const parsed = parseExpr(declarator.init, zName, () => {
        visits += 1;
        if (visits > 2000) throw new Error("Zod source is too large to read.");
      });
      schemas.push({ name: uniqueIdent(declarator.id.name, "Schema", used), schema: parsed.schema });
      if (schemas.length > 40) break;
    }
  }
  if (schemas.length === 0) throw new Error("No exported Zod schemas were found. Export a const built with z.");
  return acceptContract({
    title: schemas[0]?.name ?? "Zod module",
    version: "0.0.0",
    kind: "zod",
    schemas,
    operations: [],
    servers: [],
    securityNames: [],
    warnings: [],
  });
}

function importedZodName(statement: unknown): string | null {
  if (!isAst(statement) || statement.type !== "ImportDeclaration") return null;
  const source = isAst(statement.source) ? statement.source.value : undefined;
  if (source !== "zod") return null;
  for (const spec of asList(statement.specifiers)) {
    if (!isAst(spec) || typeof spec.local !== "object" || !spec.local || !isAst(spec.local)) continue;
    if (spec.type === "ImportNamespaceSpecifier" && typeof spec.local.name === "string") return spec.local.name;
    if (spec.type !== "ImportSpecifier") continue;
    const imported = isAst(spec.imported) && typeof spec.imported.name === "string" ? spec.imported.name : "";
    if (imported === "z" && typeof spec.local.name === "string") return spec.local.name;
  }
  return null;
}

function exportedDeclaration(statement: unknown): Ast | null {
  if (!isAst(statement) || statement.type !== "ExportNamedDeclaration") return null;
  return isAst(statement.declaration) ? statement.declaration : null;
}

type Parsed = { schema: SchemaNode; optional: boolean };

function parseExpr(node: Ast, zName: string, visit: () => void): Parsed {
  visit();
  const steps: { name: string; args: Ast[] }[] = [];
  let current: Ast | null = node;
  while (current?.type === "CallExpression") {
    const callee: Ast | null = isAst(current.callee) ? current.callee : null;
    if (!callee || callee.type !== "MemberExpression") throw new Error("Unsupported Zod call.");
    const name = memberName(callee);
    if (!name) throw new Error("Unsupported Zod call.");
    steps.push({ name, args: asList(current.arguments).filter(isAst) });
    const object: Ast | null = isAst(callee.object) ? callee.object : null;
    if (!object) throw new Error("Unsupported Zod call.");
    if (object.type === "Identifier") {
      if (object.name !== zName) throw new Error("Zod calls must use the z namespace.");
      break;
    }
    current = object;
  }
  if (steps.length === 0) throw new Error("Expected a Zod call.");
  steps.reverse();
  const [base, ...modifiers] = steps;
  if (!base) throw new Error("Expected a Zod call.");
  let schema = baseSchema(base.name, base.args, zName, visit);
  let optional = false;
  for (const modifier of modifiers) {
    if (modifier.name === "optional") optional = true;
    else if (modifier.name === "nullable") schema = { ...schema, nullable: true };
    else if (modifier.name === "nullish") {
      optional = true;
      schema = { ...schema, nullable: true };
    } else if (modifier.name === "int" && schema.type === "number") schema = { ...schema, type: "integer" };
    else if (["uuid", "email", "url", "datetime"].includes(modifier.name) && schema.type === "string") {
      schema = { ...schema, format: modifier.name === "datetime" ? "date-time" : modifier.name };
    } else if (modifier.name === "describe") {
      const text = stringLiteral(modifier.args[0]);
      if (text) schema = { ...schema, description: text.slice(0, 400) };
    } else if (modifier.name === "min" || modifier.name === "max") {
      rejectCallable(modifier.args);
      const value = numericLiteral(modifier.args[0]);
      if (value !== null && schema.type === "string") {
        schema = { ...schema, [modifier.name === "min" ? "minLength" : "maxLength"]: Math.max(0, Math.min(100_000, Math.floor(value))) };
      } else if (value !== null && (schema.type === "number" || schema.type === "integer")) {
        schema = { ...schema, [modifier.name === "min" ? "minimum" : "maximum"]: value };
      }
    } else if (modifier.name === "regex") {
      rejectCallable(modifier.args);
      const pattern = regexLiteral(modifier.args[0]);
      if (pattern) schema = { ...schema, pattern };
    } else if (modifier.name === "default") {
      rejectCallable(modifier.args);
      const literal = literalSchemaValue(modifier.args[0]);
      if (literal !== undefined && schema.example === undefined) schema = { ...schema, example: literal };
    } else if (["nonempty", "length"].includes(modifier.name)) {
      rejectCallable(modifier.args);
    } else {
      throw new Error(`Unsupported Zod method: ${modifier.name}`);
    }
  }
  return { schema, optional };
}

function rejectCallable(args: Ast[]): void {
  for (const arg of args) {
    if (arg.type === "ArrowFunctionExpression" || arg.type === "FunctionExpression") {
      throw new Error("Function arguments are not executed and are not supported.");
    }
  }
}

function baseSchema(name: string, args: Ast[], zName: string, visit: () => void): SchemaNode {
  if (name === "string") return { type: "string" };
  if (name === "number") return { type: "number" };
  if (name === "boolean") return { type: "boolean" };
  if (name === "null") return { type: "null" };
  if (name === "literal") return literalSchema(args[0]);
  if (name === "enum") return enumSchema(args[0]);
  if (name === "array") {
    const item = args[0];
    if (!item) throw new Error("z.array expects a schema.");
    return { type: "array", items: parseExpr(item, zName, visit).schema };
  }
  if (name === "object") return objectSchema(args[0], zName, visit);
  throw new Error(`Unsupported Zod builder: ${name}`);
}

function objectSchema(arg: Ast | undefined, zName: string, visit: () => void): SchemaNode {
  if (!arg || arg.type !== "ObjectExpression") throw new Error("z.object expects an object literal.");
  const properties: Record<string, SchemaNode> = {};
  const required: string[] = [];
  for (const prop of asList(arg.properties)) {
    if (!isAst(prop) || prop.type !== "ObjectProperty") throw new Error("Spread properties are not supported.");
    if (prop.computed === true && !(isAst(prop.key) && prop.key.type === "StringLiteral")) {
      throw new Error("Computed keys are not supported.");
    }
    const key = propKey(prop);
    if (!key || !/^[A-Za-z_][A-Za-z0-9_-]{0,64}$/.test(key)) throw new Error("Unsupported property name.");
    if (!isAst(prop.value)) throw new Error("Unsupported property value.");
    const parsed = parseExpr(prop.value, zName, visit);
    properties[key] = parsed.schema;
    if (!parsed.optional) required.push(key);
  }
  return { type: "object", properties, required };
}

function literalSchema(arg: Ast | undefined): SchemaNode {
  if (!arg) throw new Error("z.literal expects a literal.");
  if (arg.type === "StringLiteral" && typeof arg.value === "string") {
    return { type: "string", enumValues: [arg.value.slice(0, 80)] };
  }
  if (arg.type === "NumericLiteral" && typeof arg.value === "number") {
    return { type: Number.isInteger(arg.value) ? "integer" : "number", example: arg.value };
  }
  if (arg.type === "BooleanLiteral" && typeof arg.value === "boolean") {
    return { type: "boolean", example: arg.value };
  }
  throw new Error("z.literal accepts string, number, and boolean literals.");
}

function enumSchema(arg: Ast | undefined): SchemaNode {
  if (!arg || arg.type !== "ArrayExpression") throw new Error("z.enum expects an array of strings.");
  const values: string[] = [];
  for (const element of asList(arg.elements)) {
    if (!isAst(element) || element.type !== "StringLiteral" || typeof element.value !== "string") {
      throw new Error("z.enum expects string literals.");
    }
    values.push(element.value.slice(0, 80));
  }
  if (values.length === 0 || values.length > 30) throw new Error("z.enum length is out of range.");
  return { type: "string", enumValues: values };
}

function memberName(callee: Ast): string | null {
  if (callee.computed === true) return null;
  const property = isAst(callee.property) ? callee.property : null;
  if (!property || property.type !== "Identifier" || typeof property.name !== "string") return null;
  return property.name;
}

function propKey(prop: Ast): string | null {
  const key = isAst(prop.key) ? prop.key : null;
  if (!key) return null;
  if (key.type === "Identifier" && typeof key.name === "string") return key.name;
  if (key.type === "StringLiteral" && typeof key.value === "string") return key.value;
  return null;
}

function stringLiteral(node: Ast | undefined): string | null {
  if (!node || node.type !== "StringLiteral" || typeof node.value !== "string") return null;
  return node.value;
}

function numericLiteral(node: Ast | undefined): number | null {
  if (!node || node.type !== "NumericLiteral" || typeof node.value !== "number" || !Number.isFinite(node.value)) return null;
  return node.value;
}

function regexLiteral(node: Ast | undefined): string | null {
  if (!node || node.type !== "RegExpLiteral" || typeof node.pattern !== "string") return null;
  return node.pattern.slice(0, 80);
}

function literalSchemaValue(node: Ast | undefined): SchemaNode["example"] {
  if (!node) return undefined;
  if (node.type === "StringLiteral" && typeof node.value === "string") return node.value.slice(0, 200);
  if (node.type === "NumericLiteral" && typeof node.value === "number") return node.value;
  if (node.type === "BooleanLiteral" && typeof node.value === "boolean") return node.value;
  return undefined;
}
